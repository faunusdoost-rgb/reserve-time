CREATE TABLE IF NOT EXISTS reservations (
  host TEXT NOT NULL,
  start TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  notified INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (host, start)
);
