'use strict';
// Storage layer: SQLite (built-in node:sqlite), schema, seed and reset.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const SEED_CSV = path.join(__dirname, '..', 'data', 'sessions.csv');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  project_day INTEGER NOT NULL,
  time        TEXT NOT NULL,
  capacity    INTEGER NOT NULL CHECK (capacity >= 0)
);
CREATE TABLE IF NOT EXISTS bookings (
  id           TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL REFERENCES sessions(id),
  alias        TEXT NOT NULL,
  alias_key    TEXT NOT NULL,            -- lower-cased alias, used for duplicate checks
  status       TEXT NOT NULL CHECK (status IN ('active','cancelled')),
  created_at   TEXT NOT NULL,
  cancelled_at TEXT
);
-- Last line of defence against duplicates: one ACTIVE booking per alias per session.
CREATE UNIQUE INDEX IF NOT EXISTS one_active_booking
  ON bookings(session_id, alias_key) WHERE status = 'active';
`;

function parseSeedCsv(file = SEED_CSV) {
  const lines = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const header = lines.shift().split(',').map((h) => h.trim());
  return lines.map((line) => {
    const cells = line.split(',').map((c) => c.trim());
    const row = Object.fromEntries(header.map((h, i) => [h, cells[i]]));
    return {
      id: row.id,
      title: row.title,
      project_day: Number(row.project_day),
      time: row.time,
      capacity: Number(row.capacity),
    };
  });
}

function seed(db) {
  const insert = db.prepare(
    'INSERT OR IGNORE INTO sessions (id, title, project_day, time, capacity) VALUES (?,?,?,?,?)'
  );
  for (const s of parseSeedCsv()) insert.run(s.id, s.title, s.project_day, s.time, s.capacity);
}

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  seed(db); // idempotent: only adds missing seed sessions, never touches bookings
  return db;
}

// Wipe everything and restore the untouched seed.
function resetDb(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('DELETE FROM bookings; DELETE FROM sessions;');
    seed(db);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { openDb, resetDb, seed, parseSeedCsv };
