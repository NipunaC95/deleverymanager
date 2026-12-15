import {
  putItem,
  getItem,
  updateItem,
  deleteItem,
  batchDelete,
  batchPut,
  queryBy,
  queryGSI1,
  queryGSI2,
  REMOVE,
  chunk,
} from './client';
import type {
  GalleryItem,
  PhotoItem,
  PhotoVersionItem,
  AnnotationItem,
  NotificationItem,
  DownloadLogItem,
  AttemptItem,
  SettingsItem,
  GalleryStatus,
} from './types';
import { deleteStorageObjects } from '../storage';

export { REMOVE };

const pad6 = (n: number) => String(Math.max(0, n)).padStart(6, '0');
const pad3 = (n: number) => String(Math.max(0, n)).padStart(3, '0');
const nowIso = () => new Date().toISOString();
const inverted = (iso: string) => String(9999999999999 - Date.parse(iso)).padStart(13, '0');

export const galleryPK = (id: string) => `GALLERY#${id}`;

export const photoSK = (sortOrder: number, photoId: string) =>
  `PHOTO#${pad6(sortOrder)}#${photoId}`;

// ---------- Galleries ----------
export async function getGallery(id: string, consistent = true): Promise<GalleryItem | null> {
  return getItem<GalleryItem>(galleryPK(id), 'META', consistent);
}

export async function getGalleryBySlug(slug: string): Promise<GalleryItem | null> {
  const rows = await queryGSI1<GalleryItem>(`SLUG#${slug}`, { limit: 1 });
  const g = rows[0];

  return g ? getItem<GalleryItem>(galleryPK(g.id), 'META') : null;
}

export async function listGalleries(): Promise<GalleryItem[]> {
  const rows = await queryGSI2<GalleryItem>('GALLERIES', { scanForward: false });

  return rows.filter((r) => r.entity === 'GALLERY');
}

export async function listGalleriesByStatus(status: string): Promise<GalleryItem[]> {
  // GSI2PK is constant 'GALLERIES' (SK is createdAt); filter by status in memory (studio scale).
  const rows = await listGalleries();

  return rows.filter((r) => r.status === status);
}

export type CreateGalleryInput = Omit<
  GalleryItem,
  'PK' | 'SK' | 'GSI1PK' | 'GSI1SK' | 'GSI2PK' | 'GSI2SK' | 'entity'
>;

export function galleryKeys(id: string, slug: string, status: string, createdAt: string) {
  return {
    PK: galleryPK(id),
    SK: 'META',
    GSI1PK: `SLUG#${slug}`,
    GSI1SK: `GALLERY#${id}`,
    GSI2PK: 'GALLERIES',
    GSI2SK: `CREATED#${createdAt}#${id}`,
  };
}

export async function createGallery(input: CreateGalleryInput): Promise<GalleryItem> {
  const item: GalleryItem = {
    ...input,
    ...galleryKeys(input.id, input.slug, input.status, input.createdAt),
    entity: 'GALLERY',
    storageBytes: input.storageBytes ?? 0,
  };

  // Slug uniqueness: conditional reservation put first, then the gallery put;
  // compensate (delete the reservation) if the gallery put fails.
  await putItem(
    { PK: `SLUG#${input.slug}`, SK: 'META', entity: 'SLUG', galleryId: input.id },
    'attribute_not_exists(PK) AND attribute_not_exists(SK)',
  );

  try {
    await putItem(item, 'attribute_not_exists(PK) AND attribute_not_exists(SK)');
  } catch (err) {
    await deleteItem(`SLUG#${input.slug}`, 'META').catch(() => undefined);
    throw err;
  }

  return item;
}

export async function updateGallery(
  id: string,
  updates: Partial<Record<string, unknown>>,
): Promise<GalleryItem | null> {
  const g = await getGallery(id);

  if (!g) return null;

  const patch: Record<string, unknown> = { ...updates };

  if (updates.status && updates.status !== g.status) {
    patch.GSI2PK = 'GALLERIES';
    patch.GSI2SK = `CREATED#${g.createdAt}#${id}`;
    patch.status = updates.status;
  }

  await updateItem(galleryPK(id), 'META', patch);

  return getGallery(id);
}

