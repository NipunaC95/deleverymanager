/**
 * OpenAPI spec builder for the Delivery Manager API.
 *
 * Paths/operations are generated from the route registry in
 * `infra/lib/routes.ts` (single source of truth for CDK + dev shim), enriched
 * with per-route request/response metadata below. Used by
 * scripts/generate-openapi.ts (writes docs/openapi.{json,yaml}) and by the
 * dev shim (serves /api/openapi.json + Swagger UI at /api/docs).
 */
import { ROUTES, type RouteDef } from '../infra/lib/routes';

type Schema = Record<string, unknown>;

const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const arr = (items: Schema): Schema => ({ type: 'array', items });
const obj = (properties: Record<string, Schema>, required: string[] = []): Schema => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
});
const str = (extra: Schema = {}): Schema => ({ type: 'string', ...extra });
const num = (extra: Schema = {}): Schema => ({ type: 'number', ...extra });
const int = (extra: Schema = {}): Schema => ({ type: 'integer', ...extra });
const bool = (extra: Schema = {}): Schema => ({ type: 'boolean', ...extra });
const nullable = (schema: Schema): Schema => ({ anyOf: [schema, { type: 'null' }] });

interface RouteMeta {
  summary: string;
  description?: string;
  tags: string[];
  requestBody?: Schema;
  queryParams?: Array<{ name: string; schema?: Schema; description?: string }>;
  /** status -> [description, schema] */
  success: Record<string, [string, Schema]>;
  /** Extra content types (e.g. file downloads) replacing the JSON success body. */
  content?: Record<string, Schema>;
}

const ok = obj({ ok: bool() }, ['ok']);

const COMMON_ERRORS: Record<string, [string, Schema]> = {
  '400': ['Bad request', ref('Error')],
  '401': ['Authentication required', ref('Error')],
  '403': ['Forbidden', ref('Error')],
  '404': ['Not found', ref('Error')],
  '429': ['Too many failed attempts (unlock/PIN lockout)', ref('Error')],
  '500': ['Internal server error', ref('Error')],
};

