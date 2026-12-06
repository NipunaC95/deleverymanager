-- Cloudflare D1 SQLite Migration: Initial Schema
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS galleries (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  client_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN (
      'DRAFT',
      'PROOFING',
      'SELECTION_SUBMITTED',
      'EDITING',
      'IN_REVIEW',
      'CHANGES_REQUESTED',
      'APPROVED',
      'DELIVERED'
    )
  ),
  max_selections INTEGER NOT NULL DEFAULT 25,
  max_revision_rounds INTEGER NOT NULL DEFAULT 2,
  current_revision_round INTEGER NOT NULL DEFAULT 0,
  download_pin TEXT,
  cover_photo_id TEXT,
  selection_deadline TEXT,
  expires_at TEXT,
  watermark_config_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_galleries_slug ON galleries(slug);
CREATE INDEX IF NOT EXISTS idx_galleries_status ON galleries(status);

CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY NOT NULL,
  gallery_id TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  proof_r2_key TEXT NOT NULL,
  thumb_r2_key TEXT NOT NULL,
  is_selected INTEGER NOT NULL DEFAULT 0,
  selection_note TEXT,
  approval_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (
    approval_status IN ('PENDING', 'APPROVED', 'CHANGES_REQUESTED')
  ),
  sort_order INTEGER NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (gallery_id) REFERENCES galleries(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_photos_gallery_sort ON photos(gallery_id, sort_order);

CREATE TABLE IF NOT EXISTS photo_versions (
  id TEXT PRIMARY KEY NOT NULL,
  photo_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  review_r2_key TEXT NOT NULL,
  final_hires_r2_key TEXT,
  final_web_r2_key TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE CASCADE,
  UNIQUE (photo_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_photo_versions_photo ON photo_versions(photo_id, version_number);

CREATE TABLE IF NOT EXISTS annotations (
  id TEXT PRIMARY KEY NOT NULL,
  photo_version_id TEXT NOT NULL,
  revision_round INTEGER NOT NULL,
  x_percent REAL NOT NULL,
  y_percent REAL NOT NULL,
  comment TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (photo_version_id) REFERENCES photo_versions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_annotations_version ON annotations(photo_version_id, revision_round);
