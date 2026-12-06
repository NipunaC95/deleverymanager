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

  console.log(`Testing S3 connection -> ${endpoint}/${bucket} (region: ${region})`);
  const aws = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: 's3',
    region,
  });

  const testKey = `_healthcheck/probe-${Date.now()}.txt`;
  const objectUrl = `${endpoint}/${encodeURIComponent(bucket)}/${testKey}`;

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
} else {
  console.log(
    'Usage: node scripts/setup.ts <local|credentials|secrets|test-s3> [pages-project-name]',
  );
  process.exit(1);
}
