#!/usr/bin/env node
/**
 * One-off data migration: Cloudflare D1 export (JSON) -> DynamoDB single table.
 *
 * 1. Export D1 rows to JSON, e.g. with `wrangler d1 export <db> --output out.sql`
 *    then convert each table to an array, or pass a single JSON file:
 *      { "galleries": [...], "photos": [...], "photo_versions": [...],
 *        "annotations": [...], "notifications": [...], "download_logs": [...],
 *        "studio_settings": [...] }
 *    (use --dir <path> to read <table>.json files instead)
 * 2. Copy objects R2/B2 -> S3 preserving keys:
 *      aws s3 sync s3://<old-bucket>/ s3://<assets-bucket>/
 * 3. Run: DYNAMODB_TABLE=... npm run db:migrate:d1 -- --input export.json
 *
 * `admins` rows are intentionally dropped — Cognito owns admin identity now.
 * Gallery password / PIN values carry over verbatim, so client links keep working.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  createGallery, createPhoto, createVersion, createAnnotation,
  createNotification, createDownloadLog, updateSettings, refreshGalleryCounters,
} from '../lambda/shared/db/repository';

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? null : String(v));
const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const bool = (v: unknown) => v === true || v === 1 || v === '1' || v === 'true';
const parseJson = (v: unknown, fallback: unknown) => {
  if (v == null) return fallback;
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return fallback; }
};

async function main() {
  const args = process.argv.slice(2);
  const inputIdx = args.indexOf('--input');
  const dirIdx = args.indexOf('--dir');
  const tables: Record<string, Row[]> = {};
  if (dirIdx >= 0) {
    const dir = args[dirIdx + 1]!;
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      tables[f.replace(/\.json$/, '')] = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Row[];
    }
  } else {
    const file = inputIdx >= 0 ? args[inputIdx + 1]! : 'd1-export.json';
    if (!existsSync(file)) throw new Error(`Input not found: ${file} (use --input <file.json> or --dir <dir>)`);
    Object.assign(tables, JSON.parse(readFileSync(file, 'utf8')) as Record<string, Row[]>);
  }

  for (const g of tables.galleries ?? []) {
    await createGallery({
      id: str(g.id)!, slug: str(g.slug)!, title: str(g.title)!, clientName: str(g.client_name)!,
      clientEmail: str(g.client_email), passwordHash: str(g.password_hash)!,
      status: (str(g.status) ?? 'DRAFT') as never, maxSelections: num(g.max_selections, 25),
      maxRevisionRounds: num(g.max_revision_rounds, 2), currentRevisionRound: num(g.current_revision_round),
      downloadPin: str(g.download_pin), coverPhotoId: str(g.cover_photo_id),
      selectionDeadline: str(g.selection_deadline), expiresAt: str(g.expires_at),
      storageBytes: num(g.storage_bytes), branding: parseJson(g.branding_json, null),
      watermarkConfig: parseJson(g.watermark_config_json, null),
      deliveredAt: str(g.delivered_at), archivedAt: str(g.archived_at), createdAt: str(g.created_at) ?? new Date().toISOString(),
      photoCount: 0, selectedCount: 0, flaggedCount: 0,
    });
  }
  console.log(`galleries: ${tables.galleries?.length ?? 0}`);

  for (const p of tables.photos ?? []) {
    await createPhoto({
      id: str(p.id)!, galleryId: str(p.gallery_id)!, originalFilename: str(p.original_filename)!,
      proofS3Key: str(p.proof_r2_key) ?? str(p.proof_s3_key) ?? '', thumbS3Key: str(p.thumb_r2_key) ?? str(p.thumb_s3_key) ?? '',
      isSelected: bool(p.is_selected), selectionNote: str(p.selection_note), approvalStatus: str(p.approval_status) ?? 'PENDING',
      sortOrder: num(p.sort_order), width: p.width == null ? null : num(p.width), height: p.height == null ? null : num(p.height),
      createdAt: str(p.created_at) ?? new Date().toISOString(),
    });
  }
  console.log(`photos: ${tables.photos?.length ?? 0}`);

  const photoGallery = new Map((tables.photos ?? []).map((p) => [str(p.id), str(p.gallery_id)]));
  for (const v of tables.photo_versions ?? []) {
    await createVersion({
      id: str(v.id)!, photoId: str(v.photo_id)!, galleryId: photoGallery.get(str(v.photo_id)!) ?? '', versionNumber: num(v.version_number, 1),
      reviewS3Key: str(v.review_r2_key) ?? str(v.review_s3_key) ?? '',
      finalHiresS3Key: str(v.final_hires_r2_key) ?? str(v.final_hires_s3_key),
      finalWebS3Key: str(v.final_web_r2_key) ?? str(v.final_web_s3_key),
      createdAt: str(v.created_at) ?? new Date().toISOString(),
    }).catch(async (err) => { console.warn('version skipped (duplicate?)', v.id, err instanceof Error ? err.message : err); });
  }
  console.log(`versions: ${tables.photo_versions?.length ?? 0}`);

  for (const a of tables.annotations ?? []) {
    await createAnnotation({
      id: str(a.id)!, photoId: str(a.photo_id)!, galleryId: photoGallery.get(str(a.photo_id)!) ?? '',
      photoVersionId: str(a.photo_version_id), revisionRound: num(a.revision_round),
      xPercent: num(a.x_percent), yPercent: num(a.y_percent), strokes: parseJson(a.strokes_json, null),
      comment: str(a.comment) ?? '', resolved: bool(a.resolved), createdAt: str(a.created_at) ?? new Date().toISOString(),
    });
  }
  console.log(`annotations: ${tables.annotations?.length ?? 0}`);

  const galleryById = new Map((tables.galleries ?? []).map((g) => [str(g.id), g]));
  for (const n of tables.notifications ?? []) {
    const g = galleryById.get(str(n.gallery_id) ?? '');
    await createNotification({
      id: str(n.id)!, galleryId: str(n.gallery_id)!, gallerySlug: str(g?.slug) ?? '', galleryTitle: str(g?.title) ?? '', clientName: str(g?.client_name) ?? '',
      type: str(n.type) ?? '', title: str(n.title) ?? '', message: str(n.message) ?? '', flaggedPhotoCount: num(n.flagged_photo_count),
      isRead: bool(n.is_read), createdAt: str(n.created_at) ?? new Date().toISOString(),
    });
  }
  console.log(`notifications: ${tables.notifications?.length ?? 0}`);

  for (const l of tables.download_logs ?? []) {
    await createDownloadLog({
      id: str(l.id)!, galleryId: str(l.gallery_id)!, photoId: str(l.photo_id), filename: str(l.filename) ?? '',
      variant: str(l.variant) ?? '', userAgent: str(l.user_agent), createdAt: str(l.created_at) ?? new Date().toISOString(),
    });
  }
  console.log(`download_logs: ${tables.download_logs?.length ?? 0}`);

  const settings = (tables.studio_settings ?? [])[0];
  if (settings) {
    await updateSettings({
      autoDeleteEnabled: bool(settings.auto_delete_enabled), autoDeleteDays: num(settings.auto_delete_days, 30),
      autoDeleteMode: str(settings.auto_delete_mode) ?? 'files_only', storageQuotaGb: num(settings.storage_quota_gb, 10),
      lastCleanupAt: str(settings.last_cleanup_at),
    });
  }
  for (const g of tables.galleries ?? []) await refreshGalleryCounters(str(g.id)!).catch(() => undefined);
  console.log('Done. Counters recomputed. Copy objects to S3 if you have not already.');
}
main().catch((err) => { console.error(err); process.exit(1); });
