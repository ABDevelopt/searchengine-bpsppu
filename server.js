require('dns').setDefaultResultOrder('ipv4first');
require('dotenv').config();
const express = require('express');
const path    = require('path');
const https   = require('https');
const http    = require('http');
const axios   = require('axios');

// Agent untuk memaksa koneksi IPv4 pada Axios
const httpAgent = new http.Agent({ family: 4 });
const httpsAgent = new https.Agent({ family: 4 });

const app  = express();
const PORT = process.env.PORT || 3000;

// Menyajikan file statis tanpa ekstensi .html
app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  setHeaders: (res, filePath) => {
    // Jika file HTML, jangan simpan di cache agar referensi asset cache-busting selalu ter-update
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    } else if (filePath.endsWith('.js') || filePath.endsWith('.css') || filePath.match(/\.(png|jpe?g|gif|svg|ico|woff2?)$/)) {
      // Jika berkas statis (JS, CSS, gambar, ikon, font), simpan di cache browser selama 1 tahun (max-age=31536000)
      // Karena kita menggunakan parameter versi (?v=...), taktik ini 100% aman dan menaikkan performa loading
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  }
}));

// Route eksplisit: /search → search.html
app.get('/search', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.sendFile(path.join(__dirname, 'public', 'search.html'));
});

// Redirect: /search.html → /search
app.get('/search.html', (req, res) => {
  const qs = req.query && Object.keys(req.query).length
    ? '?' + new URLSearchParams(req.query).toString()
    : '';
  res.redirect(301, '/search' + qs);
});

// ── API PROXY ──
app.get('/api/search', async (req, res) => {
  const apiBaseUrl = process.env.API_BASE_URL;
  const apiKey     = process.env.API_KEY;

  if (!apiBaseUrl || !apiKey) {
    return res.status(500).json({
      error:  'Konfigurasi server tidak lengkap',
      detail: 'API_BASE_URL atau API_KEY tidak ditemukan'
    });
  }

  const queryParams = new URLSearchParams(req.query).toString();
  const targetUrl   = `${apiBaseUrl}/semantic-search/?${queryParams}`;

  console.log('→ Proxying ke:', targetUrl);

  try {
    const response = await axios.get(targetUrl, {
      headers: {
        'X-API-Key': apiKey,
        'Content-Type': 'application/json'
      },
      timeout: 15000,
      httpAgent: httpAgent,
      httpsAgent: httpsAgent
    });

    console.log('← Status:', response.status);
    res.json(response.data);

  } catch (error) {
    console.error('Error proxying:', error.message);
    if (error.response) {
      console.log('← Status:', error.response.status);
      res.status(error.response.status).send(error.response.data);
    } else {
      res.status(500).json({
        error:  'Terjadi kesalahan internal pada server',
        detail: error.message
      });
    }
  }
});

// Route fallback → index.html
app.use((req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server berjalan aman di http://localhost:${PORT}`);
  console.log('API_BASE_URL :', process.env.API_BASE_URL || '(tidak ditemukan)');
  console.log('API_KEY      :', process.env.API_KEY ? '✓ tersedia' : '✗ KOSONG');
});