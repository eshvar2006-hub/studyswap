'use strict';
const path = require('node:path');
const { openDb } = require('./db');
const { createApp } = require('./app');

const HOST = process.env.HOST || '127.0.0.1'; // local only
const PORT = process.env.PORT === undefined ? 3000 : Number(process.env.PORT);
const DB_FILE = process.env.STUDYSWAP_DB || path.join(__dirname, '..', 'data', 'studyswap.db');

const log = (event, data = {}) => console.log(JSON.stringify({ t: new Date().toISOString(), event, ...data }));
const db = openDb(DB_FILE);
const server = createApp(db, { log: process.env.QUIET ? () => {} : log });

server.listen(PORT, HOST, () => {
  console.log(`StudySwap listening on http://${HOST}:${server.address().port}`);
});

function shutdown() {
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
