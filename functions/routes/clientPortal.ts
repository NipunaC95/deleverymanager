import { Hono } from 'hono';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import * as schema from '../db/schema';
import type { AppEnv } from '../types';
import { verifyPassword } from '../lib/crypto';
import { presignR2Get } from '../lib/r2';
import { hydrateGalleryPhotosPage, toGalleryDTO } from '../lib/galleryMapper';
import { dispatchNotificationWebhook } from '../lib/notify';
import { runInBackground } from '../lib/background';
import {
  clearClientCookie,
  issueClientCookie,
  readClientSession,
} from '../middleware/auth';
import type {
  AnnotationPoint,
  DownloadVariant,
  FinalDownloadAsset,
  PhotoApprovalStatus,
} from '@shared/types';

function sanitizeStrokes(raw: unknown): AnnotationPoint[][] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const cleaned: AnnotationPoint[][] = [];
  for (const stroke of raw.slice(0, 40)) {
    if (!Array.isArray(stroke) || stroke.length === 0) continue;
    const pts: AnnotationPoint[] = [];
    for (const pt of stroke.slice(0, 400)) {
      if (
        pt &&
        typeof pt === 'object' &&
        Number.isFinite((pt as AnnotationPoint).x) &&
        Number.isFinite((pt as AnnotationPoint).y)
      ) {
        const x = Number(
          Math.max(0, Math.min(100, (pt as AnnotationPoint).x)).toFixed(2),
        );
        const y = Number(
          Math.max(0, Math.min(100, (pt as AnnotationPoint).y)).toFixed(2),
        );
        pts.push({ x, y });
      }
    }
    if (pts.length > 0) cleaned.push(pts);
  }
  return cleaned.length > 0 ? cleaned : null;
}

export const clientPortalRoutes = new Hono<AppEnv>();

function getOrigin(urlStr: string): string {
  return new URL(urlStr).origin;
}

function isExpired(isoDate: string | null): boolean {
  if (!isoDate) return false;
  const ts = Date.parse(isoDate);
  return Number.isFinite(ts) && ts < Date.now();
}

clientPortalRoutes.get('/:slug/info', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');

  const rows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.slug, slug))
    .limit(1);
  const gallery = rows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  const session = await readClientSession(c, slug);
  const expired = isExpired(gallery.expiresAt);

  return c.json({
    slug: gallery.slug,
    title: gallery.title,
    clientName: gallery.clientName,
    status: gallery.status,
    expired,
    authenticated: Boolean(session && session.galleryId === gallery.id && !expired),
    selectionDeadline: gallery.selectionDeadline,
    expiresAt: gallery.expiresAt,
  });
});

clientPortalRoutes.post('/:slug/unlock', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');
  const body = await c.req.json<{ password?: string }>();
  const password = body.password?.trim() ?? '';

  if (!password) {
    return c.json({ error: 'Gallery password is required.' }, 400);
  }

  const rows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.slug, slug))
    .limit(1);
  const gallery = rows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (isExpired(gallery.expiresAt)) {
    c.get('logger').warn('client.unlock_expired', { galleryId: gallery.id, slug });
    return c.json({ error: 'This gallery link has expired.' }, 403);
  }

  const ok = await verifyPassword(password, gallery.passwordHash);
  if (!ok) {
    c.get('logger').warn('client.unlock_invalid_password', { galleryId: gallery.id, slug });
    return c.json({ error: 'Incorrect gallery password.' }, 401);
  }

  await issueClientCookie(c, {
    galleryId: gallery.id,
    slug: gallery.slug,
    pinVerified: !gallery.downloadPin,
  });

  c.get('logger').info('client.unlock_success', { galleryId: gallery.id, slug });
  return c.json({ ok: true });
});

clientPortalRoutes.post('/:slug/logout', (c) => {
  clearClientCookie(c);
  return c.json({ ok: true });
});

