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
import { CreateTableCommand, DynamoDBClient, ListTablesCommand } from '@aws-sdk/client-dynamodb';
import { CreateBucketCommand, PutBucketCorsCommand, S3Client, HeadBucketCommand } from '@aws-sdk/client-s3';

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
    console.log(`dynamodb table exists: ${tableName}`);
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
  console.log(`dynamodb table created: ${tableName}`);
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

async function main() {
  console.log(`Provisioning local AWS resources at ${endpoint} (Floci)…`);
  await ensureTable();
  await ensureBucket();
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