export async function addStorageBytes(galleryId: string, bytes: number): Promise<void> {
  const g = await getGallery(galleryId, false);

  if (!g) return;

  await updateItem(galleryPK(galleryId), 'META', { storageBytes: (g.storageBytes ?? 0) + bytes });
}

// ---------- Photos ----------
export async function listPhotos(galleryId: string): Promise<PhotoItem[]> {
  const rows = await queryBy<PhotoItem>(galleryPK(galleryId), { skBeginsWith: 'PHOTO#' });

  return rows
    .filter((r) => r.entity === 'PHOTO')
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}

export async function getPhotoInGallery(
  galleryId: string,
  photoId: string,
): Promise<PhotoItem | null> {
  const all = await listPhotos(galleryId);

  return all.find((p) => p.id === photoId) ?? null;
}

export async function getPhotoById(photoId: string): Promise<PhotoItem | null> {
  const rows = await queryGSI1<PhotoItem>(`PHOTOID#${photoId}`, { limit: 1 });

  return rows[0] ?? null;
}

export async function createPhoto(
  input: Omit<PhotoItem, 'PK' | 'SK' | 'GSI1PK' | 'GSI1SK' | 'entity'>,
): Promise<PhotoItem> {
  const item: PhotoItem = {
    ...input,
    entity: 'PHOTO',
    PK: galleryPK(input.galleryId),
    SK: photoSK(input.sortOrder, input.id),
    GSI1PK: `PHOTOID#${input.id}`,
    GSI1SK: `PHOTO#${input.id}`,
  };

  await putItem(item);

  return item;
}

export async function updatePhoto(
  galleryId: string,
  photoId: string,
  updates: Partial<Record<string, unknown>>,
): Promise<PhotoItem | null> {
  const photo = await getPhotoInGallery(galleryId, photoId);

  if (!photo) return null;

  const patch: Record<string, unknown> = { ...updates };
  let SK = photo.SK;

  if (updates.sortOrder !== undefined && updates.sortOrder !== photo.sortOrder) {
    // SK contains sortOrder: move item
    SK = photoSK(Number(updates.sortOrder), photoId);

    const moved: PhotoItem = {
      ...photo,
      ...patch,
      SK,
      sortOrder: Number(updates.sortOrder),
    } as PhotoItem;

    await deleteItem(photo.PK, photo.SK);
    await putItem(moved);

    return moved;
  }

  await updateItem(photo.PK, photo.SK, patch);

  return { ...photo, ...patch } as PhotoItem;
}

export async function deletePhoto(galleryId: string, photoId: string): Promise<void> {
  const photo = await getPhotoInGallery(galleryId, photoId);

  if (!photo) return;

  await deleteItem(photo.PK, photo.SK);
}

// ---------- Versions ----------
export async function listVersions(photoId: string): Promise<PhotoVersionItem[]> {
  const rows = await queryBy<PhotoVersionItem>(`PHOTO#${photoId}`, { skBeginsWith: 'VERSION#' });

  return rows
    .filter((r) => r.entity === 'VERSION')
    .sort((a, b) => a.versionNumber - b.versionNumber);
}

export async function getVersionById(versionId: string): Promise<PhotoVersionItem | null> {
  const rows = await queryGSI1<PhotoVersionItem>(`VERSIONID#${versionId}`, { limit: 1 });

  return rows[0] ?? null;
}

export async function createVersion(
  input: Omit<PhotoVersionItem, 'PK' | 'SK' | 'GSI1PK' | 'GSI1SK' | 'entity'>,
): Promise<PhotoVersionItem> {
  const item: PhotoVersionItem = {
    ...input,
    entity: 'VERSION',
    PK: `PHOTO#${input.photoId}`,
    SK: `VERSION#${pad3(input.versionNumber)}`,
    GSI1PK: `VERSIONID#${input.id}`,
    GSI1SK: `VERSION#${input.id}`,
  };

  await putItem(item, 'attribute_not_exists(PK) AND attribute_not_exists(SK)');

  return item;
}

