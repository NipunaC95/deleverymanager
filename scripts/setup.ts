import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync, spawnSync } from 'node:child_process';
import { AwsClient } from 'aws4fetch';

const root = process.cwd();
const devVarsPath = path.join(root, '.dev.vars');
const examplePath = path.join(root, '.dev.vars.example');

const DEFAULT_ADMIN_EMAIL = 'studio@example.com';
const DEFAULT_ADMIN_PASSWORD = 'change-this-password';

function parseEnvFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    if (val.length > 0) {
      result[key] = val;
    }
  }
  return result;
}

function upsertEnvLine(content: string, key: string, value: string): string {
  const regex = new RegExp(`^${key}=.*$`, 'm');
  if (regex.test(content)) {
    return content.replace(regex, `${key}=${value}`);
  }
  return `${content.trimEnd()}\n${key}=${value}\n`;
}

function printAdminCredentials(email: string, password: string): void {
  console.log('');
  console.log('--- Studio Admin Account ---');
  console.log(`Login URL:      /admin/login`);
  console.log(`Admin Email:    ${email}`);
  console.log(`Admin Password: ${password}`);
  console.log('----------------------------');
  console.log('');
}

function setupLocal(): void {
  if (!fs.existsSync(devVarsPath)) {
    fs.copyFileSync(examplePath, devVarsPath);
    console.log('Created .dev.vars from .dev.vars.example');
  }

  let content = fs.readFileSync(devVarsPath, 'utf8');
  const parsed = parseEnvFile(content);
  const currentSecret = parsed.JWT_SECRET ?? '';

  if (!currentSecret || currentSecret === 'replace-with-a-32-char-random-secret-key') {
    const generated = crypto.randomBytes(32).toString('hex');
    content = upsertEnvLine(content, 'JWT_SECRET', generated);
    console.log('Generated a secure random JWT_SECRET in .dev.vars');
  } else {
    console.log('Existing JWT_SECRET in .dev.vars preserved');
  }

  const adminEmail = parsed.ADMIN_SETUP_EMAIL || DEFAULT_ADMIN_EMAIL;
  const adminPassword = parsed.ADMIN_SETUP_PASSWORD || DEFAULT_ADMIN_PASSWORD;

  if (!parsed.ADMIN_SETUP_EMAIL) {
    content = upsertEnvLine(content, 'ADMIN_SETUP_EMAIL', adminEmail);
  }
  if (!parsed.ADMIN_SETUP_PASSWORD) {
    content = upsertEnvLine(content, 'ADMIN_SETUP_PASSWORD', adminPassword);
  }

  fs.writeFileSync(devVarsPath, content, 'utf8');

  console.log('Applying local D1 SQL migrations...');
  const res = spawnSync(
    'npx',
    ['wrangler', 'd1', 'migrations', 'apply', 'delivery_manager_db', '--local'],
    { input: 'y\n', stdio: ['pipe', 'inherit', 'inherit'] },
  );
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }

  printAdminCredentials(adminEmail, adminPassword);
  console.log('Local setup complete. Start the app with: npm run dev:pages');
}

function showCredentials(): void {
  const content = fs.existsSync(devVarsPath) ? fs.readFileSync(devVarsPath, 'utf8') : '';
  const parsed = parseEnvFile(content);
  const email = parsed.ADMIN_SETUP_EMAIL || DEFAULT_ADMIN_EMAIL;
  const password = parsed.ADMIN_SETUP_PASSWORD || DEFAULT_ADMIN_PASSWORD;
  printAdminCredentials(email, password);
}

function syncSecrets(projectName: string): void {
  if (!fs.existsSync(devVarsPath)) {
    console.error('Missing .dev.vars. Run `npm run setup:local` first.');
    process.exit(1);
  }
  const parsed = parseEnvFile(fs.readFileSync(devVarsPath, 'utf8'));
  const entries = Object.entries(parsed).filter(
    ([key, val]) =>
      val.length > 0 &&
      val !== 'replace-with-a-32-char-random-secret-key' &&
      !(key === 'ADMIN_SETUP_PASSWORD' && val === DEFAULT_ADMIN_PASSWORD),
  );

  if (entries.length === 0) {
    console.error('No non-empty secrets found in .dev.vars.');
    process.exit(1);
  }

  const payload = JSON.stringify(Object.fromEntries(entries));
  const tmpFile = path.join(os.tmpdir(), `atelier-secrets-${process.pid}.json`);
  try {
    fs.writeFileSync(tmpFile, payload, 'utf8');
    console.log(
      `Uploading ${entries.length} secret(s) (${entries.map(([k]) => k).join(', ')}) to Pages project "${projectName}"...`,
    );
    execSync(
      `npx wrangler pages secret bulk "${tmpFile}" --project-name "${projectName}"`,
      { stdio: 'inherit' },
    );
    console.log(
      'Secrets synced! Run `npm run deploy` so the live Cloudflare Pages deployment picks them up.',
    );
  } finally {
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
  }
}

