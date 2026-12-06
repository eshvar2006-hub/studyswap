'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDb, resetDb } = require('../src/db');
const { createApp } = require('../src/app');

let db, server, base;
before(async () => {
  db = openDb(':memory:');
  server = createApp(db);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); db.close(); });
beforeEach(() => resetDb(db));

const call = async (method, p, body, headers) => {
  const res = await fetch(base + p, {
    method,
    headers: body !== undefined && typeof body !== 'string' ? { 'Content-Type': 'application/json', ...headers } : headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
};
const book = (sessionId, alias) => call('POST', '/bookings', { sessionId, alias });
const remaining = async (id) => (await call('GET', `/sessions/${id}`)).body.session.remaining;

test('T01 health endpoint reports ok', async () => {
  const r = await call('GET', '/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'ok');
});

test('T02 seed: S1/S2/S3 with capacities 3/2/4 from sessions.csv', async () => {
  const { body } = await call('GET', '/sessions');
  assert.deepEqual(body.sessions.map((s) => [s.id, s.title, s.capacity, s.remaining]),
    [['S1', 'Algebra', 3, 3], ['S2', 'Resume review', 2, 2], ['S3', 'Python', 4, 4]]);
});

test('T03 session details; unknown / malformed id gives 404', async () => {
  assert.equal((await call('GET', '/sessions/S2')).body.session.title, 'Resume review');
  assert.equal((await call('GET', '/sessions/S99')).status, 404);
  assert.equal((await call('GET', '/sessions/%27%20OR%201%3D1')).status, 404);
});

test('T04 booking succeeds (201) and reduces remaining capacity by one', async () => {
  const r = await book('S2', 'Mango');
  assert.equal(r.status, 201);
  assert.match(r.body.booking.id, /^B-[0-9a-f]{10}$/);
  assert.equal(r.body.booking.status, 'active');
  assert.equal(r.body.session.remaining, 1);
  assert.equal(await remaining('S2'), 1);
});

test('T05 exhausted capacity: third booking of 2-place session is 409 session_full', async () => {
  await book('S2', 'A'); await book('S2', 'B');
  const r = await book('S2', 'C');
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'session_full');
  assert.equal(await remaining('S2'), 0);
});

test('T06 duplicate active alias/session rejected (case/space-insensitive); other session allowed', async () => {
  assert.equal((await book('S1', 'Kiwi')).status, 201);
  const dup = await book('S1', '  kiwi  ');
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'duplicate_booking');
  assert.equal(await remaining('S1'), 2);
  assert.equal((await book('S3', 'Kiwi')).status, 201);
});

test('T07 invalid input: blank / missing / wrong-type / overlong / bad-char alias and missing sessionId -> 400', async () => {
  const bad = [
    { sessionId: 'S1', alias: '' }, { sessionId: 'S1', alias: '   ' }, { sessionId: 'S1' },
    { sessionId: 'S1', alias: 42 }, { sessionId: 'S1', alias: null }, { sessionId: 'S1', alias: 'x'.repeat(25) },
    { sessionId: 'S1', alias: '<script>alert(1)</script>' }, { alias: 'Ok' }, { sessionId: 7, alias: 'Ok' },
    [], null, 'str',
  ];
  for (const b of bad) {
    const r = await call('POST', '/bookings', JSON.stringify(b), { 'Content-Type': 'application/json' });
    assert.equal(r.status, 400, JSON.stringify(b));
    assert.equal(r.body.error.code, 'validation_error');
  }
  assert.equal(await remaining('S1'), 3); // nothing was stored
});

test('T08 unknown sessionId -> 404 and nothing stored', async () => {
  const r = await book('S404', 'Mango');
  assert.equal(r.status, 404);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bookings').get().n, 0);
});

test('T09 malformed JSON -> 400; wrong content type -> 415; oversized body -> 413', async () => {
  const j = await call('POST', '/bookings', '{not json', { 'Content-Type': 'application/json' });
  assert.equal(j.status, 400); assert.equal(j.body.error.code, 'invalid_json');
  const t = await call('POST', '/bookings', 'sessionId=S1&alias=x', { 'Content-Type': 'text/plain' });
  assert.equal(t.status, 415);
  const big = await call('POST', '/bookings', JSON.stringify({ sessionId: 'S1', alias: 'a', pad: 'x'.repeat(10000) }), { 'Content-Type': 'application/json' });
  assert.equal(big.status, 413); assert.equal(big.body.error.code, 'payload_too_large');
});

test('T10 cancel releases a place exactly once; repeat cancel is idempotent', async () => {
  const { body: b } = await book('S2', 'Mango');
  assert.equal(await remaining('S2'), 1);
  const c1 = await call('POST', `/bookings/${b.booking.id}/cancel`);
  assert.equal(c1.status, 200); assert.equal(c1.body.booking.status, 'cancelled'); assert.equal(c1.body.alreadyCancelled, false);
  assert.equal(await remaining('S2'), 2);
  const c2 = await call('POST', `/bookings/${b.booking.id}/cancel`);
  assert.equal(c2.status, 200); assert.equal(c2.body.alreadyCancelled, true);
  assert.equal(await remaining('S2'), 2); // not 3
});

test('T11 cancel unknown / malformed booking id -> 404', async () => {
  assert.equal((await call('POST', '/bookings/B-0000000000/cancel')).status, 404);
  assert.equal((await call('POST', '/bookings/nope/cancel')).status, 404);
});

test('T12 after cancelling, the same alias can rebook; a full session reopens', async () => {
  await book('S2', 'A'); const { body: b } = await book('S2', 'B');
  assert.equal((await book('S2', 'C')).status, 409);
  await call('POST', `/bookings/${b.booking.id}/cancel`);
  assert.equal((await book('S2', 'C')).status, 201);
  assert.equal((await book('S2', 'B')).status, 409); // full again
});

test('T13 zero-capacity session cannot be booked (server-side)', async () => {
  db.prepare("INSERT INTO sessions (id,title,project_day,time,capacity) VALUES ('Z0','Empty',11,'09:00',0)").run();
  const r = await book('Z0', 'Mango');
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'session_full');
  const s = (await call('GET', '/sessions/Z0')).body.session;
  assert.equal(s.remaining, 0); assert.equal(s.booked, 0);
  assert.throws(() => db.prepare("UPDATE sessions SET capacity = -1 WHERE id='S1'").run()); // CHECK constraint
});