export async function nextVersionNumber(photoId: string): Promise<number> {
  const vs = await listVersions(photoId);

  return vs.reduce((m, v) => Math.max(m, v.versionNumber), 0) + 1;
}

// ---------- Annotations ----------
export async function listAnnotations(photoId: string): Promise<AnnotationItem[]> {
  const rows = await queryBy<AnnotationItem>(`PHOTO#${photoId}`, { skBeginsWith: 'ANNOTATION#' });

  return rows
    .filter((r) => r.entity === 'ANNOTATION')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getAnnotationById(annotationId: string): Promise<AnnotationItem | null> {
  const rows = await queryGSI1<AnnotationItem>(`ANNOTATIONID#${annotationId}`, { limit: 1 });

  return rows[0] ?? null;
}

export async function createAnnotation(
  input: Omit<AnnotationItem, 'PK' | 'SK' | 'GSI1PK' | 'GSI1SK' | 'entity'>,
): Promise<AnnotationItem> {
  const item: AnnotationItem = {
    ...input,
    entity: 'ANNOTATION',
    PK: `PHOTO#${input.photoId}`,
    SK: `ANNOTATION#${pad3(input.revisionRound)}#${input.createdAt}#${input.id}`,
    GSI1PK: `ANNOTATIONID#${input.id}`,
    GSI1SK: `ANNOTATION#${input.id}`,
  };

  await putItem(item);

  return item;
}

export async function updateAnnotation(
  ann: AnnotationItem,
  updates: Partial<Record<string, unknown>>,
): Promise<void> {
  await updateItem(ann.PK, ann.SK, updates);
}

export async function deleteAnnotationItem(ann: AnnotationItem): Promise<void> {
  await deleteItem(ann.PK, ann.SK);
}

// ---------- Notifications ----------
export async function createNotification(
  input: Omit<NotificationItem, 'PK' | 'SK' | 'GSI1PK' | 'GSI1SK' | 'entity'>,
): Promise<NotificationItem> {
  const item: NotificationItem = {
    ...input,
    entity: 'NOTIFICATION',
    PK: `NOTIFICATION#${input.id}`,
    SK: 'META',
    GSI1PK: 'ADMIN#INBOX',
    GSI1SK: `CREATED#${inverted(input.createdAt)}#${input.id}`,
  };

  await putItem(item);

  const s = await getSettings(false).catch(() => null);

  if (s) await updateItem('SETTINGS', 'DEFAULT', { unreadCount: (s.unreadCount ?? 0) + 1 });

  return item;
}

export async function listNotifications(limit = 50): Promise<NotificationItem[]> {
  const rows = await queryGSI1<NotificationItem>('ADMIN#INBOX', { limit, scanForward: true });

  return rows.filter((r) => r.entity === 'NOTIFICATION');
}

export async function listNotificationsByGallery(galleryId: string): Promise<NotificationItem[]> {
  const rows = await listNotifications(200);

  return rows.filter((r) => r.galleryId === galleryId);
}

export async function getNotification(id: string): Promise<NotificationItem | null> {
  return getItem<NotificationItem>(`NOTIFICATION#${id}`, 'META');
}

export async function markNotificationRead(id: string): Promise<void> {
  const n = await getNotification(id);

  if (!n || n.isRead) return;

  await updateItem(n.PK, n.SK, { isRead: true });

  const s = await getSettings(false).catch(() => null);

  if (s)
    await updateItem('SETTINGS', 'DEFAULT', { unreadCount: Math.max(0, (s.unreadCount ?? 0) - 1) });
}

export async function markAllNotificationsRead(): Promise<void> {
  const rows = await listNotifications(200);
  for (const n of rows.filter((r) => !r.isRead)) await updateItem(n.PK, n.SK, { isRead: true });
  await updateItem('SETTINGS', 'DEFAULT', { unreadCount: 0 });
}

// ---------- Download logs ----------
export async function createDownloadLog(
  input: Omit<DownloadLogItem, 'PK' | 'SK' | 'entity'>,
): Promise<void> {
  // TTL after 90 days keeps the table inside DynamoDB's free storage tier.
  const ttlEpoch = Math.floor(Date.parse(input.createdAt) / 1000) + 90 * 86400;

  await putItem({
    ...input,
    ttlEpoch: Number.isFinite(ttlEpoch) ? ttlEpoch : undefined,
    entity: 'DOWNLOAD_LOG',
    PK: galleryPK(input.galleryId),
    SK: `DOWNLOAD#${input.createdAt}#${input.id}`,
  } as DownloadLogItem);
}

// ---------- Attempt lockouts (free-tier brute-force protection, replaces paid WAF rules) ----------
const attemptKey = (kind: string, subject: string) => ({
  PK: `ATTEMPT#${kind}#${subject}`,
  SK: 'META',
});

export async function isAttemptLocked(
  kind: string,
  subject: string,
  maxAttempts: number,
  windowSeconds: number,
): Promise<boolean> {
  const key = attemptKey(kind, subject);
  const item = await getItem<AttemptItem>(key.PK, key.SK, true);

  if (!item) return false;

  const now = Math.floor(Date.now() / 1000);

  if (now - item.windowStartEpoch >= windowSeconds) return false;

  return item.count >= maxAttempts;
}

export async function registerFailedAttempt(
  kind: string,
  subject: string,
  windowSeconds: number,
): Promise<void> {
  const key = attemptKey(kind, subject);
  const now = Math.floor(Date.now() / 1000);
  const existing = await getItem<AttemptItem>(key.PK, key.SK, true);

  if (!existing || now - existing.windowStartEpoch >= windowSeconds) {
    await putItem({
      ...key,
      entity: 'ATTEMPT',
      count: 1,
      windowStartEpoch: now,
      ttlEpoch: now + windowSeconds + 3600,
    } as AttemptItem);

    return;
  }

  await updateItem(key.PK, key.SK, {
    count: existing.count + 1,
    ttlEpoch: existing.windowStartEpoch + windowSeconds + 3600,
  });
}

export async function clearFailedAttempts(kind: string, subject: string): Promise<void> {
  const key = attemptKey(kind, subject);

  await deleteItem(key.PK, key.SK);
}

export async function listDownloadLogs(galleryId: string, limit = 100): Promise<DownloadLogItem[]> {
  const rows = await queryBy<DownloadLogItem>(galleryPK(galleryId), { skBeginsWith: 'DOWNLOAD#' });
  const logs = rows
    .filter((r) => r.entity === 'DOWNLOAD_LOG')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return logs.slice(0, limit);
}

// ---------- Settings ----------
export const SETTINGS_DEFAULTS: Omit<SettingsItem, 'PK' | 'SK' | 'entity'> = {
  autoDeleteEnabled: false,
  autoDeleteDays: 30,
  autoDeleteMode: 'files_only',
  storageQuotaGb: 10,
  lastCleanupAt: null,
  updatedAt: nowIso(),
  unreadCount: 0,
};

export async function getSettings(createIfMissing = true): Promise<SettingsItem> {
  const existing = await getItem<SettingsItem>('SETTINGS', 'DEFAULT');

  if (existing) return existing;

  const item: SettingsItem = {
    PK: 'SETTINGS',
    SK: 'DEFAULT',
    entity: 'SETTINGS',
    ...SETTINGS_DEFAULTS,
  };

  if (createIfMissing) {
    try {
      await putItem(item, 'attribute_not_exists(PK)');
    } catch {
      /* race */
    }

    return (await getItem<SettingsItem>('SETTINGS', 'DEFAULT')) ?? item;
  }

  return item;
}

export async function updateSettings(
  updates: Partial<Record<string, unknown>>,
): Promise<SettingsItem> {
  await getSettings();
  await updateItem('SETTINGS', 'DEFAULT', { ...updates, updatedAt: nowIso() });

  return getSettings(false);
}

// ---------- Counters / cascades ----------
export async function refreshGalleryCounters(
  galleryId: string,
): Promise<{ photoCount: number; selectedCount: number; flaggedCount: number }> {
  const photos = await listPhotos(galleryId);
  let flagged = 0;

  for (const p of photos) {
    if (p.approvalStatus === 'CHANGES_REQUESTED') {
      flagged++;
      continue;
    }

    const anns = await listAnnotations(p.id);

    if (anns.some((a) => !a.resolved)) flagged++;
  }

  const counts = {
    photoCount: photos.length,
    selectedCount: photos.filter((p) => p.isSelected).length,
    flaggedCount: flagged,
  };

  await updateItem(galleryPK(galleryId), 'META', counts).catch(() => undefined);

  return counts;
}

export async function collectGalleryStorageKeys(galleryId: string): Promise<string[]> {
  const photos = await listPhotos(galleryId);
  const keys: string[] = [];

  for (const p of photos) {
    keys.push(p.proofS3Key, p.thumbS3Key);

    const vs = await listVersions(p.id);

    for (const v of vs) {
      keys.push(v.reviewS3Key);

      if (v.finalHiresS3Key) keys.push(v.finalHiresS3Key);

      if (v.finalWebS3Key) keys.push(v.finalWebS3Key);
    }
  }

  return [...new Set(keys.filter(Boolean))];
}

export async function cascadeDeletePhoto(photo: PhotoItem): Promise<string[]> {
  const keys: string[] = [photo.proofS3Key, photo.thumbS3Key];
  const vs = await listVersions(photo.id);
  const anns = await listAnnotations(photo.id);

  for (const v of vs) {
    keys.push(v.reviewS3Key);

    if (v.finalHiresS3Key) keys.push(v.finalHiresS3Key);

    if (v.finalWebS3Key) keys.push(v.finalWebS3Key);
  }

  await batchDelete([
    ...vs.map((v) => ({ PK: v.PK, SK: v.SK })),
    ...anns.map((a) => ({ PK: a.PK, SK: a.SK })),
    { PK: photo.PK, SK: photo.SK },
  ]);

  return keys;
}

export async function cascadeDeleteGallery(gallery: GalleryItem): Promise<{ keys: string[] }> {
  const photos = await listPhotos(gallery.id);
  const keys: string[] = [];
  const deleteKeys: Array<{ PK: string; SK: string }> = [];

  for (const p of photos) {
    keys.push(p.proofS3Key, p.thumbS3Key);

    const vs = await listVersions(p.id);
    const anns = await listAnnotations(p.id);

    for (const v of vs) {
      keys.push(v.reviewS3Key);

      if (v.finalHiresS3Key) keys.push(v.finalHiresS3Key);

      if (v.finalWebS3Key) keys.push(v.finalWebS3Key);

      deleteKeys.push({ PK: v.PK, SK: v.SK });
    }

    for (const a of anns) deleteKeys.push({ PK: a.PK, SK: a.SK });
    deleteKeys.push({ PK: p.PK, SK: p.SK });
  }

  const logs = await listDownloadLogs(gallery.id, 1000);
  for (const l of logs) deleteKeys.push({ PK: l.PK, SK: l.SK });
  deleteKeys.push({ PK: gallery.PK, SK: gallery.SK });
  deleteKeys.push({ PK: `SLUG#${gallery.slug}`, SK: 'META' });
  await batchDelete(deleteKeys);

  const unique = [...new Set(keys.filter(Boolean))];

  await deleteStorageObjects(unique).catch(() => undefined);

  return { keys: unique };
}

export async function purgeGalleryFiles(galleryId: string): Promise<number> {
  const photos = await listPhotos(galleryId);
  let deleted = 0;

  for (const p of photos) {
    const vs = await listVersions(p.id);
    const anns = await listAnnotations(p.id);
    const keys = [
      p.proofS3Key,
      p.thumbS3Key,
      ...vs.flatMap(
        (v) => [v.reviewS3Key, v.finalHiresS3Key, v.finalWebS3Key].filter(Boolean) as string[],
      ),
    ];

    await deleteStorageObjects([...new Set(keys)]).catch(() => undefined);
    deleted += keys.length;
    await batchDelete([
      ...vs.map((v) => ({ PK: v.PK, SK: v.SK })),
      ...anns.map((a) => ({ PK: a.PK, SK: a.SK })),
      { PK: p.PK, SK: p.SK },
    ]);
  }

  return deleted;
}

export { batchPut, chunk };

export type { GalleryStatus };