function buildBucketAndObjectUrls(
  endpoint: string,
  bucket: string,
  key?: string,
): { bucketUrl: string; objectUrl: string } {
  const parsed = new URL(endpoint);
  const isVirtualHosted = parsed.hostname
    .toLowerCase()
    .startsWith(`${bucket.toLowerCase()}.`);
  const bucketUrl = isVirtualHosted
    ? endpoint
    : `${endpoint}/${encodeURIComponent(bucket)}`;
  const objectUrl = key ? `${bucketUrl}/${key}` : bucketUrl;
  return { bucketUrl, objectUrl };
}

async function applyS3Cors(): Promise<void> {
  if (!fs.existsSync(devVarsPath)) {
    console.error('Missing .dev.vars');
    process.exit(1);
  }
  const env = parseEnvFile(fs.readFileSync(devVarsPath, 'utf8'));
  const endpoint = (env.S3_ENDPOINT ?? '').replace(/\/+$/, '');
  const region = env.S3_REGION ?? 'us-east-1';
  const bucket = env.S3_BUCKET_NAME ?? '';
  const accessKeyId = env.S3_ACCESS_KEY_ID ?? '';
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY ?? '';

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    console.error('Missing S3_* values in .dev.vars');
    process.exit(1);
  }

  const aws = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: 's3',
    region,
  });

  const { bucketUrl } = buildBucketAndObjectUrls(endpoint, bucket);
  const corsXml = `<CORSConfiguration>
  <CORSRule>
    <ID>AtelierProofDirectBrowserAccess</ID>
    <AllowedOrigin>*</AllowedOrigin>
    <AllowedMethod>GET</AllowedMethod>
    <AllowedMethod>PUT</AllowedMethod>
    <AllowedMethod>HEAD</AllowedMethod>
    <AllowedHeader>*</AllowedHeader>
    <ExposeHeader>ETag</ExposeHeader>
    <MaxAgeSeconds>3600</MaxAgeSeconds>
  </CORSRule>
</CORSConfiguration>`;

  const contentMd5 = crypto.createHash('md5').update(corsXml).digest('base64');
  const res = await aws.fetch(`${bucketUrl}?cors`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/xml',
      'Content-MD5': contentMd5,
    },
    body: corsXml,
  });

  if (!res.ok) {
    const body = await res.text();
    if (endpoint.includes('backblazeb2.com') && body.includes('B2 Native CORS rules')) {
      console.log('Bucket has B2 Native CORS rules — updating via B2 Native API...');
      const authHeader = `Basic ${Buffer.from(`${accessKeyId}:${secretAccessKey}`).toString('base64')}`;
      const authRes = await fetch(
        'https://api.backblazeb2.com/b2api/v2/b2_authorize_account',
        { headers: { Authorization: authHeader } },
      );
      if (!authRes.ok) {
        console.error(`b2_authorize_account failed (${authRes.status}): ${await authRes.text()}`);
        process.exit(1);
      }
      const authData = (await authRes.json()) as {
        accountId: string;
        authorizationToken: string;
        apiUrl: string;
        allowed?: { capabilities?: string[]; bucketId?: string };
      };
      const apiUrl = authData.apiUrl;
      const b2Token = authData.authorizationToken;
      const caps = authData.allowed?.capabilities ?? [];
      if (!caps.includes('writeBuckets')) {
        console.error(
          `Your B2 Application Key capabilities (${caps.join(', ')}) do not include "writeBuckets".\n` +
            'Quick fix in Backblaze Web UI:\n' +
            '  1. Go to Buckets -> ' + bucket + ' -> Bucket Settings -> CORS Rules\n' +
            '  2. Choose "Do not share anything in this bucket" and click "Update CORS Rules"\n' +
            '  3. Re-run: npm run storage:cors && npm run storage:test',
        );
        process.exit(1);
      }

      let bucketId = authData.allowed?.bucketId;
      if (!bucketId) {
        const listRes = await fetch(`${apiUrl}/b2api/v2/b2_list_buckets`, {
          method: 'POST',
          headers: {
            Authorization: b2Token,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ accountId: authData.accountId, bucketName: bucket }),
        });
        const listData = (await listRes.json()) as {
          buckets?: Array<{ bucketId: string; bucketName: string }>;
        };
        bucketId = listData.buckets?.find((b) => b.bucketName === bucket)?.bucketId;
      }

      if (!bucketId) {
        console.error(`Could not find B2 bucketId for "${bucket}".`);
        process.exit(1);
      }

      const updRes = await fetch(`${apiUrl}/b2api/v2/b2_update_bucket`, {
        method: 'POST',
        headers: {
          Authorization: b2Token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          accountId: authData.accountId,
          bucketId,
          corsRules: [
            {
              corsRuleName: 'atelierProofS3BrowserAccess',
              allowedOrigins: ['*'],
              allowedOperations: ['s3_get', 's3_head', 's3_put'],
              allowedHeaders: ['*'],
              exposeHeaders: ['ETag'],
              maxAgeSeconds: 3600,
            },
          ],
        }),
      });
      if (!updRes.ok) {
        console.error(`b2_update_bucket failed (${updRes.status}): ${await updRes.text()}`);
        process.exit(1);
      }
      console.log(`B2 Native CORS updated with s3_get, s3_head, s3_put on ${bucket}!`);
      return;
    }
    console.error(`PutBucketCors failed (${res.status}): ${body}`);
    process.exit(1);
  }
  console.log(`S3 CORS policy applied to ${bucketUrl}!`);
}

