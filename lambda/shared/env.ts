export const env = {
  table: () => process.env.DYNAMODB_TABLE ?? 'delivery-manager-dev',
  assetsBucket: () => process.env.S3_BUCKET_NAME ?? process.env.ASSETS_BUCKET ?? '',
  region: () => process.env.AWS_REGION ?? 'us-east-1',
  // Local emulator (Floci) endpoints — unset in prod (real AWS defaults apply).
  awsEndpoint: () => process.env.AWS_ENDPOINT_URL?.trim() || undefined,
  dynamoEndpoint: () =>
    process.env.DYNAMODB_ENDPOINT?.trim() || process.env.AWS_ENDPOINT_URL?.trim() || undefined,
  s3Endpoint: () =>
    process.env.S3_ENDPOINT?.trim() || process.env.AWS_ENDPOINT_URL?.trim() || undefined,
  awsCredentials: () =>
    process.env.DYNAMODB_ENDPOINT || process.env.AWS_ENDPOINT_URL || process.env.S3_ENDPOINT
      ? {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'test',
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'test',
        }
      : undefined,
  jwtSecret: () => process.env.JWT_SECRET?.trim() || 'dev-only-insecure-secret-change-me',
  adminAllowedEmails: () =>
    (process.env.ADMIN_ALLOWED_EMAILS ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes('@')),
  webhookUrl: () => process.env.NOTIFICATION_WEBHOOK_URL?.trim() || undefined,
  resendApiKey: () => process.env.RESEND_API_KEY?.trim() || undefined,
  resendFrom: () =>
    process.env.RESEND_FROM_EMAIL?.trim() || 'Delivery Manager <onboarding@resend.dev>',
  allowDevAuth: () => process.env.ALLOW_DEV_AUTH === '1',
};
