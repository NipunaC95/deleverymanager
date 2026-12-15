import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { randomUUID } from 'node:crypto';
import { createLogger, type Logger } from './logger';

export interface AdminClaims {
  sub?: string;
  email?: string;
  groups?: string[];
  [k: string]: unknown;
}

export class LambdaRequest {
  params: Record<string, string>;
  query: Record<string, string | undefined>;
  headers: Record<string, string>;
  cookiesMap = new Map<string, string>();
  claims: AdminClaims | undefined;
  requestId: string;
  logger: Logger;
  method: string;
  path: string;
  private bodyText: string;

  constructor(event: APIGatewayProxyEventV2) {
    this.params = (event.pathParameters ?? {}) as Record<string, string>;
    this.query = event.queryStringParameters ?? {};
    this.headers = {};
    for (const [k, v] of Object.entries(event.headers ?? {}))
      if (v !== undefined) this.headers[k.toLowerCase()] = v;
    const cookieHeader = this.headers.cookie ?? '';
    const cookieList = [...(event.cookies ?? []), cookieHeader].filter(Boolean).join('; ');

    for (const part of cookieList.split(';')) {
      const idx = part.indexOf('=');

      if (idx > 0)
        this.cookiesMap.set(
          part.slice(0, idx).trim(),
          decodeURIComponent(part.slice(idx + 1).trim()),
        );
    }

    const auth = (event.requestContext as unknown as { authorizer?: Record<string, unknown> })
      ?.authorizer;
    const jwt = (auth?.jwt as { claims?: Record<string, unknown> } | undefined)?.claims;
    const rawClaims =
      jwt ??
      (auth?.claims as Record<string, unknown> | undefined) ??
      (auth as Record<string, unknown> | undefined);

    if (rawClaims && typeof rawClaims === 'object') {
      const groupsRaw = rawClaims['cognito:groups'];

      this.claims = {
        ...(rawClaims as AdminClaims),
        email: String(rawClaims.email ?? rawClaims['email'] ?? '') || undefined,
        sub: String(rawClaims.sub ?? '') || undefined,
        groups: Array.isArray(groupsRaw)
          ? groupsRaw.map(String)
          : typeof groupsRaw === 'string'
            ? groupsRaw.split(/[,\s]+/).filter(Boolean)
            : undefined,
      };
    }

    this.requestId = this.headers['x-request-id'] ?? randomUUID();
    this.logger = createLogger({
      requestId: this.requestId,
      method: event.requestContext?.http?.method,
      path: event.requestContext?.http?.path,
    });
    this.method = event.requestContext?.http?.method ?? 'GET';
    this.path = event.requestContext?.http?.path ?? '/';
    this.bodyText = event.body
      ? event.isBase64Encoded
        ? Buffer.from(event.body, 'base64').toString('utf8')
        : event.body
      : '';
  }
  param(name: string): string {
    return this.params[name] ?? '';
  }
  queryParam(name: string): string | undefined {
    return this.query[name];
  }
  cookie(name: string): string | undefined {
    return this.cookiesMap.get(name);
  }
  header(name: string): string | undefined {
    return this.headers[name.toLowerCase()];
  }
  json<T>(): T {
    if (!this.bodyText) return {} as T;

    return JSON.parse(this.bodyText) as T;
  }
}

export interface RespondOptions {
  status?: number;
  headers?: Record<string, string>;
  cookies?: string[];
}

function baseHeaders(extra?: Record<string, string>): Record<string, string> {
  const origin = process.env.FRONTEND_ORIGIN?.trim() || '*';

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-Request-Id',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
    Vary: 'Origin',
    ...(extra ?? {}),
  };
}

export function respond(body: unknown, opts: RespondOptions = {}): APIGatewayProxyResultV2 {
  const isText = typeof body === 'string';
  const requestId = ''; // replaced by createHandler wrapper when needed

  void requestId;

  return {
    statusCode: opts.status ?? 200,
    headers: baseHeaders({
      'Content-Type': isText ? 'text/plain; charset=utf-8' : 'application/json',
      ...(opts.headers ?? {}),
    }),
    ...(opts.cookies?.length ? { cookies: opts.cookies } : {}),
    body: isText ? body : JSON.stringify(body ?? {}),
  };
}

export const json = (body: unknown, status = 200, cookies?: string[]) =>
  respond(body, { status, ...(cookies ? { cookies } : {}) });

export const fail = (status: number, error: string) => json({ error }, status);

export function createHandler(
  fn: (req: LambdaRequest) => Promise<APIGatewayProxyResultV2>,
): (event: APIGatewayProxyEventV2) => Promise<APIGatewayProxyResultV2> {
  return async (event) => {
    const req = new LambdaRequest(event);

    try {
      const res = await fn(req);
      const obj = res as { headers?: Record<string, string> };

      obj.headers = { ...(obj.headers ?? {}), 'X-Request-Id': req.requestId };

      return res;
    } catch (err) {
      req.logger.error('http.unhandled_error', err);

      return {
        ...(json({ error: 'Internal server error', requestId: req.requestId }, 500) as object),
        headers: baseHeaders({ 'Content-Type': 'application/json', 'X-Request-Id': req.requestId }),
      } as APIGatewayProxyResultV2;
    }
  };
}
