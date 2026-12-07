import { sqliteTable, text, integer, real, uniqueIndex, index } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const admins = sqliteTable('admins', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const galleries = sqliteTable(
  'galleries',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    clientName: text('client_name').notNull(),
    clientEmail: text('client_email'),
    passwordHash: text('password_hash').notNull(),
    status: text('status').notNull().default('DRAFT'),
    maxSelections: integer('max_selections').notNull().default(25),
    maxRevisionRounds: integer('max_revision_rounds').notNull().default(2),
    currentRevisionRound: integer('current_revision_round').notNull().default(0),
    downloadPin: text('download_pin'),
    coverPhotoId: text('cover_photo_id'),
    selectionDeadline: text('selection_deadline'),
    expiresAt: text('expires_at'),
    storageBytes: integer('storage_bytes').notNull().default(0),
    brandingJson: text('branding_json'),
    deliveredAt: text('delivered_at'),
    archivedAt: text('archived_at'),
    watermarkConfigJson: text('watermark_config_json').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('idx_galleries_slug').on(table.slug),
    index('idx_galleries_status').on(table.status),
  ],
);

export const photos = sqliteTable(
  'photos',
  {
    id: text('id').primaryKey(),
    galleryId: text('gallery_id')
      .notNull()
      .references(() => galleries.id, { onDelete: 'cascade' }),
    originalFilename: text('original_filename').notNull(),
    proofR2Key: text('proof_r2_key').notNull(),
    thumbR2Key: text('thumb_r2_key').notNull(),
    isSelected: integer('is_selected', { mode: 'boolean' }).notNull().default(false),
    selectionNote: text('selection_note'),
    approvalStatus: text('approval_status').notNull().default('PENDING'),
    sortOrder: integer('sort_order').notNull().default(0),
    width: integer('width'),
    height: integer('height'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('idx_photos_gallery_sort').on(table.galleryId, table.sortOrder)],
);

export const photoVersions = sqliteTable(
  'photo_versions',
  {
    id: text('id').primaryKey(),
    photoId: text('photo_id')
      .notNull()
      .references(() => photos.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    reviewR2Key: text('review_r2_key').notNull(),
    finalHiresR2Key: text('final_hires_r2_key'),
    finalWebR2Key: text('final_web_r2_key'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('idx_photo_versions_unique').on(table.photoId, table.versionNumber),
  ],
);

export const annotations = sqliteTable(
  'annotations',
  {
    id: text('id').primaryKey(),
    photoId: text('photo_id')
      .notNull()
      .references(() => photos.id, { onDelete: 'cascade' }),
    photoVersionId: text('photo_version_id').references(() => photoVersions.id, {
      onDelete: 'cascade',
    }),
    revisionRound: integer('revision_round').notNull().default(0),
    xPercent: real('x_percent').notNull(),
    yPercent: real('y_percent').notNull(),
    strokesJson: text('strokes_json'),
    comment: text('comment').notNull(),
    resolved: integer('resolved', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('idx_annotations_photo').on(table.photoId),
    index('idx_annotations_version').on(table.photoVersionId, table.revisionRound),
  ],
);

export const notifications = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    galleryId: text('gallery_id')
      .notNull()
      .references(() => galleries.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    flaggedPhotoCount: integer('flagged_photo_count').notNull().default(0),
    isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('idx_notifications_created').on(table.isRead, table.createdAt)],
);

export const downloadLogs = sqliteTable(
  'download_logs',
  {
    id: text('id').primaryKey(),
    galleryId: text('gallery_id')
      .notNull()
      .references(() => galleries.id, { onDelete: 'cascade' }),
    photoId: text('photo_id').references(() => photos.id, { onDelete: 'set null' }),
    filename: text('filename').notNull(),
    variant: text('variant').notNull(),
    userAgent: text('user_agent'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('idx_download_logs_gallery').on(table.galleryId, table.createdAt)],
);

export const studioSettings = sqliteTable('studio_settings', {
  id: text('id').primaryKey(),
  autoDeleteEnabled: integer('auto_delete_enabled', { mode: 'boolean' })
    .notNull()
    .default(false),
  autoDeleteDays: integer('auto_delete_days').notNull().default(30),
  autoDeleteMode: text('auto_delete_mode').notNull().default('files_only'),
  storageQuotaGb: integer('storage_quota_gb').notNull().default(10),
  lastCleanupAt: text('last_cleanup_at'),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});
