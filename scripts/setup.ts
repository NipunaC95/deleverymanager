import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync, spawnSync } from 'node:child_process';

const root = process.cwd();
const devVarsPath = path.join(root, '.dev.vars');
const examplePath = path.join(root, '.dev.vars.example');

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
    if (/^JWT_SECRET=.*$/m.test(content)) {
      content = content.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${generated}`);
    } else {
      content = `JWT_SECRET=${generated}\n${content}`;
    }
    fs.writeFileSync(devVarsPath, content, 'utf8');
    console.log('Generated a secure random JWT_SECRET in .dev.vars');
  } else {
    console.log('Existing JWT_SECRET in .dev.vars preserved');
  }

  console.log('Applying local D1 SQL migrations...');
  const res = spawnSync(
    'npx',
    ['wrangler', 'd1', 'migrations', 'apply', 'delivery_manager_db', '--local'],
    { input: 'y\n', stdio: ['pipe', 'inherit', 'inherit'] },
  );
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
  console.log('Local setup complete. Start the app with: npm run dev:pages');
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
      !(key === 'ADMIN_SETUP_PASSWORD' && val === 'change-this-password'),
  );

  if (entries.length === 0) {
    console.error('No non-empty secrets found in .dev.vars.');
    process.exit(1);
  }

  const payload = JSON.stringify(Object.fromEntries(entries));
  const tmpFile = path.join(root, '.secrets.tmp.json');
  try {
    fs.writeFileSync(tmpFile, payload, 'utf8');
    console.log(
      `Uploading ${entries.length} secret(s) (${entries.map(([k]) => k).join(', ')}) to Pages project "${projectName}"...`,
    );
    execSync(
      `npx wrangler pages secret bulk "${tmpFile}" --project-name "${projectName}"`,
      { stdio: 'inherit' },
    );
  } finally {
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
  }
}

const cmd = process.argv[2];
const projectName = process.argv[3] || 'atelier-proof';

if (cmd === 'local') {
  setupLocal();
} else if (cmd === 'secrets') {
  syncSecrets(projectName);
} else {
  console.log('Usage: node scripts/setup.ts <local|secrets> [pages-project-name]');
  process.exit(1);
}