clientPortalRoutes.get('/:slug', async (c) => {
  const db = c.get('db');
  const origin = getOrigin(c.req.url);
  const slug = c.req.param('slug');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const rows = await db
    .select()
    .from(schema.galleries)
    .where(and(eq(schema.galleries.id, session.galleryId), eq(schema.galleries.slug, slug)))
    .limit(1);
  const gallery = rows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (isExpired(gallery.expiresAt)) {
    return c.json({ error: 'This gallery link has expired.' }, 403);
  }

  const limitParam = Number(c.req.query('limit'));
  const offsetParam = Number(c.req.query('offset'));
  const photoPage =
    gallery.status === 'DRAFT'
      ? { photos: [], totalPhotos: 0, selectedCount: 0, hasMore: false }
      : await hydrateGalleryPhotosPage(db, c.env, origin, gallery.id, {
          includeAdminKeys: false,
          limit: Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 50,
          offset: Number.isFinite(offsetParam) && offsetParam >= 0 ? offsetParam : 0,
        });
  const { photos, totalPhotos, selectedCount, hasMore } = photoPage;

  let coverThumbR2Key: string | null = null;
  if (gallery.coverPhotoId) {
    const coverRow = await db
      .select({ thumbR2Key: schema.photos.thumbR2Key })
      .from(schema.photos)
      .where(eq(schema.photos.id, gallery.coverPhotoId))
      .limit(1);
    coverThumbR2Key = coverRow[0]?.thumbR2Key ?? null;
  }

  const galleryDto = await toGalleryDTO(gallery, c.env, origin, {
    includeDownloadPin: false,
    coverThumbR2Key,
    photoCount: totalPhotos,
    selectedCount,
  });

  const pinRequired = Boolean(gallery.downloadPin && gallery.downloadPin.trim().length > 0);
  const pinVerified = !pinRequired || session.pinVerified;

  return c.json({
    gallery: galleryDto,
    photos,
    totalPhotos,
    hasMore,
    pinRequired,
    pinVerified,
  });
});

clientPortalRoutes.patch('/:slug/photos/:photoId/selection', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');
  const photoId = c.req.param('photoId');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const galleryRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, session.galleryId))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (isExpired(gallery.expiresAt)) {
    return c.json({ error: 'This gallery has expired.' }, 403);
  }

  if (gallery.status !== 'PROOFING') {
    return c.json({ error: 'Selections are locked for this gallery.' }, 403);
  }

  if (isExpired(gallery.selectionDeadline)) {
    return c.json({ error: 'The selection deadline has passed.' }, 403);
  }

  const body = await c.req.json<{
    isSelected?: boolean;
    selectionNote?: string | null;
  }>();

  const photoRows = await db
    .select()
    .from(schema.photos)
    .where(and(eq(schema.photos.id, photoId), eq(schema.photos.galleryId, gallery.id)))
    .limit(1);
  const photo = photoRows[0];
  if (!photo) {
    return c.json({ error: 'Photo not found.' }, 404);
  }

  const nextSelected =
    body.isSelected !== undefined ? Boolean(body.isSelected) : photo.isSelected;

  if (nextSelected && !photo.isSelected) {
    const countRows = await db
      .select({ count: sql<number>`count(*)` })
      .from(schema.photos)
      .where(
        and(
          eq(schema.photos.galleryId, gallery.id),
          eq(schema.photos.isSelected, true),
          ne(schema.photos.id, photoId),
        ),
      );
    const otherSelectedCount = Number(countRows[0]?.count ?? 0);
    if (otherSelectedCount >= gallery.maxSelections) {
      return c.json(
        {
          error: `Selection limit reached (${gallery.maxSelections} maximum). Deselect another photo first.`,
        },
        400,
      );
    }
  }

  const nextNote =
    body.selectionNote !== undefined
      ? body.selectionNote?.trim() || null
      : photo.selectionNote;

  await db
    .update(schema.photos)
    .set({
      isSelected: nextSelected,
      selectionNote: nextNote,
    })
    .where(eq(schema.photos.id, photoId));

  return c.json({
    ok: true,
    photoId,
    isSelected: nextSelected,
    selectionNote: nextNote,
  });
});

