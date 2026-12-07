-- Part 3: Download Audit Logs, Storage Quota Tracking, Branded Splash Cover, & Email Hooks
ALTER TABLE galleries ADD COLUMN client_email TEXT;
ALTER TABLE galleries ADD COLUMN storage_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE galleries ADD COLUMN branding_json TEXT;
ALTER TABLE galleries ADD COLUMN archived_at TEXT;

CREATE TABLE IF NOT EXISTS download_logs (
  id TEXT PRIMARY KEY NOT NULL,
  gallery_id TEXT NOT NULL,
  photo_id TEXT,
  filename TEXT NOT NULL,
  variant TEXT NOT NULL CHECK (variant IN ('hires', 'web', 'zip-hires', 'zip-web')),
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (gallery_id) REFERENCES galleries(id) ON DELETE CASCADE,
  FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_download_logs_gallery ON download_logs(gallery_id, created_at DESC);