const META: Record<string, RouteMeta> = {
  health: {
    summary: 'Health check',
    tags: ['System'],
    success: {
      '200': [
        'Service is up',
        obj({ ok: bool(), service: str(), timestamp: str({ format: 'date-time' }) }, [
          'ok',
          'service',
          'timestamp',
        ]),
      ],
    },
  },
  'admin-me': {
    summary: 'Current admin identity (from Cognito JWT claims)',
    tags: ['Admin Auth'],
    success: {
      '200': ['OK', obj({ admin: obj({ id: str(), email: str() }, ['id', 'email']) }, ['admin'])],
    },
  },
  'admin-logout': {
    summary: 'Sign out (client discards Cognito tokens)',
    tags: ['Admin Auth'],
    success: { '200': ['OK', ok] },
  },
  'auth-config': {
    summary: 'Auth configuration for the login page',
    tags: ['Admin Auth'],
    success: {
      '200': [
        'OK',
        obj({ cognitoConfigured: bool(), googleConfigured: bool(), redirectUri: str() }),
      ],
    },
  },
  'list-galleries': {
    summary: 'List all galleries with counts and live storage summary',
    tags: ['Admin Galleries'],
    success: {
      '200': [
        'OK',
        obj({ galleries: arr(ref('GalleryDTO')), storageSummary: ref('StorageSummaryDTO') }, [
          'galleries',
          'storageSummary',
        ]),
      ],
    },
  },
  'create-gallery': {
    summary: 'Create a gallery',
    tags: ['Admin Galleries'],
    requestBody: ref('CreateGalleryRequest'),
    success: { '201': ['Created', obj({ gallery: ref('GalleryDTO') }, ['gallery'])] },
  },
  'get-gallery': {
    summary: 'Gallery detail (paginated photos, download logs, notifications)',
    tags: ['Admin Galleries'],
    queryParams: [
      { name: 'limit', schema: int({ default: 50 }) },
      { name: 'offset', schema: int({ default: 0 }) },
    ],
    success: { '200': ['OK', ref('AdminGalleryDetailResponse')] },
  },
  'update-gallery': {
    summary: 'Update gallery fields / status transition',
    tags: ['Admin Galleries'],
    requestBody: ref('UpdateGalleryRequest'),
    success: { '200': ['OK', obj({ gallery: ref('GalleryDTO') }, ['gallery'])] },
  },
  'grant-round': {
    summary: 'Grant +1 revision round',
    tags: ['Admin Galleries'],
    success: { '200': ['OK', obj({ gallery: ref('GalleryDTO') }, ['gallery'])] },
  },
  'delete-gallery': {
    summary: 'Delete gallery (cascade: DB items + S3 objects)',
    tags: ['Admin Galleries'],
    success: { '200': ['OK', ok] },
  },
  'presign-upload': {
    summary: 'Presign a direct-to-S3 upload (proof/thumb/review/final/logo)',
    tags: ['Admin Galleries'],
    requestBody: ref('PresignUploadRequest'),
    success: { '200': ['OK', ref('PresignUploadResponse')] },
  },
  'create-photos': {
    summary: 'Register uploaded photos on a gallery',
    tags: ['Admin Galleries'],
    requestBody: obj(
      {
        photos: arr(
          obj(
            {
              id: str(),
              originalFilename: str(),
              proofR2Key: str({
                description: 'S3 key returned by presign-upload (proofS3Key also accepted)',
              }),
              thumbR2Key: str({
                description: 'S3 key returned by presign-upload (thumbS3Key also accepted)',
              }),
              sortOrder: int(),
              width: nullable(int()),
              height: nullable(int()),
              sizeBytes: int(),
            },
            ['originalFilename'],
          ),
        ),
      },
      ['photos'],
    ),
    success: { '201': ['Created', obj({ insertedIds: arr(str()) }, ['insertedIds'])] },
  },
  'delete-photo': {
    summary: 'Delete a photo (cascade: versions, annotations, S3 objects)',
    tags: ['Admin Galleries'],
    success: { '200': ['OK', ok] },
  },
  'create-version': {
    summary: 'Register a new edited version of a photo',
    tags: ['Admin Galleries'],
    requestBody: obj(
      {
        versionNumber: int({ description: 'Defaults to next available' }),
        reviewR2Key: str(),
        finalHiresR2Key: nullable(str()),
        finalWebR2Key: nullable(str()),
        sizeBytes: int(),
      },
      ['reviewR2Key'],
    ),
    success: {
      '201': ['Created', obj({ id: str(), versionNumber: int() }, ['id', 'versionNumber'])],
    },
  },
  'patch-annotation': {
    summary: 'Mark an annotation resolved/unresolved',
    tags: ['Admin Galleries'],
    requestBody: obj({ resolved: bool() }, ['resolved']),
    success: { '200': ['OK', obj({ ok: bool(), resolved: bool() }, ['ok', 'resolved'])] },
  },
  'export-selections': {
    summary: 'Export client selections (JSON default; ?format=csv|txt downloads a file)',
    tags: ['Admin Galleries'],
    queryParams: [{ name: 'format', schema: str({ enum: ['csv', 'txt'] }) }],
    success: {
      '200': [
        'OK',
        obj({
          count: int(),
          filenames: arr(str()),
          lightroomList: str(),
          lightroomBasenames: str(),
          captureOneList: str(),
          csv: str(),
        }),
      ],
    },
    content: {
      'text/csv': { schema: { type: 'string', format: 'binary' } },
      'text/plain': { schema: { type: 'string', format: 'binary' } },
    },
  },
  'archive-previews': {
    summary: 'Purge proof images of unselected photos (approved/delivered only)',
    tags: ['Admin Galleries'],
    success: {
      '200': [
        'OK',
        obj({ ok: bool(), archivedAt: str({ format: 'date-time' }), purgedCount: int() }, [
          'ok',
          'archivedAt',
          'purgedCount',
        ]),
      ],
    },
  },
  'send-reminder': {
    summary: 'Send client reminder (Resend email and/or webhook)',
    tags: ['Admin Galleries'],
    success: {
      '200': [
        'OK',
        obj(
          { ok: bool(), emailSent: bool(), emailNote: nullable(str()), webhookDispatched: bool() },
          ['ok', 'emailSent', 'webhookDispatched'],
        ),
      ],
    },
  },
  'list-notifications': {
    summary: 'Latest notifications + unread count',
    tags: ['Admin Notifications'],
    success: {
      '200': [
        'OK',
        obj({ notifications: arr(ref('NotificationDTO')), unreadCount: int() }, [
          'notifications',
          'unreadCount',
        ]),
      ],
    },
  },
  'read-notification': {
    summary: 'Mark one notification read',
    tags: ['Admin Notifications'],
    success: { '200': ['OK', ok] },
  },
  'read-all-notifications': {
    summary: 'Mark all notifications read',
    tags: ['Admin Notifications'],
    success: { '200': ['OK', ok] },
  },
  'get-settings': {
    summary: 'Studio settings, storage summary and per-gallery retention state',
    tags: ['Admin Settings'],
    success: { '200': ['OK', ref('AdminSettingsResponse')] },
  },
  'patch-settings': {
    summary: 'Update studio settings (auto-delete, quota)',
    tags: ['Admin Settings'],
    requestBody: ref('StudioSettingsPatchRequest'),
    success: { '200': ['OK', obj({ settings: ref('StudioSettingsDTO') }, ['settings'])] },
  },
  'run-cleanup': {
    summary: 'Run retention cleanup now',
    tags: ['Admin Settings'],
    success: {
      '200': [
        'OK',
        obj(
          {
            ok: bool(),
            processedGalleries: int(),
            deletedObjectsCount: int(),
            lastCleanupAt: str(),
          },
          ['ok'],
        ),
      ],
    },
  },
  'gallery-info': {
    summary: 'Public gallery preview info (title/status/expiry, no auth needed)',
    tags: ['Client Portal'],
    success: { '200': ['OK', ref('GalleryInfo')] },
  },
  'unlock-gallery': {
    summary: 'Unlock a gallery with its password (sets client session cookie)',
    tags: ['Client Portal'],
    requestBody: obj({ password: str() }, ['password']),
    success: { '200': ['OK', ok] },
  },
  'client-logout': {
    summary: 'Clear the client session cookie',
    tags: ['Client Portal'],
    success: { '200': ['OK', ok] },
  },
  'get-client-gallery': {
    summary: 'Client gallery view (photos page + PIN state)',
    description:
      'selectedOnly=true restricts the page to selected photos (used when the selection cap is reached). ' +
      'After proofing ends (SELECTION_SUBMITTED onwards) selected-only is the server default unless explicitly set to false.',
    tags: ['Client Portal'],
    queryParams: [
      { name: 'limit', schema: int({ default: 50 }) },
      { name: 'offset', schema: int({ default: 0 }) },
      { name: 'selectedOnly', schema: str({ enum: ['true', 'false'] }) },
    ],
    success: { '200': ['OK', ref('ClientGalleryResponse')] },
  },
  'patch-selection': {
    summary: 'Toggle selection / set selection note for one photo (PROOFING only)',
    tags: ['Client Portal'],
    requestBody: obj({ isSelected: bool(), selectionNote: nullable(str()) }),
    success: {
      '200': [
        'OK',
        obj({ ok: bool(), photoId: str(), isSelected: bool(), selectionNote: nullable(str()) }, [
          'ok',
          'photoId',
          'isSelected',
        ]),
      ],
    },
  },
  'submit-selection': {
    summary: 'Lock in the client selection (PROOFING → SELECTION_SUBMITTED)',
    tags: ['Client Portal'],
    success: {
      '200': [
        'OK',
        obj({ ok: bool(), status: str(), selectedCount: int() }, ['ok', 'status', 'selectedCount']),
      ],
    },
  },
  'photo-approval': {
    summary: 'Per-photo review approval (IN_REVIEW only)',
    tags: ['Client Portal'],
    requestBody: obj(
      { approvalStatus: str({ enum: ['PENDING', 'APPROVED', 'CHANGES_REQUESTED'] }) },
      ['approvalStatus'],
    ),
    success: {
      '200': ['OK', obj({ ok: bool(), approvalStatus: str() }, ['ok', 'approvalStatus'])],
    },
  },
  'create-photo-annotation': {
    summary: 'Add a pen/comment annotation during proofing (selected photos only)',
    tags: ['Client Portal'],
    requestBody: ref('AnnotationCreateRequest'),
    success: { '201': ['Created', obj({ annotation: ref('AnnotationDTO') }, ['annotation'])] },
  },
  'create-version-annotation': {
    summary: 'Add a pin annotation on an edited version (IN_REVIEW only)',
    tags: ['Client Portal'],
    requestBody: ref('AnnotationCreateRequest'),
    success: { '201': ['Created', obj({ annotation: ref('AnnotationDTO') }, ['annotation'])] },
  },
  'delete-client-annotation': {
    summary: 'Delete an unresolved annotation (proofing or review)',
    tags: ['Client Portal'],
    success: { '200': ['OK', ok] },
  },
  'submit-revisions': {
    summary: 'Submit revision requests for the round (IN_REVIEW → CHANGES_REQUESTED)',
    tags: ['Client Portal'],
    success: {
      '200': [
        'OK',
        obj({ ok: bool(), status: str(), currentRevisionRound: int() }, [
          'ok',
          'status',
          'currentRevisionRound',
        ]),
      ],
    },
  },
  'approve-gallery': {
    summary: 'Client approves the whole gallery (IN_REVIEW → APPROVED)',
    tags: ['Client Portal'],
    success: { '200': ['OK', obj({ ok: bool(), status: str() }, ['ok', 'status'])] },
  },
  'verify-pin': {
    summary: 'Verify the 4-digit download PIN (DELIVERED only)',
    tags: ['Client Portal'],
    requestBody: obj({ pin: str({ example: '1234' }) }, ['pin']),
    success: { '200': ['OK', obj({ ok: bool(), pinVerified: bool() }, ['ok', 'pinVerified'])] },
  },
  'list-downloads': {
    summary: 'Final download assets with presigned URLs (DELIVERED + PIN verified)',
    tags: ['Client Portal'],
    success: { '200': ['OK', obj({ assets: arr(ref('FinalDownloadAsset')) }, ['assets'])] },
  },
  'log-download': {
    summary: 'Record a final-download event (audit log)',
    tags: ['Client Portal'],
    requestBody: obj(
      {
        photoId: nullable(str()),
        filename: str(),
        variant: str({ enum: ['hires', 'web', 'zip-hires', 'zip-web'] }),
      },
      ['filename', 'variant'],
    ),
    success: { '201': ['Created', ok] },
  },
};