clientPortalRoutes.post('/:slug/submit-selection', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const galleryRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, session.galleryId))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (gallery.status !== 'PROOFING') {
    return c.json({ error: 'Selections have already been submitted.' }, 400);
  }

  if (isExpired(gallery.selectionDeadline)) {
    return c.json({ error: 'The selection deadline has passed.' }, 403);
  }

  const selectedRows = await db
    .select({
      id: schema.photos.id,
      originalFilename: schema.photos.originalFilename,
      selectionNote: schema.photos.selectionNote,
    })
    .from(schema.photos)
    .where(and(eq(schema.photos.galleryId, gallery.id), eq(schema.photos.isSelected, true)));

  if (selectedRows.length === 0) {
    return c.json({ error: 'Please select at least one photo before submitting.' }, 400);
  }

  if (selectedRows.length > gallery.maxSelections) {
    return c.json(
      {
        error: `You have selected ${selectedRows.length} photos, exceeding the ${gallery.maxSelections} limit.`,
      },
      400,
    );
  }

  const openMarkups = await db
    .select({ photoId: schema.annotations.photoId })
    .from(schema.annotations)
    .innerJoin(schema.photos, eq(schema.annotations.photoId, schema.photos.id))
    .where(
      and(
        eq(schema.photos.galleryId, gallery.id),
        eq(schema.photos.isSelected, true),
        eq(schema.annotations.resolved, false),
      ),
    );
  const photosWithMarkup = new Set(openMarkups.map((m) => m.photoId));
  const flaggedRows = selectedRows.filter(
    (p) => photosWithMarkup.has(p.id) || Boolean(p.selectionNote?.trim()),
  );

  await db
    .update(schema.galleries)
    .set({ status: 'SELECTION_SUBMITTED' })
    .where(eq(schema.galleries.id, gallery.id));

  const previewNames = flaggedRows
    .slice(0, 3)
    .map((p) => p.originalFilename)
    .join(', ');
  const notifMessage =
    flaggedRows.length > 0
      ? `${selectedRows.length} selected (${flaggedRows.length} marked with notes/pen requests: ${previewNames}${flaggedRows.length > 3 ? '…' : ''})`
      : `${selectedRows.length} photo(s) selected and locked for editing.`;

  await db.insert(schema.notifications).values({
    id: crypto.randomUUID(),
    galleryId: gallery.id,
    type: 'SELECTION_SUBMITTED',
    title: `Selection Submitted — ${gallery.clientName}`,
    message: notifMessage,
    flaggedPhotoCount: flaggedRows.length,
    isRead: false,
  });

  const logger = c.get('logger');
  logger.info('client.selection_submitted', {
    galleryId: gallery.id,
    slug,
    selectedCount: selectedRows.length,
    flaggedCount: flaggedRows.length,
  });

  runInBackground(
    c,
    dispatchNotificationWebhook(
      c.env,
      {
        event: 'SELECTION_SUBMITTED',
        galleryId: gallery.id,
        slug: gallery.slug,
        title: gallery.title,
        clientName: gallery.clientName,
        details: { selectedCount: selectedRows.length },
        timestamp: new Date().toISOString(),
      },
      logger,
    ),
    logger,
    'selection_submitted_webhook',
  );

  return c.json({ ok: true, status: 'SELECTION_SUBMITTED', selectedCount: selectedRows.length });
});

clientPortalRoutes.post('/:slug/photos/:photoId/approval', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');
  const photoId = c.req.param('photoId');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const galleryRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, session.galleryId))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (gallery.status !== 'IN_REVIEW') {
    return c.json({ error: 'Gallery is not currently in review.' }, 403);
  }

  const body = await c.req.json<{ approvalStatus?: PhotoApprovalStatus }>();
  if (
    body.approvalStatus !== 'APPROVED' &&
    body.approvalStatus !== 'CHANGES_REQUESTED' &&
    body.approvalStatus !== 'PENDING'
  ) {
    return c.json({ error: 'Invalid approval status.' }, 400);
  }

  if (
    body.approvalStatus === 'CHANGES_REQUESTED' &&
    gallery.currentRevisionRound >= gallery.maxRevisionRounds
  ) {
    return c.json(
      { error: 'Maximum included revision rounds have been used.' },
      403,
    );
  }

  await db
    .update(schema.photos)
    .set({ approvalStatus: body.approvalStatus })
    .where(and(eq(schema.photos.id, photoId), eq(schema.photos.galleryId, gallery.id)));

  return c.json({ ok: true, approvalStatus: body.approvalStatus });
});

