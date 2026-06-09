// test-connection.js — Pengujian koneksi Node.js ke API
// Jalankan: node test-connection.js

require('dns').setDefaultResultOrder('ipv4first');
require('dotenv').config();
const https = require('https');
const dns   = require('dns');

// Gunakan konfigurasi dari .env jika ada, jika tidak gunakan fallback
const envUrl = process.env.API_BASE_URL || 'https://es.cctvppu.my.id/yahya';
const parsedUrl = new URL(envUrl);

const HOST    = parsedUrl.hostname;
const BASE_PATH = parsedUrl.pathname.replace(/\/$/, '');
const PATH    = `${BASE_PATH}/semantic-search/?keyword=test&threshold=0.3&alpha=0.6&fuzzy=0&size=3&from=0&sort=relevansi&operator=OR&bm25_field=judul`;
const API_KEY = process.env.API_KEY || 'bcaba9wf4389fndi9j0998hd3hwh898aos8h129e230';

console.log('=== TEST KONEKSI NODE.JS → API ===');
console.log('Node.js versi :', process.version);
console.log('Target        :', `https://${HOST}${PATH}`);
console.log('');

// ── 1. Resolusi DNS ──
console.log('[1] Resolusi DNS...');
dns.resolve4(HOST, (err, ipv4) => {
  console.log('    IPv4 :', err ? 'GAGAL — ' + err.message : ipv4);
});
dns.resolve6(HOST, (err, ipv6) => {
  console.log('    IPv6 :', err ? 'tidak ada / GAGAL' : ipv6);
});

// ── 2. Test via native https (HTTP/1.1) ──
console.log('');
console.log('[2] Test via https module (HTTP/1.1)...');
const req = https.request(
  {
    hostname: HOST,
    path:     PATH,
    method:   'GET',
    headers:  { 'X-API-Key': API_KEY },
    timeout:  10000,
    family:   4, // paksa IPv4
  },
  (res) => {
    let body = '';
    res.on('data', chunk => body += chunk);
    res.on('end', () => {
      console.log('    STATUS :', res.statusCode);
      console.log('    BODY   :', body.substring(0, 120) + '...');
      console.log('');
      testFetch(); // lanjut ke test berikutnya
    });
  }
);
req.on('timeout', () => { req.destroy(); console.log('    TIMEOUT — koneksi tidak merespons dalam 10 detik'); testFetch(); });
req.on('error',   (e) => { console.log('    ERROR  :', e.message); console.log(''); testFetch(); });
req.end();

// ── 3. Test via fetch (HTTP/2) ──
function testFetch() {
  console.log('[3] Test via fetch (HTTP/2)...');
  const start = Date.now();
  fetch(`https://${HOST}${PATH}`, {
    method:  'GET',
    mode:    'cors',
    headers: { 'X-API-Key': API_KEY },
    signal:  AbortSignal.timeout(10000),
  })
    .then(async res => {
      const elapsed = ((Date.now() - start) / 1000).toFixed(2);
      const text = await res.text();
      console.log('    STATUS  :', res.status);
      console.log('    ELAPSED :', elapsed + ' detik');
      console.log('    BODY    :', text.substring(0, 120) + '...');
      console.log('');
      console.log('✅ SEMUA TEST SELESAI — koneksi berhasil');
    })
    .catch(err => {
      console.log('    ERROR   :', err.message);
      if (err.cause) console.log('    CAUSE   :', err.cause);
      console.log('');
      console.log('❌ FETCH GAGAL — lihat error di atas');
    });
}