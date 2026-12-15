export const env = {
  table: () => process.env.DYNAMODB_TABLE ?? 'delivery-manager-dev',
  assetsBucket: () => process.env.S3_BUCKET_NAME ?? process.env.ASSETS_BUCKET ?? '',
  region: () => process.env.AWS_REGION ?? 'us-east-1',
  dynamoEndpoint: () => process.env.DYNAMODB_ENDPOINT || undefined,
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