clientPortalRoutes.post('/:slug/photos/:photoId/annotations', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');
  const photoId = c.req.param('photoId');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const galleryRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, session.galleryId))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (isExpired(gallery.expiresAt)) {
    return c.json({ error: 'This gallery has expired.' }, 403);
  }

  if (gallery.status !== 'PROOFING') {
    return c.json({ error: 'Selection comments can only be added while proofing.' }, 403);
  }

  if (isExpired(gallery.selectionDeadline)) {
    return c.json({ error: 'The selection deadline has passed.' }, 403);
  }

  const photoRows = await db
    .select()
    .from(schema.photos)
    .where(and(eq(schema.photos.id, photoId), eq(schema.photos.galleryId, gallery.id)))
    .limit(1);
  const photo = photoRows[0];
  if (!photo) {
    return c.json({ error: 'Photo not found.' }, 404);
  }

  if (!photo.isSelected) {
    return c.json(
      { error: 'Please select this photo first before adding area comments.' },
      400,
    );
  }

  const body = await c.req.json<{
    xPercent?: number;
    yPercent?: number;
    comment?: string;
    strokes?: AnnotationPoint[][];
  }>();

  const xPercent = Number(body.xPercent);
  const yPercent = Number(body.yPercent);
  const comment = body.comment?.trim() ?? '';
  const strokes = sanitizeStrokes(body.strokes);

  if (
    !Number.isFinite(xPercent) ||
    !Number.isFinite(yPercent) ||
    xPercent < 0 ||
    xPercent > 100 ||
    yPercent < 0 ||
    yPercent > 100 ||
    !comment
  ) {
    return c.json({ error: 'Valid coordinates (0-100%) and comment are required.' }, 400);
  }

  const id = crypto.randomUUID();
  await db.insert(schema.annotations).values({
    id,
    photoId: photo.id,
    photoVersionId: null,
    revisionRound: 0,
    xPercent,
    yPercent,
    strokesJson: strokes ? JSON.stringify(strokes) : null,
    comment,
    resolved: false,
  });

  return c.json(
    {
      annotation: {
        id,
        photoId: photo.id,
        photoVersionId: null,
        revisionRound: 0,
        xPercent,
        yPercent,
        strokes,
        comment,
        resolved: false,
        createdAt: new Date().toISOString(),
      },
    },
    201,
  );
});

