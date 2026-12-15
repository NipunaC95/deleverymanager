/**
 * Frontend API layer — single entry point for all backend communication.
 *
 *   client.ts        core fetch wrapper (ApiError, apiFetch) + token handling
 *   auth.ts          Cognito Hosted UI helpers (tokens, PKCE redirects)
 *   adminAuth.ts     /api/admin/me, logout, auth config
 *   adminGalleries.ts  gallery CRUD, photos, versions, presign, export, reminder…
 *   notifications.ts admin notifications
 *   settings.ts      studio settings + retention cleanup
 *   clientPortal.ts  /api/g/{slug}/… client gallery endpoints
 *   uploads.ts       presigned-URL uploads to S3
 */
export * from './client';
export * from './auth';
export * from './adminAuth';
export * from './adminGalleries';
export * from './notifications';
export * from './settings';
export * from './clientPortal';
export * from './uploads';
