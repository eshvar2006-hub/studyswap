'use strict';
// Business rules. All validation happens here, server-side, regardless of what the UI does.
const crypto = require('node:crypto');

class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const ALIAS_RE = /^[\p{L}\p{N} _.-]+$/u;
const ALIAS_MAX = 24;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,16}$/;
const BOOKING_ID_RE = /^B-[0-9a-f]{10}$/;

function normaliseAlias(raw) {
  if (typeof raw !== 'string') throw new ApiError(400, 'validation_error', 'alias must be a string', { field: 'alias' });
  const alias = raw.trim().replace(/\s+/g, ' ');
  if (alias.length === 0) throw new ApiError(400, 'validation_error', 'alias must not be blank', { field: 'alias' });
  if (alias.length > ALIAS_MAX)
    throw new ApiError(400, 'validation_error', `alias must be at most ${ALIAS_MAX} characters`, { field: 'alias' });
  if (!ALIAS_RE.test(alias))
    throw new ApiError(400, 'validation_error', 'alias may only contain letters, numbers, spaces, . _ -', { field: 'alias' });
  return alias;
}

const sessionView = (row) => ({
  id: row.id,
  title: row.title,
  projectDay: row.project_day,
  time: row.time,
  capacity: row.capacity,
  booked: row.booked,
  remaining: Math.max(0, row.capacity - row.booked),
});

const bookingView = (row) => ({
  id: row.id,
  sessionId: row.session_id,
  alias: row.alias,
  status: row.status,
  createdAt: row.created_at,
  cancelledAt: row.cancelled_at ?? null,
});

function createService(db) {
  const sessionSql = `
    SELECT s.*, (SELECT COUNT(*) FROM bookings b WHERE b.session_id = s.id AND b.status = 'active') AS booked
    FROM sessions s`;
  const listStmt = db.prepare(`${sessionSql} ORDER BY s.project_day, s.time, s.id`);
  const getStmt = db.prepare(`${sessionSql} WHERE s.id = ?`);
  const insertBooking = db.prepare(
    "INSERT INTO bookings (id, session_id, alias, alias_key, status, created_at) VALUES (?,?,?,?, 'active', ?)"
  );
  const dupStmt = db.prepare(
    "SELECT 1 FROM bookings WHERE session_id = ? AND alias_key = ? AND status = 'active'"
  );
  const getBooking = db.prepare('SELECT * FROM bookings WHERE id = ?');
  const cancelStmt = db.prepare(
    "UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND status = 'active'"
  );
  const bookingsByAlias = db.prepare(
    "SELECT * FROM bookings WHERE alias_key = ? AND status = 'active' ORDER BY created_at, id"
  );

  function listSessions() {
    return listStmt.all().map(sessionView);
  }

  function getSession(id) {
    if (typeof id !== 'string' || !SESSION_ID_RE.test(id))
      throw new ApiError(404, 'not_found', 'Session not found');
    const row = getStmt.get(id);
    if (!row) throw new ApiError(404, 'not_found', 'Session not found');
    return sessionView(row);
  }

  function book(body) {
    if (body === null || typeof body !== 'object' || Array.isArray(body))
      throw new ApiError(400, 'validation_error', 'Request body must be a JSON object');
    const { sessionId } = body;
    if (typeof sessionId !== 'string' || sessionId.trim() === '')
      throw new ApiError(400, 'validation_error', 'sessionId is required', { field: 'sessionId' });
    const alias = normaliseAlias(body.alias);
    const aliasKey = alias.toLowerCase();

    // Check + insert inside one write transaction so two requests cannot both take the last place.
    db.exec('BEGIN IMMEDIATE');
    try {
      const session = SESSION_ID_RE.test(sessionId) ? getStmt.get(sessionId) : undefined;
      if (!session) throw new ApiError(404, 'not_found', 'Session not found', { field: 'sessionId' });
      if (dupStmt.get(session.id, aliasKey))
        throw new ApiError(409, 'duplicate_booking', `${alias} already has an active booking for this session`);
      if (session.booked >= session.capacity)
        throw new ApiError(409, 'session_full', 'This session is full');
      const id = 'B-' + crypto.randomBytes(5).toString('hex');
      insertBooking.run(id, session.id, alias, aliasKey, new Date().toISOString());
      db.exec('COMMIT');
      return {
        booking: bookingView(getBooking.get(id)),
        session: getSession(session.id),
      };
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* no open transaction */ }
      if (e instanceof ApiError) throw e;
      if (String(e.message).includes('UNIQUE'))
        throw new ApiError(409, 'duplicate_booking', 'Duplicate active booking');
      throw e;
    }
  }

  // Idempotent: cancelling an already-cancelled booking succeeds and releases nothing more.
  function cancel(id) {
    if (typeof id !== 'string' || !BOOKING_ID_RE.test(id))
      throw new ApiError(404, 'not_found', 'Booking not found');
    const existing = getBooking.get(id);
    if (!existing) throw new ApiError(404, 'not_found', 'Booking not found');
    const changed = cancelStmt.run(new Date().toISOString(), id).changes === 1;
    return {
      booking: bookingView(getBooking.get(id)),
      session: getSession(existing.session_id),
      alreadyCancelled: !changed,
    };
  }

  function listBookings(aliasRaw) {
    const alias = normaliseAlias(aliasRaw ?? '');
    return bookingsByAlias.all(alias.toLowerCase()).map(bookingView);
  }

  return { listSessions, getSession, book, cancel, listBookings };
}

module.exports = { createService, ApiError };
