#!/usr/bin/env node
/**
 * Local API shim: serves the per-route Lambda handlers over HTTP on :8788,
 * matching the Vite proxy (/api -> 127.0.0.1:8788) from vite.config.ts.
 * Requires DynamoDB Local (npm run db:local) with DYNAMODB_ENDPOINT=http://localhost:8000
 * and table `delivery-manager-dev` (created on boot if missing).
 */
process.env.ALLOW_DEV_AUTH = process.env.ALLOW_DEV_AUTH ?? '1';
process.env.DYNAMODB_TABLE = process.env.DYNAMODB_TABLE ?? 'delivery-manager-dev';

import { createServer } from 'node:http';
import { DynamoDBClient, CreateTableCommand, ListTablesCommand } from '@aws-sdk/client-dynamodb';
import { ROUTES } from '../infra/lib/routes';

const port = Number(process.env.API_PORT ?? 8788);
type HandlerFn = (event: unknown) => Promise<{ statusCode: number; headers?: Record<string, string>; body?: string; cookies?: string[] }>;

async function ensureTable() {
  if (!process.env.DYNAMODB_ENDPOINT) return;
  const client = new DynamoDBClient({ endpoint: process.env.DYNAMODB_ENDPOINT, region: 'us-east-1', credentials: { accessKeyId: 'local', secretAccessKey: 'local' } });
  const { TableNames } = await client.send(new ListTablesCommand({}));
  if (TableNames?.includes(process.env.DYNAMODB_TABLE!)) return;
  await client.send(new CreateTableCommand({
    TableName: process.env.DYNAMODB_TABLE!,
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [
      { AttributeName: 'PK', AttributeType: 'S' }, { AttributeName: 'SK', AttributeType: 'S' },
      { AttributeName: 'GSI1PK', AttributeType: 'S' }, { AttributeName: 'GSI1SK', AttributeType: 'S' },
      { AttributeName: 'GSI2PK', AttributeType: 'S' }, { AttributeName: 'GSI2SK', AttributeType: 'S' },
    ],
    KeySchema: [{ AttributeName: 'PK', KeyType: 'HASH' }, { AttributeName: 'SK', KeyType: 'RANGE' }],
    GlobalSecondaryIndexes: ['GSI1', 'GSI2'].map((n) => ({
      IndexName: n, KeySchema: [{ AttributeName: `GSI${n.slice(3)}PK`, KeyType: 'HASH' }, { AttributeName: `GSI${n.slice(3)}SK`, KeyType: 'RANGE' }], Projection: { ProjectionType: 'ALL' },
    })),
  }));
  console.log(`Created local table ${process.env.DYNAMODB_TABLE}`);
}

function compile(pathPattern: string) {
  const names: string[] = [];
  const regex = new RegExp('^' + pathPattern.replace(/\{(\w+)\}/g, (_m, n) => { names.push(n); return '([^/]+)'; }) + '/?$');
  return { regex, names };
}
const compiled = ROUTES.map((r) => ({ route: r, ...compile(r.path) }));
const cache = new Map<string, HandlerFn>();
async function loadHandler(entry: string): Promise<HandlerFn> {
  let h = cache.get(entry);
  if (!h) {
    const mod = await import(`../lambda/handlers/${entry}.ts`) as { handler: HandlerFn };
    h = mod.handler;
    cache.set(entry, h);
  }
  return h;
}

async function main() {
  await ensureTable();
  createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;
    const match = compiled.find((c) => c.route.method === req.method && c.regex.test(pathname));
    if (!match) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Not found (dev shim)' })); return; }
    const m = pathname.match(match.regex)!;
    const params: Record<string, string> = {};
    match.names.forEach((n, i) => { params[n] = decodeURIComponent(m[i + 1] ?? ''); });
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString('utf8');
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v;
    const handler = await loadHandler(match.route.entry);
    const result = await handler({
      version: '2.0', routeKey: '', rawPath: pathname, rawQueryString: url.searchParams.toString(),
      headers, queryStringParameters: Object.fromEntries(url.searchParams), pathParameters: params,
      body, isBase64Encoded: false,
      requestContext: {
        http: { method: req.method ?? 'GET', path: pathname },
        authorizer: { jwt: { claims: { sub: 'dev-admin', email: process.env.DEV_ADMIN_EMAIL ?? 'admin@localhost', 'cognito:groups': ['admin'] } } },
      },
      cookies: headers.cookie ? [headers.cookie] : [],
    });
    res.writeHead(result.statusCode, { 'Content-Type': 'application/json', ...(result.headers ?? {}), ...(result.cookies?.length ? { 'Set-Cookie': result.cookies } : {}) });
    res.end(result.body ?? '');
  }).listen(port, () => console.log(`Dev API shim on http://127.0.0.1:${port} (${ROUTES.length} routes)`));
}
main().catch((err) => { console.error(err); process.exit(1); });