test('T14 race for the last place: 8 concurrent requests -> exactly 1 success', async () => {
  await book('S2', 'First'); // 1 place left
  const rs = await Promise.all(Array.from({ length: 8 }, (_, i) => book('S2', `Racer ${i}`)));
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.equal(rs.filter((r) => r.status === 409).length, 7);
  assert.equal(await remaining('S2'), 0);
});

test('T15 duplicate clicks: 6 concurrent identical bookings -> exactly 1 stored', async () => {
  const rs = await Promise.all(Array.from({ length: 6 }, () => book('S3', 'Clicky')));
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.equal(await remaining('S3'), 3);
});

test('T16 booking ids are unique', async () => {
  const ids = new Set();
  for (let i = 0; i < 4; i++) ids.add((await book('S3', `U${i}`)).body.booking.id);
  assert.equal(ids.size, 4);
});

test('T17 GET /bookings?alias= lists only that alias\' active bookings; alias required', async () => {
  await book('S1', 'Mango'); const { body: b } = await book('S2', 'Mango'); await book('S3', 'Other');
  await call('POST', `/bookings/${b.booking.id}/cancel`);
  const r = await call('GET', '/bookings?alias=mango');
  assert.deepEqual(r.body.bookings.map((x) => x.sessionId), ['S1']);
  assert.equal((await call('GET', '/bookings')).status, 400);
});

test('T18 reset restores seed and removes bookings', async () => {
  await book('S1', 'Mango'); db.prepare("UPDATE sessions SET capacity = 9 WHERE id='S1'").run();
  resetDb(db);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bookings').get().n, 0);
  assert.equal((await call('GET', '/sessions/S1')).body.session.capacity, 3);
});

test('T19 static: path traversal blocked, unknown route 404, wrong method 405, security headers set', async () => {
  const net = require('node:net');
  const raw = (reqPath) => new Promise((resolve) => {
    const s = net.connect(server.address().port, '127.0.0.1', () => s.write(`GET ${reqPath} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
    let d = ''; s.on('data', (c) => (d += c)); s.on('end', () => resolve(d));
  });
  const trav = await raw('/..%2f..%2fpackage.json');
  assert.match(trav.split('\r\n')[0], / 404 /);
  assert.equal((await call('GET', '/nope-api/x')).status, 404);
  assert.equal((await call('DELETE', '/sessions')).status, 405);
  const home = await fetch(base + '/');
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
});

test('T20 restart persistence: booking survives a server restart; cancel works afterwards', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyswap-'));
  const dbFile = path.join(dir, 'restart.db');
  const start = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'src', 'server.js')],
      { env: { ...process.env, PORT: '0', STUDYSWAP_DB: dbFile, QUIET: '1' } });
    let out = '';
    child.stdout.on('data', (c) => { out += c; const m = out.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (m) resolve({ child, url: m[0] }); });
    child.on('error', reject);
  });
  const stop = (c) => new Promise((r) => { c.on('exit', r); c.kill('SIGTERM'); });
  const j = async (u, o) => (await fetch(u, o)).json();

  let run = await start();
  const created = await j(run.url + '/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: 'S1', alias: 'Persist' }) });
  await stop(run.child);

  run = await start();
  const after1 = await j(run.url + '/sessions/S1');
  assert.equal(after1.session.remaining, 2);
  const list = await j(run.url + '/bookings?alias=Persist');
  assert.equal(list.bookings[0].id, created.booking.id);
  const cancelled = await j(`${run.url}/bookings/${created.booking.id}/cancel`, { method: 'POST' });
  assert.equal(cancelled.session.remaining, 3);
  await stop(run.child);
  fs.rmSync(dir, { recursive: true, force: true });
});