const SCHEMAS: Record<string, Schema> = {
  Error: obj({ error: str(), requestId: str() }, ['error']),
  GalleryStatus: str({
    enum: [
      'DRAFT',
      'PROOFING',
      'SELECTION_SUBMITTED',
      'EDITING',
      'IN_REVIEW',
      'CHANGES_REQUESTED',
      'APPROVED',
      'DELIVERED',
    ],
  }),
  WatermarkConfig: obj({
    mode: str({ enum: ['text', 'logo'] }),
    text: str(),
    logoDataUrl: nullable(str()),
    logoR2Key: nullable(str()),
    opacity: num({ minimum: 0.05, maximum: 1 }),
    position: str({ enum: ['center', 'bottom-right', 'diagonal-tile'] }),
    scale: num(),
  }),
  GalleryBrandingConfig: obj({
    studioName: str(),
    showSplashCover: bool(),
    welcomeNote: str(),
  }),
  GalleryDTO: obj(
    {
      id: str(),
      slug: str(),
      title: str(),
      clientName: str(),
      clientEmail: nullable(str()),
      status: ref('GalleryStatus'),
      maxSelections: int(),
      maxRevisionRounds: int(),
      currentRevisionRound: int(),
      hasDownloadPin: bool(),
      downloadPin: nullable(str()),
      coverPhotoId: nullable(str()),
      coverThumbUrl: nullable(str()),
      selectionDeadline: nullable(str()),
      expiresAt: nullable(str()),
      storageBytes: int(),
      deliveredAt: nullable(str()),
      archivedAt: nullable(str()),
      branding: ref('GalleryBrandingConfig'),
      watermarkConfig: ref('WatermarkConfig'),
      createdAt: str({ format: 'date-time' }),
      photoCount: int(),
      selectedCount: int(),
      flaggedCount: int(),
    },
    ['id', 'slug', 'title', 'clientName', 'status'],
  ),
  PhotoVersionDTO: obj({
    id: str(),
    photoId: str(),
    versionNumber: int(),
    reviewUrl: nullable(str()),
    hasFinalHires: bool(),
    hasFinalWeb: bool(),
    reviewR2Key: str(),
    finalHiresR2Key: nullable(str()),
    finalWebR2Key: nullable(str()),
    createdAt: str({ format: 'date-time' }),
    annotations: arr(ref('AnnotationDTO')),
  }),
  PhotoDTO: obj({
    id: str(),
    galleryId: str(),
    originalFilename: str(),
    thumbUrl: str(),
    proofUrl: str(),
    isSelected: bool(),
    selectionNote: nullable(str()),
    approvalStatus: str({ enum: ['PENDING', 'APPROVED', 'CHANGES_REQUESTED'] }),
    sortOrder: int(),
    width: nullable(int()),
    height: nullable(int()),
    annotations: arr(ref('AnnotationDTO')),
    versions: arr(ref('PhotoVersionDTO')),
  }),
  AnnotationDTO: obj({
    id: str(),
    photoId: str(),
    photoVersionId: nullable(str()),
    revisionRound: int(),
    xPercent: num({ minimum: 0, maximum: 100 }),
    yPercent: num({ minimum: 0, maximum: 100 }),
    strokes: nullable(arr(arr(obj({ x: num(), y: num() })))),
    comment: str(),
    resolved: bool(),
    createdAt: str({ format: 'date-time' }),
  }),
  NotificationDTO: obj({
    id: str(),
    galleryId: str(),
    gallerySlug: str(),
    galleryTitle: str(),
    clientName: str(),
    type: str({ enum: ['SELECTION_SUBMITTED', 'REVISION_REQUESTED', 'GALLERY_APPROVED'] }),
    title: str(),
    message: str(),
    flaggedPhotoCount: int(),
    isRead: bool(),
    createdAt: str({ format: 'date-time' }),
  }),
  DownloadLogDTO: obj({
    id: str(),
    galleryId: str(),
    photoId: nullable(str()),
    filename: str(),
    variant: str(),
    userAgent: nullable(str()),
    createdAt: str({ format: 'date-time' }),
  }),
  StudioSettingsDTO: obj({
    autoDeleteEnabled: bool(),
    autoDeleteDays: int(),
    autoDeleteMode: str({ enum: ['files_only', 'full_gallery'] }),
    storageQuotaGb: int(),
    lastCleanupAt: nullable(str()),
    updatedAt: str({ format: 'date-time' }),
  }),
  StorageSummaryDTO: obj({ totalBytes: int(), totalObjects: int(), source: str() }),
  RetentionGalleryItem: obj({
    id: str(),
    slug: str(),
    title: str(),
    clientName: str(),
    status: ref('GalleryStatus'),
    storageBytes: int(),
    deliveredAt: nullable(str()),
    archivedAt: nullable(str()),
    deleteAfterAt: nullable(str()),
    daysRemaining: nullable(int()),
    isDue: bool(),
  }),
  AdminSettingsResponse: obj({
    settings: ref('StudioSettingsDTO'),
    storageSummary: ref('StorageSummaryDTO'),
    galleries: arr(ref('RetentionGalleryItem')),
    capabilities: obj({
      storageConfigured: bool(),
      googleSsoConfigured: bool(),
      cognitoConfigured: bool(),
      resendConfigured: bool(),
      webhookConfigured: bool(),
    }),
  }),
  AdminGalleryDetailResponse: obj({
    gallery: ref('GalleryDTO'),
    photos: arr(ref('PhotoDTO')),
    totalPhotos: int(),
    hasMore: bool(),
    downloadLogs: arr(ref('DownloadLogDTO')),
    notifications: arr(ref('NotificationDTO')),
  }),
  ClientGalleryResponse: obj({
    gallery: ref('GalleryDTO'),
    photos: arr(ref('PhotoDTO')),
    totalPhotos: int(),
    hasMore: bool(),
    pinRequired: bool(),
    pinVerified: bool(),
  }),
  GalleryInfo: obj({
    slug: str(),
    title: str(),
    clientName: str(),
    status: ref('GalleryStatus'),
    expired: bool(),
    authenticated: bool(),
    selectionDeadline: nullable(str()),
    expiresAt: nullable(str()),
  }),
  FinalDownloadAsset: obj({
    photoId: str(),
    filename: str(),
    versionNumber: int(),
    hiresUrl: nullable(str()),
    webUrl: nullable(str()),
  }),
  PresignUploadRequest: obj(
    {
      filename: str(),
      contentType: str({ example: 'image/webp' }),
      kind: str({ enum: ['proof', 'thumb', 'review', 'final-hires', 'final-web', 'logo'] }),
      photoId: str(),
      versionNumber: int(),
    },
    ['filename', 'contentType', 'kind'],
  ),
  PresignUploadResponse: obj(
    {
      key: str(),
      uploadUrl: str({ format: 'uri' }),
      method: str({ enum: ['PUT'] }),
      headers: obj({}, []),
    },
    ['key', 'uploadUrl', 'method', 'headers'],
  ),
  CreateGalleryRequest: obj(
    {
      title: str(),
      clientName: str(),
      clientEmail: nullable(str()),
      slug: str(),
      password: str({ minLength: 4, format: 'password' }),
      maxSelections: int({ default: 25 }),
      maxRevisionRounds: int({ default: 2 }),
      downloadPin: nullable(str({ pattern: '^\\d{4}$' })),
      selectionDeadline: nullable(str({ format: 'date-time' })),
      expiresAt: nullable(str({ format: 'date-time' })),
      branding: ref('GalleryBrandingConfig'),
      watermarkConfig: ref('WatermarkConfig'),
    },
    ['title', 'clientName', 'password'],
  ),
  UpdateGalleryRequest: obj({
    title: str(),
    clientName: str(),
    clientEmail: nullable(str()),
    password: str({ minLength: 4, format: 'password' }),
    status: ref('GalleryStatus'),
    forceStatus: bool(),
    maxSelections: int(),
    maxRevisionRounds: int(),
    downloadPin: nullable(str({ pattern: '^\\d{4}$' })),
    coverPhotoId: nullable(str()),
    selectionDeadline: nullable(str()),
    expiresAt: nullable(str()),
    branding: ref('GalleryBrandingConfig'),
    watermarkConfig: ref('WatermarkConfig'),
  }),
  AnnotationCreateRequest: obj(
    {
      xPercent: num({ minimum: 0, maximum: 100 }),
      yPercent: num({ minimum: 0, maximum: 100 }),
      comment: str(),
      strokes: nullable(arr(arr(obj({ x: num(), y: num() })))),
    },
    ['xPercent', 'yPercent', 'comment'],
  ),
  StudioSettingsPatchRequest: obj({
    autoDeleteEnabled: bool(),
    autoDeleteDays: int({ minimum: 1, maximum: 3650 }),
    autoDeleteMode: str({ enum: ['files_only', 'full_gallery'] }),
    storageQuotaGb: int({ minimum: 1, maximum: 1000 }),
  }),
};

