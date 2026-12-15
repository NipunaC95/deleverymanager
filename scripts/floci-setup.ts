#!/usr/bin/env node
/**
 * Provisions this app's local AWS resources in Floci (idempotent):
 *   - DynamoDB table `delivery-manager-dev` (PK/SK + GSI1/GSI2, on-demand)
 *   - S3 assets bucket `delivery-manager-assets-dev` (+ CORS for :5173/:4173)
 *
 * Floci (https://floci.io) is the local-dev AWS emulator — same services and
 * wire protocols as prod, which still deploys to real AWS via CDK.
 *
 *   docker compose up -d floci
 *   npm run dev:floci        # floci + this setup + dev API shim
 *
 * Env overrides: FLOCI_ENDPOINT (default http://localhost:4566),
 * DYNAMODB_TABLE, S3_BUCKET_NAME, AWS_REGION.
 */
import {
  CreateTableCommand,
  DynamoDBClient,
  ListTablesCommand,
  UpdateTimeToLiveCommand,
} from '@aws-sdk/client-dynamodb';
import { CreateBucketCommand, PutBucketCorsCommand, S3Client, HeadBucketCommand } from '@aws-sdk/client-s3';
import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  CreateGroupCommand,
  CreateIdentityProviderCommand,
  CreateUserPoolCommand,
  CreateUserPoolClientCommand,
  ListUserPoolClientsCommand,
  ListUserPoolsCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const endpoint = process.env.FLOCI_ENDPOINT || process.env.AWS_ENDPOINT_URL || 'http://localhost:4566';
const region = process.env.AWS_REGION || 'us-east-1';
const tableName = process.env.DYNAMODB_TABLE || 'delivery-manager-dev';
const bucketName = process.env.S3_BUCKET_NAME || 'delivery-manager-assets-dev';
const credentials = {
  accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'test',
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'test',
};

async function ensureTable() {
  const client = new DynamoDBClient({ endpoint, region, credentials });
  const { TableNames } = await client.send(new ListTablesCommand({}));
  if (TableNames?.includes(tableName)) {
    await client
      .send(
        new UpdateTimeToLiveCommand({
          TableName: tableName,
          TimeToLiveSpecification: { Enabled: true, AttributeName: 'ttlEpoch' },
        }),
      )
      .catch(() => undefined);
    console.log(`dynamodb table exists: ${tableName} (TTL ensured)`);
    return;
  }
  await client.send(
    new CreateTableCommand({
      TableName: tableName,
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
      GlobalSecondaryIndexes: [
        {
          IndexName: 'GSI1',
          KeySchema: [
            { AttributeName: 'GSI1PK', KeyType: 'HASH' },
            { AttributeName: 'GSI1SK', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'ALL' },
        },
        {
          IndexName: 'GSI2',
          KeySchema: [
            { AttributeName: 'GSI2PK', KeyType: 'HASH' },
            { AttributeName: 'GSI2SK', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'ALL' },
        },
      ],
    }),
  );
  await client.send(
    new UpdateTimeToLiveCommand({
      TableName: tableName,
      TimeToLiveSpecification: { Enabled: true, AttributeName: 'ttlEpoch' },
    }),
  );
  console.log(`dynamodb table created: ${tableName} (TTL ttlEpoch enabled)`);
}

async function ensureBucket() {
  const client = new S3Client({ endpoint, region, credentials, forcePathStyle: true });
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucketName }));
    console.log(`s3 bucket exists: ${bucketName}`);
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: bucketName }));
    console.log(`s3 bucket created: ${bucketName}`);
  }
  await client.send(
    new PutBucketCorsCommand({
      Bucket: bucketName,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: ['http://localhost:5173', 'http://localhost:4173'],
            AllowedMethods: ['GET', 'PUT', 'HEAD'],
            AllowedHeaders: ['*'],
            ExposeHeaders: ['ETag'],
            MaxAgeSeconds: 3000,
          },
        ],
      },
    }),
  );
  console.log(`s3 bucket CORS configured: ${bucketName}`);
}

const POOL_NAME = 'delivery-manager-admins-dev';
const CLIENT_NAME = 'delivery-manager-web-local';
const TEST_ADMIN = { email: 'admin@example.com', password: 'Test1234!' };