clientPortalRoutes.post('/:slug/versions/:versionId/annotations', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');
  const versionId = c.req.param('versionId');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const galleryRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, session.galleryId))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (gallery.status !== 'IN_REVIEW') {
    return c.json({ error: 'Annotations can only be added during review.' }, 403);
  }

  if (gallery.currentRevisionRound >= gallery.maxRevisionRounds) {
    return c.json(
      { error: 'Maximum revision rounds reached. Only final approval is available.' },
      403,
    );
  }

  const versionRows = await db
    .select({
      id: schema.photoVersions.id,
      photoId: schema.photoVersions.photoId,
    })
    .from(schema.photoVersions)
    .innerJoin(schema.photos, eq(schema.photoVersions.photoId, schema.photos.id))
    .where(
      and(
        eq(schema.photoVersions.id, versionId),
        eq(schema.photos.galleryId, gallery.id),
      ),
    )
    .limit(1);
  const version = versionRows[0];
  if (!version) {
    return c.json({ error: 'Photo version not found.' }, 404);
  }

  const body = await c.req.json<{
    xPercent?: number;
    yPercent?: number;
    comment?: string;
    strokes?: AnnotationPoint[][];
  }>();

  const xPercent = Number(body.xPercent);
  const yPercent = Number(body.yPercent);
  const comment = body.comment?.trim() ?? '';
  const strokes = sanitizeStrokes(body.strokes);

  if (
    !Number.isFinite(xPercent) ||
    !Number.isFinite(yPercent) ||
    xPercent < 0 ||
    xPercent > 100 ||
    yPercent < 0 ||
    yPercent > 100 ||
    !comment
  ) {
    return c.json({ error: 'Valid pin coordinates (0-100%) and comment are required.' }, 400);
  }

  const id = crypto.randomUUID();
  const revisionRound = gallery.currentRevisionRound + 1;

  await db.insert(schema.annotations).values({
    id,
    photoId: version.photoId,
    photoVersionId: version.id,
    revisionRound,
    xPercent,
    yPercent,
    strokesJson: strokes ? JSON.stringify(strokes) : null,
    comment,
    resolved: false,
  });

  await db
    .update(schema.photos)
    .set({ approvalStatus: 'CHANGES_REQUESTED' })
    .where(eq(schema.photos.id, version.photoId));

  return c.json(
    {
      annotation: {
        id,
        photoId: version.photoId,
        photoVersionId: version.id,
        revisionRound,
        xPercent,
        yPercent,
        strokes,
        comment,
        resolved: false,
        createdAt: new Date().toISOString(),
      },
    },
    201,
  );
});

clientPortalRoutes.delete('/:slug/annotations/:annotationId', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');
  const annotationId = c.req.param('annotationId');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const galleryRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, session.galleryId))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery || (gallery.status !== 'IN_REVIEW' && gallery.status !== 'PROOFING')) {
    return c.json({ error: 'Cannot remove annotation outside proofing or active review.' }, 403);
  }

  const rows = await db
    .select({
      id: schema.annotations.id,
      photoVersionId: schema.annotations.photoVersionId,
    })
    .from(schema.annotations)
    .innerJoin(schema.photos, eq(schema.annotations.photoId, schema.photos.id))
    .where(
      and(
        eq(schema.annotations.id, annotationId),
        eq(schema.photos.galleryId, gallery.id),
        eq(schema.annotations.resolved, false),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) {
    return c.json({ error: 'Annotation not found or already resolved.' }, 404);
  }

  if (gallery.status === 'PROOFING' && row.photoVersionId !== null) {
    return c.json({ error: 'Cannot delete version annotations during proofing.' }, 403);
  }

  await db.delete(schema.annotations).where(eq(schema.annotations.id, annotationId));
  return c.json({ ok: true });
});