function operationFor(route: RouteDef): Schema {
  const meta = META[route.id];
  if (!meta) throw new Error(`Missing OpenAPI metadata for route ${route.id}`);

  const pathParams = [...route.path.matchAll(/\{(\w+)\}/g)].map((m) => ({
    name: m[1],
    in: 'path',
    required: true,
    schema: { type: 'string' },
  }));
  const queryParams = (meta.queryParams ?? []).map((q) => ({
    name: q.name,
    in: 'query',
    required: false,
    ...(q.description ? { description: q.description } : {}),
    schema: q.schema ?? { type: 'string' },
  }));

  const responses: Record<string, Schema> = {};
  for (const [status, [description, schema]] of Object.entries(meta.success)) {
    responses[status] = {
      description,
      content: {
        'application/json': { schema },
        ...(status === '200' && meta.content ? meta.content : {}),
      },
    };
  }
  for (const [status, [description, schema]] of Object.entries(COMMON_ERRORS)) {
    if (!responses[status]) {
      responses[status] = { description, content: { 'application/json': { schema } } };
    }
  }

  return {
    operationId: route.id,
    summary: meta.summary,
    ...(meta.description ? { description: meta.description } : {}),
    tags: meta.tags,
    ...(route.auth === 'admin' ? { security: [{ cognitoBearer: [] }] } : {}),
    ...(pathParams.length || queryParams.length
      ? { parameters: [...pathParams, ...queryParams] }
      : {}),
    ...(meta.requestBody
      ? {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: meta.requestBody } },
          },
        }
      : {}),
    responses,
  };
}