async function ensureCognito() {
  const client = new CognitoIdentityProviderClient({ endpoint, region, credentials });
  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const hasGoogle = Boolean(googleClientId && googleClientSecret);

  const pools = await client.send(new ListUserPoolsCommand({ MaxResults: 60 }));
  let poolId = pools.UserPools?.find((p) => p.Name === POOL_NAME)?.Id;
  if (!poolId) {
    const created = await client.send(
      new CreateUserPoolCommand({
        PoolName: POOL_NAME,
        UsernameAttributes: ['email'],
        AutoVerifiedAttributes: ['email'],
        Policies: { PasswordPolicy: { MinimumLength: 8, RequireLowercase: true, RequireUppercase: true, RequireNumbers: true, RequireSymbols: false } },
      }),
    );
    poolId = created.UserPool?.Id;
    console.log(`cognito pool created: ${POOL_NAME} (${poolId})`);
  } else {
    console.log(`cognito pool exists: ${POOL_NAME} (${poolId})`);
  }
  if (!poolId) throw new Error('Failed to resolve Floci user pool id');

  try {
    await client.send(new CreateGroupCommand({ UserPoolId: poolId, GroupName: 'admin' }));
    console.log('cognito group created: admin');
  } catch {
    console.log('cognito group exists: admin');
  }

  if (hasGoogle) {
    try {
      await client.send(
        new CreateIdentityProviderCommand({
          UserPoolId: poolId,
          ProviderName: 'Google',
          ProviderType: 'Google',
          ProviderDetails: {
            client_id: googleClientId!,
            client_secret: googleClientSecret!,
            authorize_scopes: 'openid email profile',
          },
          AttributeMapping: { email: 'email', given_name: 'given_name', family_name: 'family_name' },
        }),
      );
      console.log('cognito Google IdP created');
      console.log(`  Register this redirect URI in your Google OAuth client: ${endpoint}/cognito-idp/oauth2/idpresponse`);
    } catch (err) {
      console.log('cognito Google IdP exists (or create failed):', err instanceof Error ? err.message : err);
    }
  } else {
    console.log('GOOGLE_CLIENT_ID/SECRET not set — skipping Google IdP (managed-login test user still created)');
  }

  const clients = await client.send(new ListUserPoolClientsCommand({ UserPoolId: poolId, MaxResults: 60 }));
  let clientId = clients.UserPoolClients?.find((c) => c.ClientName === CLIENT_NAME)?.ClientId;
  if (!clientId) {
    const created = await client.send(
      new CreateUserPoolClientCommand({
        UserPoolId: poolId,
        ClientName: CLIENT_NAME,
        ExplicitAuthFlows: ['ALLOW_USER_SRP_AUTH', 'ALLOW_REFRESH_TOKEN_AUTH'],
        SupportedIdentityProviders: hasGoogle ? ['Google', 'COGNITO'] : ['COGNITO'],
        AllowedOAuthFlows: ['code'],
        AllowedOAuthFlowsUserPoolClient: true,
        AllowedOAuthScopes: ['openid', 'email', 'profile'],
        CallbackURLs: ['http://localhost:5173/admin/login'],
        LogoutURLs: ['http://localhost:5173/admin/login'],
        GenerateSecret: false,
      }),
    );
    clientId = created.UserPoolClient?.ClientId;
    console.log(`cognito client created: ${CLIENT_NAME} (${clientId})`);
  } else {
    console.log(`cognito client exists: ${CLIENT_NAME} (${clientId})`);
  }

  // Local test admin (managed-login username/password sign-in against Floci).
  try {
    await client.send(
      new AdminCreateUserCommand({
        UserPoolId: poolId,
        Username: TEST_ADMIN.email,
        UserAttributes: [{ Name: 'email', Value: TEST_ADMIN.email }],
        MessageAction: 'SUPPRESS',
      }),
    );
    console.log(`cognito test user created: ${TEST_ADMIN.email}`);
  } catch {
    console.log(`cognito test user exists: ${TEST_ADMIN.email}`);
  }
  await client.send(new AdminSetUserPasswordCommand({ UserPoolId: poolId, Username: TEST_ADMIN.email, Password: TEST_ADMIN.password, Permanent: true }));
  await client.send(new AdminAddUserToGroupCommand({ UserPoolId: poolId, Username: TEST_ADMIN.email, GroupName: 'admin' }));

  // Frontend env (merged into frontend/.env.local, preserving other keys like Sentry).
  const envFile = join(process.cwd(), 'frontend/.env.local');
  const existing = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
  const lines = existing.split('\n').filter((l) => l && !l.startsWith('VITE_COGNITO_'));
  lines.push(
    `VITE_COGNITO_DOMAIN=${endpoint}`,
    `VITE_COGNITO_CLIENT_ID=${clientId}`,
    'VITE_COGNITO_REDIRECT_URI=http://localhost:5173/admin/login',
    'VITE_COGNITO_PATH_PREFIX=/cognito-idp',
  );
  if (hasGoogle) lines.push('VITE_COGNITO_IDENTITY_PROVIDER=Google');
  writeFileSync(envFile, lines.join('\n') + '\n');
  console.log(`frontend/.env.local updated (VITE_COGNITO_*${hasGoogle ? ' + Google' : ''})`);
  console.log(`  Local managed-login test user: ${TEST_ADMIN.email} / ${TEST_ADMIN.password}`);
}

async function main() {
  console.log(`Provisioning local AWS resources at ${endpoint} (Floci)…`);
  await ensureTable();
  await ensureBucket();
  await ensureCognito();
  console.log('\nLocal env for the app:');
  console.log(`  AWS_ENDPOINT_URL=${endpoint}`);
  console.log(`  AWS_REGION=${region}`);
  console.log(`  AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test`);
  console.log(`  DYNAMODB_TABLE=${tableName}`);
  console.log(`  S3_BUCKET_NAME=${bucketName}`);
}

main().catch((err) => {
  console.error('floci-setup failed (is Floci running? `docker compose up -d floci`)');
  console.error(err);
  process.exit(1);
});