clientPortalRoutes.post('/:slug/submit-revisions', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const galleryRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, session.galleryId))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (gallery.status !== 'IN_REVIEW') {
    return c.json({ error: 'Gallery is not currently in review.' }, 400);
  }

  if (gallery.currentRevisionRound >= gallery.maxRevisionRounds) {
    return c.json(
      { error: 'Revision cap reached. Only final approval is allowed.' },
      403,
    );
  }

  const nextRound = gallery.currentRevisionRound + 1;

  const flaggedRows = await db
    .select({
      id: schema.photos.id,
      originalFilename: schema.photos.originalFilename,
      approvalStatus: schema.photos.approvalStatus,
    })
    .from(schema.photos)
    .where(eq(schema.photos.galleryId, gallery.id));

  const openAnnRows = await db
    .select({ photoId: schema.annotations.photoId })
    .from(schema.annotations)
    .innerJoin(schema.photos, eq(schema.annotations.photoId, schema.photos.id))
    .where(
      and(
        eq(schema.photos.galleryId, gallery.id),
        eq(schema.annotations.resolved, false),
      ),
    );
  const openPhotoIds = new Set(openAnnRows.map((a) => a.photoId));
  const flaggedPhotos = flaggedRows.filter(
    (p) => p.approvalStatus === 'CHANGES_REQUESTED' || openPhotoIds.has(p.id),
  );

  await db
    .update(schema.galleries)
    .set({
      currentRevisionRound: nextRound,
      status: 'CHANGES_REQUESTED',
    })
    .where(eq(schema.galleries.id, gallery.id));

  const flaggedNames = flaggedPhotos
    .slice(0, 3)
    .map((p) => p.originalFilename)
    .join(', ');
  const revMessage =
    flaggedPhotos.length > 0
      ? `Round ${nextRound} of ${gallery.maxRevisionRounds}: ${flaggedPhotos.length} photo(s) flagged (!) with ${openAnnRows.length} open request(s) (${flaggedNames}${flaggedPhotos.length > 3 ? '…' : ''})`
      : `Round ${nextRound} of ${gallery.maxRevisionRounds} revision requests submitted.`;

  await db.insert(schema.notifications).values({
    id: crypto.randomUUID(),
    galleryId: gallery.id,
    type: 'REVISION_REQUESTED',
    title: `Revision Requests — ${gallery.clientName}`,
    message: revMessage,
    flaggedPhotoCount: flaggedPhotos.length,
    isRead: false,
  });

  const logger = c.get('logger');
  logger.info('client.revisions_submitted', {
    galleryId: gallery.id,
    slug,
    revisionRound: nextRound,
    flaggedCount: flaggedPhotos.length,
  });

  runInBackground(
    c,
    dispatchNotificationWebhook(
      c.env,
      {
        event: 'REVISION_REQUESTED',
        galleryId: gallery.id,
        slug: gallery.slug,
        title: gallery.title,
        clientName: gallery.clientName,
        details: { revisionRound: nextRound, maxRevisionRounds: gallery.maxRevisionRounds },
        timestamp: new Date().toISOString(),
      },
      logger,
    ),
    logger,
    'revision_requested_webhook',
  );

  return c.json({
    ok: true,
    status: 'CHANGES_REQUESTED',
    currentRevisionRound: nextRound,
  });
});

clientPortalRoutes.post('/:slug/approve-gallery', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const galleryRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, session.galleryId))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (gallery.status !== 'IN_REVIEW') {
    return c.json({ error: 'Gallery is not currently in review.' }, 400);
  }

  await db
    .update(schema.photos)
    .set({ approvalStatus: 'APPROVED' })
    .where(and(eq(schema.photos.galleryId, gallery.id), eq(schema.photos.isSelected, true)));

  await db
    .update(schema.galleries)
    .set({ status: 'APPROVED' })
    .where(eq(schema.galleries.id, gallery.id));

  await db.insert(schema.notifications).values({
    id: crypto.randomUUID(),
    galleryId: gallery.id,
    type: 'GALLERY_APPROVED',
    title: `Gallery Approved — ${gallery.clientName}`,
    message: `${gallery.title} was approved by ${gallery.clientName} and is ready for final delivery.`,
    flaggedPhotoCount: 0,
    isRead: false,
  });

  const logger = c.get('logger');
  logger.info('client.gallery_approved', { galleryId: gallery.id, slug });

  runInBackground(
    c,
    dispatchNotificationWebhook(
      c.env,
      {
        event: 'GALLERY_APPROVED',
        galleryId: gallery.id,
        slug: gallery.slug,
        title: gallery.title,
        clientName: gallery.clientName,
        timestamp: new Date().toISOString(),
      },
      logger,
    ),
    logger,
    'gallery_approved_webhook',
  );

  return c.json({ ok: true, status: 'APPROVED' });
});

clientPortalRoutes.post('/:slug/verify-pin', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const galleryRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, session.galleryId))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (gallery.status !== 'DELIVERED') {
    return c.json({ error: 'Gallery downloads are not yet released.' }, 403);
  }

  const body = await c.req.json<{ pin?: string }>();
  const pin = body.pin?.trim() ?? '';

  if (gallery.downloadPin && gallery.downloadPin !== pin) {
    c.get('logger').warn('client.pin_verify_failed', { galleryId: gallery.id, slug });
    return c.json({ error: 'Invalid 4-digit download PIN.' }, 401);
  }

  await issueClientCookie(c, {
    galleryId: gallery.id,
    slug: gallery.slug,
    pinVerified: true,
  });

  c.get('logger').info('client.pin_verified', { galleryId: gallery.id, slug });
  return c.json({ ok: true, pinVerified: true });
});

