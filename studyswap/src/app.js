'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createService, ApiError } = require('./service');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_BODY = 4 * 1024; // bookings are tiny; refuse anything bigger
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'",
};

function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    ...headers,
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json')
      return reject(new ApiError(415, 'unsupported_media_type', 'Content-Type must be application/json'));
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        if (size - c.length <= MAX_BODY) reject(new ApiError(413, 'payload_too_large', 'Request body too large'));
        chunks.length = 0; // stop buffering; the socket is closed after the 413 is sent
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new ApiError(400, 'invalid_json', 'Request body is not valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function createApp(db, { log = () => {} } = {}) {
  const svc = createService(db);

  async function route(req, res, url) {
    const p = url.pathname;
    const m = req.method;
    const allow = (...methods) => {
      if (!methods.includes(m))
        throw Object.assign(new ApiError(405, 'method_not_allowed', `Use ${methods.join(', ')} for this route`), { allow: methods.join(', ') });
    };

    if (p === '/health') {
      allow('GET');
      db.prepare('SELECT 1').get();
      return send(res, 200, { status: 'ok', service: 'studyswap', time: new Date().toISOString() });
    }
    if (p === '/sessions') {
      allow('GET');
      return send(res, 200, { sessions: svc.listSessions() });
    }
    let mm;
    if ((mm = p.match(/^\/sessions\/([^/]+)$/))) {
      allow('GET');
      return send(res, 200, { session: svc.getSession(decodeURIComponent(mm[1])) });
    }
    if (p === '/bookings') {
      allow('GET', 'POST');
      if (m === 'GET') return send(res, 200, { bookings: svc.listBookings(url.searchParams.get('alias')) });
      const result = svc.book(await readJson(req));
      log('booking.created', { bookingId: result.booking.id, sessionId: result.booking.sessionId, remaining: result.session.remaining });
      return send(res, 201, result);
    }
    if ((mm = p.match(/^\/bookings\/([^/]+)\/cancel$/))) {
      allow('POST');
      const result = svc.cancel(decodeURIComponent(mm[1]));
      log(result.alreadyCancelled ? 'booking.cancel_repeat' : 'booking.cancelled', { bookingId: result.booking.id, sessionId: result.booking.sessionId, remaining: result.session.remaining });
      return send(res, 200, result);
    }
    throw new ApiError(404, 'not_found', 'Route not found');
  }

  function serveStatic(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new ApiError(405, 'method_not_allowed', 'Use GET');
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch { throw new ApiError(400, 'validation_error', 'Bad path'); }
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep) || rel.includes('\0')) throw new ApiError(404, 'not_found', 'Not found');
    const ext = path.extname(file);
    if (!MIME[ext] || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new ApiError(404, 'not_found', 'Not found');
    send(res, 200, req.method === 'HEAD' ? '' : fs.readFileSync(file), { 'Content-Type': MIME[ext] });
  }

  return http.createServer(async (req, res) => {
    const t0 = Date.now();
    try {
      const url = new URL(req.url, 'http://localhost');
      const isApi = /^\/(health|sessions|bookings)(\/|$)/.test(url.pathname);
      if (isApi) await route(req, res, url);
      else serveStatic(req, res, url);
    } catch (e) {
      if (e instanceof ApiError) {
        const extra = e.allow ? { Allow: e.allow } : {};
        if (e.status === 413) { extra.Connection = 'close'; res.on('finish', () => req.socket.destroy()); }
        send(res, e.status, { error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } }, extra);
      } else {
        log('error.unhandled', { message: String(e && e.message) }); // message only; no request data
        send(res, 500, { error: { code: 'internal_error', message: 'Something went wrong on the server. Please try again.' } });
      }
    } finally {
      log('http', { method: req.method, path: req.url.split('?')[0], status: res.statusCode, ms: Date.now() - t0 });
    }
  });
}

module.exports = { createApp };
