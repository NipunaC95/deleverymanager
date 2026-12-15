#!/usr/bin/env node
/**
 * Local API shim: serves the per-route Lambda handlers over HTTP on :8788,
 * matching the Vite proxy (/api -> 127.0.0.1:8788) from vite.config.ts.
 * Backed by Floci (local AWS emulator, http://localhost:4566) by default —
 * start it with `docker compose up -d floci`. The DynamoDB table and S3
 * assets bucket are created on boot if missing (scripts/floci-setup.ts
 * provisions the same resources standalone).
 */
process.env.ALLOW_DEV_AUTH = process.env.ALLOW_DEV_AUTH ?? '1';
process.env.AWS_ENDPOINT_URL =
  process.env.AWS_ENDPOINT_URL ?? process.env.FLOCI_ENDPOINT ?? 'http://localhost:4566';
process.env.DYNAMODB_ENDPOINT = process.env.DYNAMODB_ENDPOINT ?? process.env.AWS_ENDPOINT_URL;
process.env.S3_ENDPOINT = process.env.S3_ENDPOINT ?? process.env.AWS_ENDPOINT_URL;
process.env.AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID ?? 'test';
process.env.AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY ?? 'test';
process.env.AWS_REGION = process.env.AWS_REGION ?? 'us-east-1';
process.env.DYNAMODB_TABLE = process.env.DYNAMODB_TABLE ?? 'delivery-manager-dev';
process.env.S3_BUCKET_NAME = process.env.S3_BUCKET_NAME ?? 'delivery-manager-assets-dev';

import { createServer } from 'node:http';
import { DynamoDBClient, CreateTableCommand, ListTablesCommand } from '@aws-sdk/client-dynamodb';
import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { ROUTES } from '../infra/lib/routes';
import { buildOpenApiSpec } from './openapi-spec';

const port = Number(process.env.API_PORT ?? 8788);
type HandlerFn = (
  event: unknown,
) => Promise<{
  statusCode: number;
  headers?: Record<string, string>;
  body?: string;
  cookies?: string[];
}>;

async function ensureBucket() {
  const client = new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.AWS_REGION,
    credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    forcePathStyle: true,
  });
  try {
    await client.send(new HeadBucketCommand({ Bucket: process.env.S3_BUCKET_NAME! }));
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: process.env.S3_BUCKET_NAME! }));
    console.log(`Created local bucket ${process.env.S3_BUCKET_NAME}`);
  }
}

async function ensureTable() {
  if (!process.env.DYNAMODB_ENDPOINT) return;
  const client = new DynamoDBClient({
    endpoint: process.env.DYNAMODB_ENDPOINT,
    region: process.env.AWS_REGION,
    credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
  });
  const { TableNames } = await client.send(new ListTablesCommand({}));
  if (TableNames?.includes(process.env.DYNAMODB_TABLE!)) return;
  await client.send(
    new CreateTableCommand({
      TableName: process.env.DYNAMODB_TABLE!,
      BillingMode: 'PAY_PER_REQUEST',
      AttributeDefinitions: [
        { AttributeName: 'PK', AttributeType: 'S' },
        { AttributeName: 'SK', AttributeType: 'S' },
        { AttributeName: 'GSI1PK', AttributeType: 'S' },
        { AttributeName: 'GSI1SK', AttributeType: 'S' },
        { AttributeName: 'GSI2PK', AttributeType: 'S' },
        { AttributeName: 'GSI2SK', AttributeType: 'S' },
      ],
      KeySchema: [
        { AttributeName: 'PK', KeyType: 'HASH' },
        { AttributeName: 'SK', KeyType: 'RANGE' },
      ],
      GlobalSecondaryIndexes: ['GSI1', 'GSI2'].map((n) => ({
        IndexName: n,
        KeySchema: [
          { AttributeName: `GSI${n.slice(3)}PK`, KeyType: 'HASH' },
          { AttributeName: `GSI${n.slice(3)}SK`, KeyType: 'RANGE' },
        ],
        Projection: { ProjectionType: 'ALL' },
      })),
    }),
  );
  console.log(`Created local table ${process.env.DYNAMODB_TABLE}`);
}

function compile(pathPattern: string) {
  const names: string[] = [];
  const regex = new RegExp(
    '^' +
      pathPattern.replace(/\{(\w+)\}/g, (_m, n) => {
        names.push(n);
        return '([^/]+)';
      }) +
      '/?$',
  );
  return { regex, names };
}
const compiled = ROUTES.map((r) => ({ route: r, ...compile(r.path) }));
const cache = new Map<string, HandlerFn>();
async function loadHandler(entry: string): Promise<HandlerFn> {
  let h = cache.get(entry);
  if (!h) {
    const mod = (await import(`../lambda/handlers/${entry}.ts`)) as { handler: HandlerFn };
    h = mod.handler;
    cache.set(entry, h);
  }
  return h;
}

async function main() {
  await ensureTable();
  await ensureBucket();
  createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;
    // Swagger/OpenAPI (generated from infra/lib/routes.ts + scripts/openapi-spec.ts)
    if (req.method === 'GET' && pathname === '/api/openapi.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(buildOpenApiSpec(), null, 2));
      return;
    }
    if (req.method === 'GET' && (pathname === '/api/docs' || pathname === '/api/docs/')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Delivery Manager API — Swagger UI</title>
    <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      SwaggerUIBundle({ url: '/api/openapi.json', dom_id: '#swagger-ui' });
    </script>
  </body>
</html>`);
      return;
    }
    const match = compiled.find((c) => c.route.method === req.method && c.regex.test(pathname));
    if (!match) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found (dev shim)' }));
      return;
    }
    const m = pathname.match(match.regex)!;
    const params: Record<string, string> = {};
    match.names.forEach((n, i) => {
      params[n] = decodeURIComponent(m[i + 1] ?? '');
    });
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString('utf8');
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v;
    const handler = await loadHandler(match.route.entry);
    const result = await handler({
      version: '2.0',
      routeKey: '',
      rawPath: pathname,
      rawQueryString: url.searchParams.toString(),
      headers,
      queryStringParameters: Object.fromEntries(url.searchParams),
      pathParameters: params,
      body,
      isBase64Encoded: false,
      requestContext: {
        http: { method: req.method ?? 'GET', path: pathname },
        authorizer: {
          jwt: {
            claims: {
              sub: 'dev-admin',
              email: process.env.DEV_ADMIN_EMAIL ?? 'admin@localhost',
              'cognito:groups': ['admin'],
            },
          },
        },
      },
      cookies: headers.cookie ? [headers.cookie] : [],
    });
    res.writeHead(result.statusCode, {
      'Content-Type': 'application/json',
      ...(result.headers ?? {}),
      ...(result.cookies?.length ? { 'Set-Cookie': result.cookies } : {}),
    });
    res.end(result.body ?? '');
  }).listen(port, () =>
    console.log(`Dev API shim on http://127.0.0.1:${port} (${ROUTES.length} routes)`),
  );
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
