-- Support selection-phase photo annotations and pen-tool vector strokes
PRAGMA foreign_keys = OFF;

CREATE TABLE annotations_new (
  id TEXT PRIMARY KEY NOT NULL,
  photo_id TEXT NOT NULL,
  photo_version_id TEXT,
  revision_round INTEGER NOT NULL DEFAULT 0,
  x_percent REAL NOT NULL,
  y_percent REAL NOT NULL,
  strokes_json TEXT,
  comment TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE CASCADE,
  FOREIGN KEY (photo_version_id) REFERENCES photo_versions(id) ON DELETE CASCADE
);

INSERT INTO annotations_new (
  id,
  photo_id,
  photo_version_id,
  revision_round,
  x_percent,
  y_percent,
  strokes_json,
  comment,
  resolved,
  created_at
)
SELECT
  a.id,
  pv.photo_id,
  a.photo_version_id,
  a.revision_round,
  a.x_percent,
  a.y_percent,
  NULL,
  a.comment,
  a.resolved,
  a.created_at
FROM annotations a
INNER JOIN photo_versions pv ON pv.id = a.photo_version_id;

DROP TABLE annotations;
ALTER TABLE annotations_new RENAME TO annotations;

CREATE INDEX IF NOT EXISTS idx_annotations_photo ON annotations(photo_id);
CREATE INDEX IF NOT EXISTS idx_annotations_version ON annotations(photo_version_id, revision_round);

PRAGMA foreign_keys = ON;