clientPortalRoutes.get('/:slug/downloads', async (c) => {
  const db = c.get('db');
  const origin = getOrigin(c.req.url);
  const slug = c.req.param('slug');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const galleryRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, session.galleryId))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery) {
    return c.json({ error: 'Gallery not found.' }, 404);
  }

  if (gallery.status !== 'DELIVERED') {
    return c.json({ error: 'Final downloads have not been released yet.' }, 403);
  }

  if (gallery.downloadPin && !session.pinVerified) {
    return c.json({ error: '4-digit download PIN verification required.' }, 403);
  }

  const selectedPhotos = await db
    .select()
    .from(schema.photos)
    .where(and(eq(schema.photos.galleryId, gallery.id), eq(schema.photos.isSelected, true)))
    .orderBy(asc(schema.photos.sortOrder));

  const assets: FinalDownloadAsset[] = [];

  for (const photo of selectedPhotos) {
    const versions = await db
      .select()
      .from(schema.photoVersions)
      .where(eq(schema.photoVersions.photoId, photo.id))
      .orderBy(asc(schema.photoVersions.versionNumber));

    const latest = versions[versions.length - 1];
    if (!latest) continue;

    const baseName = photo.originalFilename.replace(/\.[^/.]+$/, '');
    const hiresExt = latest.finalHiresR2Key?.split('.').pop()?.toLowerCase() || 'jpg';
    const webExt = latest.finalWebR2Key?.split('.').pop()?.toLowerCase() || 'webp';

    const hiresUrl = latest.finalHiresR2Key
      ? await presignR2Get(c.env, origin, latest.finalHiresR2Key, {
          ttlSeconds: 1800,
          downloadFilename: `${baseName}-hires.${hiresExt}`,
        })
      : null;

    const webUrl = latest.finalWebR2Key
      ? await presignR2Get(c.env, origin, latest.finalWebR2Key, {
          ttlSeconds: 1800,
          downloadFilename: `${baseName}-web.${webExt}`,
        })
      : null;

    if (hiresUrl || webUrl) {
      assets.push({
        photoId: photo.id,
        filename: photo.originalFilename,
        versionNumber: latest.versionNumber,
        hiresUrl,
        webUrl,
      });
    }
  }

  return c.json({ assets });
});

clientPortalRoutes.post('/:slug/downloads/log', async (c) => {
  const db = c.get('db');
  const slug = c.req.param('slug');

  const session = await readClientSession(c, slug);
  if (!session) {
    return c.json({ error: 'Gallery access required.' }, 401);
  }

  const galleryRows = await db
    .select()
    .from(schema.galleries)
    .where(eq(schema.galleries.id, session.galleryId))
    .limit(1);
  const gallery = galleryRows[0];
  if (!gallery || gallery.status !== 'DELIVERED') {
    return c.json({ error: 'Gallery downloads are not active.' }, 403);
  }

  if (gallery.downloadPin && !session.pinVerified) {
    return c.json({ error: 'PIN verification required.' }, 403);
  }

  const body = await c.req.json<{
    photoId?: string | null;
    filename?: string;
    variant?: DownloadVariant;
  }>();

  const validVariants: DownloadVariant[] = ['hires', 'web', 'zip-hires', 'zip-web'];
  if (!body.filename || !body.variant || !validVariants.includes(body.variant)) {
    return c.json({ error: 'Valid filename and download variant required.' }, 400);
  }

  const ua = c.req.header('User-Agent')?.slice(0, 180) ?? null;
  await db.insert(schema.downloadLogs).values({
    id: crypto.randomUUID(),
    galleryId: gallery.id,
    photoId: body.photoId ?? null,
    filename: body.filename.slice(0, 160),
    variant: body.variant,
    userAgent: ua,
  });

  return c.json({ ok: true }, 201);
});
