-- In-app notifications for photographer/editor when clients submit selections or revision requests
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY NOT NULL,
  gallery_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (
    type IN ('SELECTION_SUBMITTED', 'REVISION_REQUESTED', 'GALLERY_APPROVED')
  ),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  flagged_photo_count INTEGER NOT NULL DEFAULT 0,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (gallery_id) REFERENCES galleries(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(is_read, created_at DESC);