export function buildOpenApiSpec(): Record<string, unknown> {
  const paths: Record<string, Record<string, Schema>> = {};
  for (const route of ROUTES) {
    paths[route.path] = {
      ...(paths[route.path] ?? {}),
      [route.method.toLowerCase()]: operationFor(route),
    };
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'Delivery Manager API',
      version: '1.0.0',
      description:
        'Freelance photo proofing & delivery API. Admin routes require a Cognito access token (Authorization: Bearer …); ' +
        'client routes use the gallery-password session cookie. In production the API is served same-origin behind ' +
        'CloudFront at /api/*; locally the Vite dev server proxies /api to the dev shim (Floci-backed).',
    },
    servers: [
      {
        url: 'https://{cdnDomain}',
        variables: {
          cdnDomain: {
            default: '<your-cloudfront-domain>',
            description: 'CloudFront distribution domain in prod',
          },
        },
        description: 'Production (CloudFront → API Gateway)',
      },
      { url: 'http://localhost:5173', description: 'Local frontend (Vite proxy → dev shim)' },
      { url: 'http://127.0.0.1:8788', description: 'Local dev shim direct (Floci-backed)' },
    ],
    tags: [
      { name: 'System' },
      { name: 'Admin Auth' },
      { name: 'Admin Galleries' },
      { name: 'Admin Notifications' },
      { name: 'Admin Settings' },
      { name: 'Client Portal' },
    ],
    paths,
    components: {
      securitySchemes: {
        cognitoBearer: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description:
            'Cognito access token issued via Hosted UI (Google federation) or Floci managed login',
        },
        clientCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: 'atelier_client_session',
          description:
            'Client gallery session cookie set by POST /api/g/{slug}/unlock (and /verify-pin)',
        },
      },
      schemas: SCHEMAS,
    },
  };
}
