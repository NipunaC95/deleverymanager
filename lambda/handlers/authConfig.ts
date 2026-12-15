import { createHandler, json } from 'delivery-manager-shared/http';

export const handler = createHandler(async () =>
  json({
    cognitoConfigured: Boolean(
      process.env.COGNITO_DOMAIN?.trim() && process.env.COGNITO_CLIENT_ID?.trim(),
    ),
    googleConfigured: Boolean(process.env.COGNITO_DOMAIN?.trim()),
    redirectUri: `${process.env.FRONTEND_ORIGIN ?? ''}/admin/login`,
  }),
);