async function testS3Storage(): Promise<void> {
  if (!fs.existsSync(devVarsPath)) {
    console.error('Missing .dev.vars');
    process.exit(1);
  }
  const env = parseEnvFile(fs.readFileSync(devVarsPath, 'utf8'));
  const endpoint = (env.S3_ENDPOINT ?? '').replace(/\/+$/, '');
  const region = env.S3_REGION ?? 'us-east-1';
  const bucket = env.S3_BUCKET_NAME ?? '';
  const accessKeyId = env.S3_ACCESS_KEY_ID ?? '';
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY ?? '';

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    console.error(
      'Missing S3_ENDPOINT, S3_BUCKET_NAME, S3_ACCESS_KEY_ID, or S3_SECRET_ACCESS_KEY in .dev.vars',
    );
    process.exit(1);
  }

  console.log(`Testing S3 connection -> ${endpoint} (bucket: ${bucket}, region: ${region})`);
  const aws = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: 's3',
    region,
  });

  const testKey = `_healthcheck/probe-${Date.now()}.txt`;
  const { objectUrl } = buildBucketAndObjectUrls(endpoint, bucket, testKey);

  // 1. Presign & execute PUT
  const putUrl = new URL(objectUrl);
  putUrl.searchParams.set('X-Amz-Expires', '120');
  const signedPut = await aws.sign(
    new Request(putUrl.toString(), {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain' },
    }),
    { aws: { signQuery: true } },
  );

  // 2. Check CORS preflight for browser uploads
  const preflight = await fetch(signedPut.url, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://atelier-proof.pages.dev',
      'Access-Control-Request-Method': 'PUT',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  const allowOrigin = preflight.headers.get('access-control-allow-origin');
  const allowMethods = preflight.headers.get('access-control-allow-methods');
  console.log(
    `CORS Preflight: HTTP ${preflight.status} | Allow-Origin: ${allowOrigin ?? 'MISSING'} | Allow-Methods: ${allowMethods ?? 'MISSING'}`,
  );

  const putRes = await fetch(signedPut.url, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/plain' },
    body: 'atelier-proof-b2-smoke-test',
  });
  if (!putRes.ok) {
    const body = await putRes.text();
    console.error(`PUT failed (${putRes.status}): ${body}`);
    process.exit(1);
  }
  console.log(`PUT OK (${putRes.status})`);

  // 3. Presign & execute GET
  const getUrl = new URL(objectUrl);
  getUrl.searchParams.set('X-Amz-Expires', '120');
  const signedGet = await aws.sign(new Request(getUrl.toString(), { method: 'GET' }), {
    aws: { signQuery: true },
  });
  const getRes = await fetch(signedGet.url);
  const text = await getRes.text();
  if (!getRes.ok || text !== 'atelier-proof-b2-smoke-test') {
    console.error(`GET failed (${getRes.status}): ${text}`);
    process.exit(1);
  }
  console.log(`GET OK (${getRes.status}, payload verified)`);

  // 4. Cleanup test object
  const delRes = await aws.fetch(objectUrl, { method: 'DELETE' });
  console.log(`DELETE cleanup (${delRes.status})`);

  if (!allowOrigin) {
    console.warn(
      'WARNING: CORS Allow-Origin header was missing. Browser uploads from https://atelier-proof.pages.dev may be blocked until B2 Bucket CORS Rules are enabled.',
    );
  } else {
    console.log('Backblaze B2 S3 storage + CORS verified successfully!');
  }
}

const cmd = process.argv[2];
const projectName = process.argv[3] || 'atelier-proof';

if (cmd === 'local') {
  setupLocal();
} else if (cmd === 'credentials') {
  showCredentials();
} else if (cmd === 'secrets') {
  syncSecrets(projectName);
} else if (cmd === 'test-s3') {
  void testS3Storage();
} else if (cmd === 'cors-s3') {
  void applyS3Cors();
} else {
  console.log(
    'Usage: node scripts/setup.ts <local|credentials|secrets|test-s3|cors-s3> [pages-project-name]',
  );
  process.exit(1);
}
