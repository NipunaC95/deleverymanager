-- Studio settings & delivered_at timestamp for 30-day auto-delete retention
ALTER TABLE galleries ADD COLUMN delivered_at TEXT;

UPDATE galleries
SET delivered_at = created_at
WHERE status = 'DELIVERED' AND delivered_at IS NULL;

CREATE TABLE IF NOT EXISTS studio_settings (
  id TEXT PRIMARY KEY NOT NULL,
  auto_delete_enabled INTEGER NOT NULL DEFAULT 0,
  auto_delete_days INTEGER NOT NULL DEFAULT 30,
  auto_delete_mode TEXT NOT NULL DEFAULT 'files_only' CHECK (
    auto_delete_mode IN ('files_only', 'full_gallery')
  ),
  storage_quota_gb INTEGER NOT NULL DEFAULT 10,
  last_cleanup_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO studio_settings (
  id,
  auto_delete_enabled,
  auto_delete_days,
  auto_delete_mode,
  storage_quota_gb
) VALUES ('default', 0, 30, 'files_only', 10);
