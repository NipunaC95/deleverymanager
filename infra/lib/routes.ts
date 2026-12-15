// Per-route Lambda registry — single source of truth for CDK + local dev shim.
// entry = file under lambda/handlers/<entry>.ts exporting `handler`.
export type RouteAuth = 'public' | 'admin';
export interface RouteDef {
  id: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  path: string;
  entry: string;
  auth: RouteAuth;
  memorySize?: number;
  timeoutSeconds?: number;
}

export const ROUTES: RouteDef[] = [
  { id: 'health', method: 'GET', path: '/api/health', entry: 'health', auth: 'public' },

  // Admin auth (Cognito session introspection; Google SSO happens in Hosted UI)
  { id: 'admin-me', method: 'GET', path: '/api/admin/me', entry: 'adminMe', auth: 'admin' },
  { id: 'admin-logout', method: 'POST', path: '/api/admin/logout', entry: 'adminLogout', auth: 'admin' },
  { id: 'auth-config', method: 'GET', path: '/api/admin/auth/config', entry: 'authConfig', auth: 'public' },

  // Admin galleries
  { id: 'list-galleries', method: 'GET', path: '/api/admin/galleries', entry: 'listGalleries', auth: 'admin' },
  { id: 'create-gallery', method: 'POST', path: '/api/admin/galleries', entry: 'createGallery', auth: 'admin' },
  { id: 'get-gallery', method: 'GET', path: '/api/admin/galleries/{id}', entry: 'getGallery', auth: 'admin' },
  { id: 'update-gallery', method: 'PATCH', path: '/api/admin/galleries/{id}', entry: 'updateGallery', auth: 'admin' },
  { id: 'grant-round', method: 'POST', path: '/api/admin/galleries/{id}/grant-round', entry: 'grantRound', auth: 'admin' },
  { id: 'delete-gallery', method: 'DELETE', path: '/api/admin/galleries/{id}', entry: 'deleteGallery', auth: 'admin', timeoutSeconds: 30 },
  { id: 'presign-upload', method: 'POST', path: '/api/admin/galleries/{id}/presign-upload', entry: 'presignUpload', auth: 'admin' },
  { id: 'create-photos', method: 'POST', path: '/api/admin/galleries/{id}/photos', entry: 'createPhotos', auth: 'admin', timeoutSeconds: 30 },
  { id: 'delete-photo', method: 'DELETE', path: '/api/admin/galleries/{id}/photos/{photoId}', entry: 'deletePhoto', auth: 'admin' },
  { id: 'create-version', method: 'POST', path: '/api/admin/galleries/{id}/photos/{photoId}/versions', entry: 'createVersion', auth: 'admin' },
  { id: 'patch-annotation', method: 'PATCH', path: '/api/admin/galleries/{id}/annotations/{annotationId}', entry: 'patchAnnotation', auth: 'admin' },
  { id: 'export-selections', method: 'GET', path: '/api/admin/galleries/{id}/export-selections', entry: 'exportSelections', auth: 'admin' },
  { id: 'archive-previews', method: 'POST', path: '/api/admin/galleries/{id}/archive-previews', entry: 'archivePreviews', auth: 'admin', timeoutSeconds: 30 },
  { id: 'send-reminder', method: 'POST', path: '/api/admin/galleries/{id}/send-reminder', entry: 'sendReminder', auth: 'admin' },

  // Admin notifications
  { id: 'list-notifications', method: 'GET', path: '/api/admin/notifications', entry: 'listNotifications', auth: 'admin' },
  { id: 'read-notification', method: 'PATCH', path: '/api/admin/notifications/{id}/read', entry: 'patchNotification', auth: 'admin' },
  { id: 'read-all-notifications', method: 'POST', path: '/api/admin/notifications/read-all', entry: 'readAllNotifications', auth: 'admin' },

  // Admin settings / retention
  { id: 'get-settings', method: 'GET', path: '/api/admin/settings', entry: 'getSettings', auth: 'admin' },
  { id: 'patch-settings', method: 'PATCH', path: '/api/admin/settings', entry: 'patchSettings', auth: 'admin' },
  { id: 'run-cleanup', method: 'POST', path: '/api/admin/settings/run-cleanup', entry: 'runCleanup', auth: 'admin', timeoutSeconds: 60 },

  // Client portal (gallery password + PIN cookie, unchanged behavior)
  { id: 'gallery-info', method: 'GET', path: '/api/g/{slug}/info', entry: 'galleryInfo', auth: 'public' },
  { id: 'unlock-gallery', method: 'POST', path: '/api/g/{slug}/unlock', entry: 'unlockGallery', auth: 'public' },
  { id: 'client-logout', method: 'POST', path: '/api/g/{slug}/logout', entry: 'clientLogout', auth: 'public' },
  { id: 'get-client-gallery', method: 'GET', path: '/api/g/{slug}', entry: 'getClientGallery', auth: 'public' },
  { id: 'patch-selection', method: 'PATCH', path: '/api/g/{slug}/photos/{photoId}/selection', entry: 'patchSelection', auth: 'public' },
  { id: 'submit-selection', method: 'POST', path: '/api/g/{slug}/submit-selection', entry: 'submitSelection', auth: 'public' },
  { id: 'photo-approval', method: 'POST', path: '/api/g/{slug}/photos/{photoId}/approval', entry: 'photoApproval', auth: 'public' },
  { id: 'create-photo-annotation', method: 'POST', path: '/api/g/{slug}/photos/{photoId}/annotations', entry: 'createPhotoAnnotation', auth: 'public' },
  { id: 'create-version-annotation', method: 'POST', path: '/api/g/{slug}/versions/{versionId}/annotations', entry: 'createVersionAnnotation', auth: 'public' },
  { id: 'delete-client-annotation', method: 'DELETE', path: '/api/g/{slug}/annotations/{annotationId}', entry: 'deleteClientAnnotation', auth: 'public' },
  { id: 'submit-revisions', method: 'POST', path: '/api/g/{slug}/submit-revisions', entry: 'submitRevisions', auth: 'public' },
  { id: 'approve-gallery', method: 'POST', path: '/api/g/{slug}/approve-gallery', entry: 'approveGallery', auth: 'public' },
  { id: 'verify-pin', method: 'POST', path: '/api/g/{slug}/verify-pin', entry: 'verifyPin', auth: 'public' },
  { id: 'list-downloads', method: 'GET', path: '/api/g/{slug}/downloads', entry: 'listDownloads', auth: 'public' },
  { id: 'log-download', method: 'POST', path: '/api/g/{slug}/downloads/log', entry: 'logDownload', auth: 'public' },
];
