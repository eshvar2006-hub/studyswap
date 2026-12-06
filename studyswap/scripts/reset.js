'use strict';
const path = require('node:path');
const { openDb, resetDb } = require('../src/db');
const file = process.env.STUDYSWAP_DB || path.join(__dirname, '..', 'data', 'studyswap.db');
const db = openDb(file);
resetDb(db);
const n = db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
console.log(`Reset complete: ${n} seed sessions restored, 0 bookings (${file})`);
db.close();
