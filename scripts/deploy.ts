#!/usr/bin/env node
/**
 * One-command AWS deployment (TypeScript):
 *   npm run deploy [-- --stage prod] [--infra-only] [--frontend-only] [--skip-build]
 *
 * 1. cdk deploy (props from env/context) -> writes infra-outputs.json
 * 2. Merges CloudFront callback URL into the Cognito app client
 * 3. Builds the Vite frontend with VITE_COGNITO_* from stack outputs
 * 4. aws s3 sync frontend/dist/ -> frontend bucket + CloudFront invalidation
 *
 * Env: AWS_PROFILE, CDK_DEFAULT_REGION, JWT_SECRET, GOOGLE_CLIENT_ID,
 *      GOOGLE_CLIENT_SECRET, ADMIN_ALLOWED_EMAILS, NOTIFICATION_WEBHOOK_URL,
 *      RESEND_API_KEY, RESEND_FROM_EMAIL
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CognitoIdentityProviderClient, DescribeUserPoolClientCommand, UpdateUserPoolClientCommand } from '@aws-sdk/client-cognito-identity-provider';

const root = process.cwd();
const args = process.argv.slice(2);
const stage = flagValue('--stage') ?? 'dev';
const infraOnly = args.includes('--infra-only');
const frontendOnly = args.includes('--frontend-only');
const skipBuild = args.includes('--skip-build');
const region = process.env.CDK_DEFAULT_REGION ?? process.env.AWS_REGION ?? 'us-east-1';

function flagValue(name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
function run(cmd: string, env: Record<string, string> = {}) {
  console.log(`\n$ ${cmd}`);
  execSync(cmd, { stdio: 'inherit', cwd: root, env: { ...process.env, ...env } });
}
function readOutputs(): Record<string, string> {
  const file = join(root, 'infra-outputs.json');
  if (!existsSync(file)) throw new Error('infra-outputs.json not found — run a full deploy first.');
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Record<string, string>>;
  const stack = Object.values(parsed)[0] ?? {};
  return stack;
}

async function addCognitoCallback(outputs: Record<string, string>) {
  const poolId = outputs.UserPoolId;
  const clientId = outputs.UserPoolClientId;
  const cdn = outputs.DistributionDomainName;
  if (!poolId || !clientId || !cdn) return;
  const callback = `https://${cdn}/admin/login`;
  const client = new CognitoIdentityProviderClient({ region });
  const existing = await client.send(new DescribeUserPoolClientCommand({ UserPoolId: poolId, ClientId: clientId }));
  const c = existing.UserPoolClient;
  const merge = (urls: string[] | undefined) => [...new Set([...(urls ?? []), callback, 'http://localhost:5173/admin/login', 'http://localhost:4173/admin/login'])];
  await client.send(new UpdateUserPoolClientCommand({
    UserPoolId: poolId,
    ClientId: clientId,
    CallbackURLs: merge(c?.CallbackURLs),
    LogoutURLs: merge(c?.LogoutURLs),
    AllowedOAuthFlows: c?.AllowedOAuthFlows,
    AllowedOAuthScopes: c?.AllowedOAuthScopes,
    AllowedOAuthFlowsUserPoolClient: c?.AllowedOAuthFlowsUserPoolClient,
    SupportedIdentityProviders: c?.SupportedIdentityProviders,
    ExplicitAuthFlows: c?.ExplicitAuthFlows,
    ReadAttributes: c?.ReadAttributes,
    WriteAttributes: c?.WriteAttributes,
    PreventUserExistenceErrors: c?.PreventUserExistenceErrors,
  }));
  console.log(`Cognito callback updated: ${callback}`);
}

async function main() {
  let outputs: Record<string, string> = existsSync(join(root, 'infra-outputs.json')) ? readOutputs() : {};

  if (!frontendOnly) {
    // Shared Lambda Layer must be built before CDK synth/deploy.
    run('npx tsx scripts/build-layer.ts');
    const ctxFlags = [
      `--context stage=${stage}`,
      ...(process.env.GOOGLE_CLIENT_ID ? [`--context googleClientId=${process.env.GOOGLE_CLIENT_ID}`] : []),
      ...(process.env.GOOGLE_CLIENT_SECRET ? [`--context googleClientSecret=${process.env.GOOGLE_CLIENT_SECRET}`] : []),
      ...(process.env.ADMIN_ALLOWED_EMAILS ? [`--context adminAllowedEmails=${process.env.ADMIN_ALLOWED_EMAILS}`] : []),
      ...(process.env.JWT_SECRET ? [`--context jwtSecret=${process.env.JWT_SECRET}`] : []),
    ].join(' ');
    run(`npx cdk deploy --require-approval never --outputs-file infra-outputs.json ${ctxFlags}`, { CDK_DEFAULT_REGION: region });
    outputs = readOutputs();
    await addCognitoCallback(outputs);
  }
  if (infraOnly) { console.log('\nInfra deployed. Outputs:', outputs); return; }

  const viteEnv: Record<string, string> = {
    VITE_COGNITO_DOMAIN: outputs.CognitoDomain ?? '',
    VITE_COGNITO_CLIENT_ID: outputs.UserPoolClientId ?? '',
    VITE_COGNITO_REDIRECT_URI: outputs.DistributionDomainName ? `https://${outputs.DistributionDomainName}/admin/login` : 'http://localhost:5173/admin/login',
    VITE_API_BASE_URL: '',
    ...(process.env.GOOGLE_CLIENT_ID ? { VITE_COGNITO_IDENTITY_PROVIDER: 'Google' } : {}),
  };
  writeFileSync(join(root, '.env.aws'), Object.entries(viteEnv).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
  if (!skipBuild) run('npm run build', viteEnv);

  const bucket = outputs.FrontendBucketName;
  const distId = outputs.DistributionId;
  if (!bucket) throw new Error('FrontendBucketName missing from stack outputs.');
  run(`aws s3 sync frontend/dist/ s3://${bucket}/ --delete --region ${region}`);
  if (distId) run(`aws cloudfront create-invalidation --distribution-id ${distId} --paths '/*' --region ${region}`);
  console.log(`\nDeployed: https://${outputs.DistributionDomainName}`);
  console.log(`API:      ${outputs.ApiEndpoint}`);
}
main().catch((err) => { console.error(err); process.exit(1); });
