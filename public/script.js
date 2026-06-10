// ── STATE ──
const PAGE_SIZE = 10;

let activeContent = 'datacontent';
let currentPage = 0;
let lastQuery = '';
let totalHits = 0;
let isLoading = false;
let activeSearchController = null;
const searchCache = new Map();

// Mapping tab value → nilai konten/jenis di API yang valid
const CONTENT_MAP = {
  'datacontent':  '',
  'publication':  'publication',
  'table':        'table',
  'pressrelease': 'pressrelease',
  'infographic':  'infographic',
  'glosarium':    'glosarium',
};

// ── DOM ELEMENTS CACHE ──
let DOM = {};

// ── POPULATE YEAR FILTERS DYNAMICALLY ──
function populateYearFilters() {
  const container = document.getElementById('yearFilterContainer');
  if (!container) return;
  const currentYear = new Date().getFullYear();
  // Generate options for the current year and 3 years prior (4 years total)
  for (let i = 0; i < 4; i++) {
    const year = currentYear - i;
    const label = document.createElement('label');
    label.className = 'filter-item';
    label.innerHTML = `<input type="radio" name="waktu" value="${year}"> Tahun ${year}`;
    container.appendChild(label);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  // Populate year filter inputs dynamically before caching DOM elements
  populateYearFilters();

  DOM = {
    searchInput:         document.getElementById('searchInputResults'),
    clearSearchBtn:      document.getElementById('clearSearchBtn'),
    searchBtn:           document.getElementById('searchBtn'),
    resultsContainer:    document.getElementById('resultsContainer'),
    searchStats:         document.getElementById('searchStats'),
    paginationContainer: document.getElementById('paginationContainer'),
    rvContent:           document.getElementById('rvContent'),
    alphaInput:          document.getElementById('alphaInput'),
    thresholdInput:      document.getElementById('thresholdInput'),
    sortInput:           document.getElementById('sortInput'),
    bm25FieldInput:      document.getElementById('bm25FieldInput'),
    mfdInput:            document.getElementById('mfdInput'),
    tabs:                document.querySelectorAll('.rv-tab'),
    advToggleBtn:        document.getElementById('advToggleBtn'),
    advPanel:            document.getElementById('advPanel'),
    resetAdvBtn:         document.getElementById('resetAdvBtn'),
    mobileFilterBtn:     document.getElementById('mobileFilterBtn'),
    sidebarFilter:       document.getElementById('sidebarFilter'),
    alphaHint:           document.getElementById('alphaHint'),
    radioWaktu:          document.querySelectorAll('input[name="waktu"]'),
    clearAllFiltersBtn:   document.getElementById('clearAllFiltersBtn'),
    activeFiltersContainer: document.getElementById('activeFiltersContainer')
  };

  // ── EVENT LISTENERS ──
  DOM.searchInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') triggerSearch();
  });

  DOM.searchBtn.addEventListener('click', triggerSearch);

  DOM.clearSearchBtn.addEventListener('click', () => {
    DOM.searchInput.value = '';
    DOM.searchInput.focus();
  });

  DOM.mobileFilterBtn.addEventListener('click', () => {
    DOM.sidebarFilter.classList.toggle('show');
  });

  DOM.advToggleBtn.addEventListener('click', () => {
    DOM.advPanel.classList.toggle('open');
    DOM.advToggleBtn.classList.toggle('open');
  });

  DOM.resetAdvBtn.addEventListener('click', () => {
    DOM.alphaInput.value = '0.6';
    DOM.thresholdInput.value = '0.3';
    updateAdvLabel();
    triggerFilter();
  });

  DOM.alphaInput.addEventListener('change', () => {
    updateAdvLabel();
    triggerFilter();
  });

  DOM.thresholdInput.addEventListener('change', triggerFilter);
  DOM.sortInput.addEventListener('change', triggerFilter);
  DOM.bm25FieldInput.addEventListener('change', triggerFilter);
  DOM.mfdInput.addEventListener('input', debounce(triggerFilter, 400));

  DOM.radioWaktu.forEach(radio => {
    radio.addEventListener('change', triggerFilter);
  });

  // Event listener untuk tombol hapus semua filter
  if (DOM.clearAllFiltersBtn) {
    DOM.clearAllFiltersBtn.addEventListener('click', () => {
      // Reset waktu rilis ke semua waktu
      const allTimeRadio = document.querySelector('input[name="waktu"][value=""]');
      if (allTimeRadio) allTimeRadio.checked = true;

      // Reset MFD
      if (DOM.mfdInput) DOM.mfdInput.value = '';

      // Reset Setelan Lanjutan
      if (DOM.alphaInput) DOM.alphaInput.value = '0.6';
      if (DOM.thresholdInput) DOM.thresholdInput.value = '0.3';
      if (DOM.sortInput) DOM.sortInput.value = 'relevansi';
      if (DOM.bm25FieldInput) DOM.bm25FieldInput.value = 'judul';

      updateAdvLabel();
      triggerFilter();
    });
  }

  // Event delegation untuk menutup/menghapus filter badge
  if (DOM.activeFiltersContainer) {
    DOM.activeFiltersContainer.addEventListener('click', (e) => {
      const badge = e.target.closest('.filter-badge');
      if (badge && (e.target.classList.contains('close-btn') || e.target.closest('.close-btn'))) {
        const filterType = badge.dataset.type;
        clearFilterByType(filterType);
      }
    });
  }

  // Tab click: set activeContent lalu langsung executeSearch (tanpa debounce)
  DOM.tabs.forEach(tab => {
    tab.addEventListener('click', (e) => {
      const targetTab = e.currentTarget;
      DOM.tabs.forEach(t => t.classList.remove('active'));
      targetTab.classList.add('active');
      activeContent = targetTab.dataset.content;
      currentPage = 0;
      const query = DOM.searchInput.value.trim();
      if (query) {
        updateBrowserHistory(true);
        executeSearch(query, 0);
      }
    });
  });

  // Event delegation untuk pagination
  DOM.paginationContainer.addEventListener('click', (e) => {
    const btn = e.target.closest('.page-btn');
    if (btn && !btn.disabled) {
      const pageNum = parseInt(btn.dataset.page, 10);
      if (!isNaN(pageNum)) goToPage(pageNum);
    }
  });

  // Event delegation untuk membuka popup infografis
  DOM.resultsContainer.addEventListener('click', (e) => {
    const card = e.target.closest('.result-item.infographic-card');
    if (card) {
      const titleLink = e.target.closest('.result-title');
      const imgPreview = e.target.closest('.infographic-preview-container');
      
      if (titleLink || imgPreview) {
        e.preventDefault();
        const data = {
          src: card.dataset.url,
          judul: card.dataset.title,
          deskripsi: card.dataset.description,
          tgl: card.dataset.tgl,
          mfd: card.dataset.mfd,
          score: card.dataset.score,
          bpsUrl: card.dataset.bpsUrl
        };
        openInfographicModal(data);
      }
    }
  });

  // Init: baca parameter dari URL dan atur kondisi filter agar persisten saat refresh
  const urlParams = new URLSearchParams(window.location.search);
  const query = urlParams.get('q');
  if (query) {
    DOM.searchInput.value = query;

    // Tab
    const tabParam = urlParams.get('tab');
    if (tabParam && CONTENT_MAP[tabParam] !== undefined) {
      activeContent = tabParam;
      DOM.tabs.forEach(t => {
        if (t.dataset.content === tabParam) {
          t.classList.add('active');
        } else {
          t.classList.remove('active');
        }
      });
    }

    // Waktu
    const waktuParam = urlParams.get('waktu');
    if (waktuParam !== null) {
      const targetRadio = document.querySelector(`input[name="waktu"][value="${waktuParam}"]`);
      if (targetRadio) {
        targetRadio.checked = true;
      }
    }

    // MFD
    const mfdParam = urlParams.get('mfd');
    if (mfdParam !== null && DOM.mfdInput) {
      DOM.mfdInput.value = mfdParam;
    }

    // Sort
    const sortParam = urlParams.get('sort');
    if (sortParam !== null && DOM.sortInput) {
      DOM.sortInput.value = sortParam;
    }

    // BM25 Field
    const bm25Param = urlParams.get('bm25_field');
    if (bm25Param !== null && DOM.bm25FieldInput) {
      DOM.bm25FieldInput.value = bm25Param;
    }

    // Alpha
    const alphaParam = urlParams.get('alpha');
    if (alphaParam !== null && DOM.alphaInput) {
      DOM.alphaInput.value = alphaParam;
      updateAdvLabel();
    }

    // Threshold
    const thresholdParam = urlParams.get('threshold');
    if (thresholdParam !== null && DOM.thresholdInput) {
      DOM.thresholdInput.value = thresholdParam;
    }

    // Page
    const pageParam = parseInt(urlParams.get('page'), 10);
    currentPage = (!isNaN(pageParam) && pageParam > 0) ? pageParam : 0;

    executeSearch(query, currentPage * PAGE_SIZE);
  } else {
    DOM.resultsContainer.innerHTML = '<div style="color:var(--muted); padding:20px 0;">Silakan masukkan kata kunci pencarian.</div>';
  }

  // Handle popstate (tombol Back/Forward browser) untuk menjaga sinkronisasi UI
  window.addEventListener('popstate', (e) => {
    const urlParams = new URLSearchParams(window.location.search);
    const query = urlParams.get('q');
    if (query) {
      DOM.searchInput.value = query;

      // Tab
      const tabParam = urlParams.get('tab') || 'datacontent';
      activeContent = tabParam;
      DOM.tabs.forEach(t => {
        if (t.dataset.content === tabParam) {
          t.classList.add('active');
        } else {
          t.classList.remove('active');
        }
      });

      // Waktu
      const waktuParam = urlParams.get('waktu') || '';
      const targetRadio = document.querySelector(`input[name="waktu"][value="${waktuParam}"]`);
      if (targetRadio) {
        targetRadio.checked = true;
      }

      // MFD
      DOM.mfdInput.value = urlParams.get('mfd') || '';

      // Sort
      DOM.sortInput.value = urlParams.get('sort') || 'relevansi';

      // BM25 Field
      DOM.bm25FieldInput.value = urlParams.get('bm25_field') || 'judul';

      // Alpha
      DOM.alphaInput.value = urlParams.get('alpha') || '0.6';
      updateAdvLabel();

      // Threshold
      DOM.thresholdInput.value = urlParams.get('threshold') || '0.3';

      // Page
      const pageParam = parseInt(urlParams.get('page'), 10);
      currentPage = (!isNaN(pageParam) && pageParam > 0) ? pageParam : 0;

      executeSearch(query, currentPage * PAGE_SIZE);
    } else {
      DOM.searchInput.value = '';
      DOM.resultsContainer.innerHTML = '<div style="color:var(--muted); padding:20px 0;">Silakan masukkan kata kunci pencarian.</div>';
      DOM.searchStats.innerHTML = '';
      DOM.paginationContainer.innerHTML = '';
    }
  });
});

// ── UTILITIES ──
function debounce(func, delay) {
  let timer;
  return function(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => { func.apply(this, args); }, delay);
  };
}

function updateAdvLabel() {
  const alpha = parseFloat(DOM.alphaInput.value) || 0.6;
  if (DOM.alphaHint) {
    const pct = Math.round(alpha * 100);
    DOM.alphaHint.textContent = pct + '% semantik, ' + (100 - pct) + '% kata kunci';
  }
}

function updateBrowserHistory(usePush = true) {
  const query = DOM.searchInput.value.trim();
  if (!query) return;

  const params = new URLSearchParams();
  params.set('q', query);

  if (activeContent !== 'datacontent') {
    params.set('tab', activeContent);
  }

  const waktuRadio = document.querySelector('input[name="waktu"]:checked');
  const waktuVal = waktuRadio ? waktuRadio.value : '';
  if (waktuVal) {
    params.set('waktu', waktuVal);
  }

  const mfd = DOM.mfdInput.value.trim();
  if (mfd) {
    params.set('mfd', mfd);
  }

  const sort = DOM.sortInput.value;
  if (sort && sort !== 'relevansi') {
    params.set('sort', sort);
  }

  const bm25_field = DOM.bm25FieldInput.value;
  if (bm25_field && bm25_field !== 'judul') {
    params.set('bm25_field', bm25_field);
  }

  const alpha = DOM.alphaInput.value;
  if (alpha && alpha !== '0.6') {
    params.set('alpha', alpha);
  }

  const threshold = DOM.thresholdInput.value;
  if (threshold && threshold !== '0.3') {
    params.set('threshold', threshold);
  }

  if (currentPage > 0) {
    params.set('page', currentPage);
  }

  const newUrl = window.location.protocol + '//' + window.location.host + window.location.pathname + '?' + params.toString();
  
  if (usePush) {
    window.history.pushState({ path: newUrl }, '', newUrl);
  } else {
    window.history.replaceState({ path: newUrl }, '', newUrl);
  }
}

function triggerFilter() {
  const query = DOM.searchInput.value.trim();
  if (!query) return;
  currentPage = 0;
  updateBrowserHistory(false);
  executeSearch(query, 0);
}

function triggerSearch() {
  const query = DOM.searchInput.value.trim();
  if (!query) return;
  currentPage = 0;
  lastQuery = query;
  updateBrowserHistory(true);
  executeSearch(query, 0);
}

// ── DATE FILTER ──
function getDateRange() {
  const waktu = document.querySelector('input[name="waktu"]:checked')?.value || '';
  let date_from = null, date_to = null;
  const today = new Date();
  const pad = n => String(n).padStart(2, '0');
  const fmt = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;

  if (waktu === '24jam') {
    const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
    date_from = fmt(yesterday); date_to = fmt(today);
  } else if (/^\d{4}$/.test(waktu)) {
    date_from = `${waktu}-01-01`;
    date_to = `${waktu}-12-31`;
  }
  return { date_from, date_to };
}

// ── FALLBACK IMAGE FOR INFOGRAPHIC ERRORS ──
function handleImageLoadError(imgElement) {
  imgElement.onerror = null; // Prevent infinite loop
  imgElement.src = '/img/bps_icon.png';
  
  imgElement.style.width = '64px';
  imgElement.style.height = '64px';
  imgElement.style.objectFit = 'contain';
  imgElement.style.opacity = '0.35';
  imgElement.style.margin = 'auto';
  
  const container = imgElement.closest('.infographic-preview-container');
  if (container) {
    container.style.backgroundColor = 'var(--paper2)';
  }
}

// ── FALLBACK IMAGE FOR MODAL ERRORS ──
function handleModalImageError(imgElement) {
  imgElement.onerror = null;
  imgElement.src = '/img/bps_icon.png';
  imgElement.style.width = '120px';
  imgElement.style.height = '120px';
  imgElement.style.objectFit = 'contain';
  imgElement.style.opacity = '0.35';
  imgElement.style.margin = 'auto';
  
  const mediaContainer = imgElement.closest('.info-modal-media');
  if (mediaContainer) {
    mediaContainer.style.backgroundColor = 'var(--paper2)';
    mediaContainer.style.display = 'flex';
    mediaContainer.style.alignItems = 'center';
    mediaContainer.style.justifyContent = 'center';
  }
}

// ── OPEN DYNAMIC INFOGRAPHIC MODAL ──
function openInfographicModal(data) {
  // Remove existing modal if any
  const existingModal = document.getElementById('infographicModal');
  if (existingModal) existingModal.remove();

  // Create modal container
  const modal = document.createElement('div');
  modal.id = 'infographicModal';
  modal.className = 'info-modal-overlay';
  
  modal.innerHTML = `
    <div class="info-modal-card">
      <button class="info-modal-close" id="closeModalBtn" aria-label="Tutup">&times;</button>
      <div class="info-modal-content">
        <div class="info-modal-media">
          <img src="/api/image-proxy?url=${encodeURIComponent(data.src)}&w=800" alt="${data.judul}" onerror="handleModalImageError(this)">
        </div>
        <div class="info-modal-info">
          <div>
            <span class="info-modal-badge">INFOGRAFIS</span>
            <h2 class="info-modal-title">${data.judul}</h2>
            ${data.deskripsi ? `<p class="info-modal-desc">${data.deskripsi}</p>` : '<p class="info-modal-desc" style="color:var(--muted); font-style:italic;">Tidak ada deskripsi tambahan.</p>'}
          </div>
          <div class="info-modal-footer">
            <div class="info-modal-meta">
              <span class="sim-score">${data.score} Skor</span>
              ${data.tgl ? `<span>${data.tgl.substring(0, 10)}</span>` : ''}
              ${data.mfd ? `<span>MFD: ${data.mfd}</span>` : ''}
            </div>
            <div class="info-modal-actions">
              <a href="${data.src}" download target="_blank" class="info-btn-download">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right:8px;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                Unduh Gambar
              </a>
              <a href="/api/image-proxy?url=${encodeURIComponent(data.src)}" target="_blank" rel="noopener noreferrer" class="info-link-tab">
                Buka Gambar Penuh &nearr;
              </a>
              ${data.bpsUrl ? `
              <a href="${data.bpsUrl}" target="_blank" rel="noopener noreferrer" class="info-link-tab" style="margin-left: 8px;">
                Buka Galeri ${escapeHTML(getMfdName(data.mfd))} &nearr;
              </a>
              ` : ''}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  
  // Force reflow for CSS transition
  setTimeout(() => {
    modal.classList.add('active');
  }, 10);

  // Add scroll lock to body
  document.body.style.overflow = 'hidden';

  // Event listener to close
  const closeModal = () => {
    modal.classList.remove('active');
    document.body.style.overflow = '';
    setTimeout(() => {
      modal.remove();
    }, 300);
  };

  modal.querySelector('#closeModalBtn').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  
  // Esc key press handler
  const handleEsc = (e) => {
    if (e.key === 'Escape') {
      closeModal();
      document.removeEventListener('keydown', handleEsc);
    }
  };
  document.addEventListener('keydown', handleEsc);
}

// ── ICON PER KONTEN ──
function iconForKonten(konten, jenis) {
  const icons = {
    table:        `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg>`,
    publication:  `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
    pressrelease: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`,
    infographic:  `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2"><rect x="2" y="3" width="4" height="18"/><rect x="10" y="8" width="4" height="13"/><rect x="18" y="13" width="4" height="8"/></svg>`,
    glosarium:    `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
    news:         `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2"><path d="M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z"/><line x1="16" y1="3" x2="8" y2="3"/></svg>`,
  };
  return icons[konten] || icons[jenis] || icons['table'];
}

// ── LABEL PER KONTEN ──
function labelForKonten(konten, jenis) {
  const map = {
    table:        'Tabel Data',
    publication:  'Publikasi',
    pressrelease: 'Berita Resmi Statistik',
    infographic:  'Infografis',
    glosarium:    'Glosarium',
    news:         'Berita',
    microdata:    'Mikrodata',
    metadata:     'Metadata',
    kbli2020:     'KBLI 2020',
    kbki2015:     'KBKI 2015'
  };
  return map[konten] || map[jenis] || konten || '-';
}

// ── HTML ESCAPING FOR XSS PREVENTION ──
function escapeHTML(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ── HIGHLIGHT ──
function highlight(text, query) {
  if (!text) return '';
  const escaped = escapeHTML(text);
  if (!query) return escaped;
  const words = query.trim().split(/\s+/).filter(w => w.length > 2);
  let result = escaped;
  words.forEach(word => {
    const escapedWord = escapeHTML(word);
    if (!escapedWord) return;
    const re = new RegExp(`(${escapedWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
    result = result.replace(re, '<strong>$1</strong>');
  });
  return result;
}

// ── RENDER SKELETON ──
function renderSkeleton() {
  const isInfographicTab = (activeContent === 'infographic');
  if (isInfographicTab) {
    return `
      <div class="skeleton-item" style="display:grid; grid-template-columns:140px minmax(0, 1fr); gap:20px; border:1px solid var(--border); border-radius:12px; padding:16px; margin-bottom:24px;">
        <div class="skeleton" style="width:140px; height:140px; border-radius:8px;"></div>
        <div style="display:flex; flex-direction:column; justify-content:space-between; min-width:0;">
          <div style="display:flex; flex-direction:column; gap:8px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <div class="skeleton" style="width:24px; height:24px; border-radius:50%; flex-shrink:0;"></div>
              <div class="skeleton" style="width:120px; height:14px;"></div>
            </div>
            <div class="skeleton" style="width:85%; height:26px; margin:4px 0;"></div>
            <div class="skeleton" style="width:100%; height:14px;"></div>
          </div>
          <div style="display:flex; gap:12px; align-items:center; margin-top:12px; flex-wrap:wrap;">
            <div class="skeleton" style="width:70px; height:16px; border-radius:4px;"></div>
            <div class="skeleton" style="width:80px; height:16px; border-radius:4px;"></div>
            <div class="skeleton" style="width:60px; height:14px;"></div>
          </div>
        </div>
      </div>`.repeat(5);
  }
  
  return `
    <div class="skeleton-item" style="display:flex; flex-direction:column; gap:8px; margin-bottom:32px;">
      <div style="display:flex; align-items:center; gap:8px;">
        <div class="skeleton" style="width:24px; height:24px; border-radius:50%; flex-shrink:0;"></div>
        <div class="skeleton" style="width:120px; height:14px;"></div>
      </div>
      <div class="skeleton" style="width:80%; height:26px; margin:4px 0;"></div>
      <div class="skeleton" style="width:100%; height:14px;"></div>
      <div class="skeleton" style="width:90%; height:14px;"></div>
      <div style="display:flex; gap:12px; align-items:center; margin-top:8px; flex-wrap:wrap;">
        <div class="skeleton" style="width:70px; height:16px; border-radius:4px;"></div>
        <div class="skeleton" style="width:80px; height:16px; border-radius:4px;"></div>
        <div class="skeleton" style="width:60px; height:14px;"></div>
      </div>
    </div>`.repeat(5);
}

const MFD_DOMAINS = {
  '0000': 'www.bps.go.id',
  '6400': 'kaltim.bps.go.id',
  '6401': 'paserkab.bps.go.id',
  '6402': 'kutaikartanegarakab.bps.go.id',
  '6403': 'beraukab.bps.go.id',
  '6404': 'kutaibaratkab.bps.go.id',
  '6405': 'kutaitimurkab.bps.go.id',
  '6406': 'mahakamulukab.bps.go.id',
  '6409': 'ppukab.bps.go.id',
  '6471': 'balikpapankot.bps.go.id',
  '6472': 'samarindakot.bps.go.id',
  '6474': 'bontangkot.bps.go.id'
};

const MFD_NAMES = {
  '0000': 'BPS RI',
  '6400': 'BPS Provinsi Kaltim',
  '6401': 'BPS Kabupaten Paser',
  '6402': 'BPS Kabupaten Kutai Kartanegara',
  '6403': 'BPS Kabupaten Berau',
  '6404': 'BPS Kabupaten Kutai Barat',
  '6405': 'BPS Kabupaten Kutai Timur',
  '6406': 'BPS Kabupaten Mahakam Ulu',
  '6409': 'BPS Kabupaten Penajam Paser Utara',
  '6471': 'BPS Kota Balikpapan',
  '6472': 'BPS Kota Samarinda',
  '6474': 'BPS Kota Bontang'
};

function getMfdName(mfd) {
  return MFD_NAMES[mfd] || 'BPS';
}

function getBpsPageUrl(hit) {
  const src = hit._source || {};
  const mfd = src.mfd || '';
  const jenis = src.jenis || '';
  const konten = src.konten || '';
  const judul = src.judul || '';
  const url = src.url || '#';

  const domain = MFD_DOMAINS[mfd] || 'kaltim.bps.go.id';

  // Ekstrak ID konten asli dari bagian akhir hit._id (format: type_mfd_originalId)
  const idParts = hit._id ? hit._id.split('_') : [];
  const originalId = idParts.length > 0 ? idParts[idParts.length - 1] : '';

  if (jenis === 'infographic' || konten === 'infografis') {
    return `https://${domain}/id/infografis`;
  }

  if (originalId) {
    // Ekstrak path tanggal YYYY/MM/DD
    const tgl = src.tgl_rilis || src.last_update || '';
    let datePath = '2020/01/01'; // Default fallback jika tanggal kosong/tidak sesuai
    if (tgl) {
      const match = tgl.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (match) {
        datePath = `${match[1]}/${match[2]}/${match[3]}`;
      }
    }

    if (jenis === 'publication' || konten === 'publikasi') {
      return `https://${domain}/id/publication/${datePath}/${originalId}/`;
    }
    if (jenis === 'news' || konten === 'berita') {
      return `https://${domain}/id/news/${datePath}/${originalId}/`;
    }
    if (jenis === 'pressrelease' || konten === 'brs' || jenis === 'pressrelease') {
      return `https://${domain}/id/pressrelease/${datePath}/${originalId}/`;
    }
    if (jenis === 'statictable' || konten === 'tabel' || jenis === 'table' || jenis === 'statictable') {
      try {
        const base64Id = btoa(originalId + '#1');
        const slug = judul.toString().toLowerCase().trim()
          .replace(/[^a-z0-9\s-]/g, '')     // Hapus karakter non-alphanumeric (kecuali spasi/tanda hubung)
          .replace(/\s+/g, '-')             // Ubah spasi jadi tanda hubung
          .replace(/-+/g, '-')              // Gabungkan tanda hubung ganda
          .replace(/^-+|-+$/g, '');         // Potong tanda hubung di awal/akhir
        return `https://${domain}/statistics-table/1/${base64Id}/${slug}.html`;
      } catch (e) {
        console.error('Gagal melakukan encoding Base64 untuk tabel:', e);
      }
    }
  }

  // Fallback ke URL bawaan jika gagal merekonstruksi
  return url;
}

// ── RENDER HASIL ──
function renderHits(hits, query) {
  if (!hits || hits.length === 0) return '';
  return hits.map(hit => {
    const src          = hit._source || {};
    const judul        = src.judul || '(Tanpa Judul)';
    const deskripsi    = src.deskripsi || '';
    const url          = src.url || '#';
    const konten       = src.konten || '';
    const jenis        = src.jenis || '';
    const tgl          = src.tgl_rilis || src.last_update || '';
    const score        = hit._score ? hit._score.toFixed(4) : '-';
    const mfd          = src.mfd || '';

    const icon       = iconForKonten(konten, jenis);
    const label      = labelForKonten(konten, jenis);
    const urlDisplay = url !== '#'
      ? url.replace(/^https?:\/\//, '').split('/').slice(0, 3).join('/') + '/…'
      : 'bps.go.id';

    const snippet = highlight(deskripsi.substring(0, 200) + (deskripsi.length > 200 ? '…' : ''), query);
    const judulHL = highlight(judul, query);

    const safeUrl = (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/')) 
      ? escapeHTML(url) 
      : '#';

    const bpsPageUrl = getBpsPageUrl(hit);

    // Deteksi jika tipe konten adalah infografis untuk merender tampilan kartu gambar
    if (jenis === 'infographic' || konten === 'infografis') {
      return `
        <div class="result-item infographic-card"
             data-url="${safeUrl}"
             data-bps-url="${escapeHTML(bpsPageUrl)}"
             data-title="${escapeHTML(judul)}"
             data-description="${escapeHTML(deskripsi)}"
             data-tgl="${escapeHTML(tgl)}"
             data-mfd="${escapeHTML(mfd)}"
             data-score="${escapeHTML(score)}">
          <div class="infographic-preview-container" style="cursor: pointer;">
            <img src="/api/image-proxy?url=${encodeURIComponent(safeUrl)}&w=350" alt="${escapeHTML(judul)}" 
                 onerror="handleImageLoadError(this)" 
                 loading="lazy">
          </div>
          <div class="infographic-details">
            <div>
              <a href="${escapeHTML(bpsPageUrl)}" target="_blank" rel="noopener noreferrer" class="result-breadcrumb" style="text-decoration: none;">
                <div class="icon-box">${icon}</div>
                <span class="url">${escapeHTML(urlDisplay)}</span>
              </a>
              <a href="${safeUrl}" class="result-title">${judulHL}</a>
              ${deskripsi ? `<div class="result-snippet">${snippet}</div>` : ''}
            </div>
            <div class="result-meta" style="margin-top: 12px;">
              <span class="sim-score">${escapeHTML(score)} Skor</span>
              <span class="konten-badge">${escapeHTML(label)}</span>
              ${tgl ? `<span>${escapeHTML(tgl.substring(0, 10))}</span>` : ''}
              ${mfd ? `<span>MFD: ${escapeHTML(mfd)}</span>` : ''}
            </div>
          </div>
        </div>`;
    }

    // Tampilan standar untuk tipe lainnya (tabel, publikasi, glosarium, brs)
    return `
      <div class="result-item">
        <a href="${escapeHTML(bpsPageUrl)}" target="_blank" rel="noopener noreferrer" class="result-breadcrumb" style="text-decoration: none;">
          <div class="icon-box">${icon}</div>
          <span class="url">${escapeHTML(urlDisplay)}</span>
        </a>
        <a href="${escapeHTML(bpsPageUrl)}" target="_blank" rel="noopener noreferrer" class="result-title">${judulHL}</a>
        ${deskripsi ? `<div class="result-snippet">${snippet}</div>` : ''}
        <div class="result-meta">
          <span class="sim-score">${escapeHTML(score)} Skor</span>
          <span class="konten-badge">${escapeHTML(label)}</span>
          ${tgl ? `<span>${escapeHTML(tgl.substring(0, 10))}</span>` : ''}
          ${mfd ? `<span>MFD: ${escapeHTML(mfd)}</span>` : ''}
        </div>
      </div>`;

  }).join('');
}

// ── RENDER PAGINATION ──
function renderPagination(total, currentFrom, size) {
  const totalPages     = Math.min(Math.ceil(total / size), 100);
  const currentPageNum = Math.floor(currentFrom / size);
  if (totalPages <= 1) return '';

  let html = '<div class="pagination">';
  html += `<button class="page-btn" data-page="${currentPageNum - 1}" ${currentPageNum === 0 ? 'disabled' : ''}>‹</button>`;

  const start = Math.max(0, currentPageNum - 2);
  const end   = Math.min(totalPages - 1, currentPageNum + 2);

  if (start > 0) html += `<button class="page-btn" data-page="0">1</button>${start > 1 ? '<span style="padding:0 4px;color:var(--muted)">…</span>' : ''}`;

  for (let i = start; i <= end; i++) {
    html += `<button class="page-btn ${i === currentPageNum ? 'active' : ''}" data-page="${i}">${i + 1}</button>`;
  }

  if (end < totalPages - 1) html += `${end < totalPages - 2 ? '<span style="padding:0 4px;color:var(--muted)">…</span>' : ''}<button class="page-btn" data-page="${totalPages - 1}">${totalPages}</button>`;

  html += `<button class="page-btn" data-page="${currentPageNum + 1}" ${currentPageNum >= totalPages - 1 ? 'disabled' : ''}>›</button>`;
  html += '</div>';
  return html;
}

function goToPage(pageNum) {
  const query = DOM.searchInput.value.trim();
  if (!query) return;
  currentPage = pageNum;
  const fromOffset = pageNum * PAGE_SIZE;
  updateBrowserHistory(false);
  executeSearch(query, fromOffset);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ── RENDER ACTIVE FILTER BADGES ──
function renderActiveFilters() {
  const container = DOM.activeFiltersContainer;
  const clearBtn = DOM.clearAllFiltersBtn;
  if (!container || !clearBtn) return;

  container.innerHTML = '';
  let activeFiltersCount = 0;

  // 1. Waktu Rilis Filter
  const waktuRadio = document.querySelector('input[name="waktu"]:checked');
  const waktuVal = waktuRadio ? waktuRadio.value : '';
  
  // Highlight active radio labels in sidebar
  document.querySelectorAll('input[name="waktu"]').forEach(radio => {
    const label = radio.closest('.filter-item');
    if (label) {
      if (radio.checked && radio.value !== '') {
        label.classList.add('item-active');
      } else {
        label.classList.remove('item-active');
      }
    }
  });

  if (waktuVal) {
    activeFiltersCount++;
    let labelText = waktuVal === '24jam' ? '24 Jam Terakhir' : `Tahun ${waktuVal}`;
    container.innerHTML += `
      <div class="filter-badge" data-type="waktu">
        <span class="badge-text">Waktu: ${labelText}</span> <span class="close-btn">✕</span>
      </div>`;
  }

  // 2. MFD Filter
  const mfdVal = DOM.mfdInput ? DOM.mfdInput.value.trim() : '';
  if (mfdVal) {
    activeFiltersCount++;
    container.innerHTML += `
      <div class="filter-badge" data-type="mfd">
        <span class="badge-text">MFD: ${escapeHTML(mfdVal)}</span> <span class="close-btn">✕</span>
      </div>`;
  }

  // 3. Alpha Filter (Non-default 0.6)
  const alphaVal = DOM.alphaInput ? parseFloat(DOM.alphaInput.value) : 0.6;
  if (alphaVal !== 0.6) {
    activeFiltersCount++;
    container.innerHTML += `
      <div class="filter-badge" data-type="alpha">
        <span class="badge-text">Alpha: ${alphaVal}</span> <span class="close-btn">✕</span>
      </div>`;
  }

  // 4. Threshold Filter (Non-default 0.3)
  const thresholdVal = DOM.thresholdInput ? parseFloat(DOM.thresholdInput.value) : 0.3;
  if (thresholdVal !== 0.3) {
    activeFiltersCount++;
    container.innerHTML += `
      <div class="filter-badge" data-type="threshold">
        <span class="badge-text">Threshold: ${thresholdVal}</span> <span class="close-btn">✕</span>
      </div>`;
  }

  // 5. Sort Filter (Non-default 'relevansi')
  const sortVal = DOM.sortInput ? DOM.sortInput.value : 'relevansi';
  if (sortVal !== 'relevansi') {
    activeFiltersCount++;
    const labelText = sortVal === 'tanggal' ? 'Terbaru' : sortVal;
    container.innerHTML += `
      <div class="filter-badge" data-type="sort">
        <span class="badge-text">Urutan: ${escapeHTML(labelText)}</span> <span class="close-btn">✕</span>
      </div>`;
  }

  // 6. BM25 Field Filter (Non-default 'judul')
  const bm25Val = DOM.bm25FieldInput ? DOM.bm25FieldInput.value : 'judul';
  if (bm25Val !== 'judul') {
    activeFiltersCount++;
    container.innerHTML += `
      <div class="filter-badge" data-type="bm25">
        <span class="badge-text">Pencarian: Judul+Deskripsi</span> <span class="close-btn">✕</span>
      </div>`;
  }

  // Show/Hide Clear All button
  if (activeFiltersCount > 0) {
    clearBtn.style.display = 'flex';
  } else {
    clearBtn.style.display = 'none';
  }
}

// ── CLEAR SINGLE FILTER BY TYPE ──
function clearFilterByType(type) {
  if (type === 'waktu') {
    const allTimeRadio = document.querySelector('input[name="waktu"][value=""]');
    if (allTimeRadio) allTimeRadio.checked = true;
  } else if (type === 'mfd') {
    if (DOM.mfdInput) DOM.mfdInput.value = '';
  } else if (type === 'alpha') {
    if (DOM.alphaInput) DOM.alphaInput.value = '0.6';
    updateAdvLabel();
  } else if (type === 'threshold') {
    if (DOM.thresholdInput) DOM.thresholdInput.value = '0.3';
  } else if (type === 'sort') {
    if (DOM.sortInput) DOM.sortInput.value = 'relevansi';
  } else if (type === 'bm25') {
    if (DOM.bm25FieldInput) DOM.bm25FieldInput.value = 'judul';
  }
  triggerFilter();
}

// ── EKSEKUSI PENCARIAN ──
async function executeSearch(query, fromOffset = 0) {
  // Batalkan request sebelumnya jika ada yang sedang berjalan
  if (activeSearchController) {
    activeSearchController.abort();
  }
  const controller = new AbortController();
  activeSearchController = controller;
  isLoading = true;
  lastQuery = query;

  DOM.rvContent.style.opacity = '0.6';
  DOM.resultsContainer.innerHTML = renderSkeleton();
  DOM.searchStats.innerHTML = '<span style="color:var(--muted);">Melakukan pencarian semantik…</span>';
  DOM.paginationContainer.innerHTML = '';

  const { date_from, date_to } = getDateRange();
  const alpha      = parseFloat(DOM.alphaInput.value) || 0.6;
  const threshold  = parseFloat(DOM.thresholdInput.value) || 0.3;
  const sort       = DOM.sortInput.value || 'relevansi';
  const bm25_field = DOM.bm25FieldInput.value || 'judul';
  const mfd        = DOM.mfdInput.value.trim() || '';

  const params = new URLSearchParams({
    keyword:   query,
    threshold: threshold,
    alpha:     alpha,
    fuzzy:     0,
    size:      PAGE_SIZE,
    from:      fromOffset,
    sort:      sort,
    content: (() => {
      const mapped = CONTENT_MAP[activeContent];
      if (!mapped || mapped === '') return '';
      return Array.isArray(mapped) ? mapped.join(',') : mapped;
    })(),
    operator:   'OR',
    bm25_field: bm25_field,
  });

  if (mfd && /^\d{4}$/.test(mfd)) params.append('mfd', mfd);
  if (date_from) params.append('date_from', date_from);
  if (date_to)   params.append('date_to', date_to);

  const cacheKey = params.toString();

  // ── MEMORY CACHE HIT CHECK ──
  if (searchCache.has(cacheKey)) {
    const data = searchCache.get(cacheKey);
    const hits = data?.hits?.hits || [];
    totalHits = data?.hits?.total?.value ?? hits.length;
    const tookMs = data?.took ?? 0;

    DOM.searchStats.innerHTML = 'Sekitar <strong>' + totalHits.toLocaleString('id-ID') + '</strong> hasil (dari cache, indeks: ' + (tookMs * 1000).toFixed(0) + ' ms)';

    if (hits.length === 0) {
      DOM.resultsContainer.innerHTML =
        '<div style="margin-top:20px;font-size:15px;color:var(--ink);">Pencarian <strong style="word-break:break-word;overflow-wrap:anywhere;">"' + escapeHTML(query) + '"</strong> tidak menemukan hasil.<br><span style="color:var(--muted);font-size:14px;">Saran: Coba ubah tab, hapus filter waktu, atau turunkan threshold.</span></div>';
    } else {
      DOM.resultsContainer.innerHTML    = renderHits(hits, query);
      DOM.paginationContainer.innerHTML = renderPagination(totalHits, fromOffset, PAGE_SIZE);
    }

    DOM.rvContent.style.opacity = '1';
    isLoading = false;
    renderActiveFilters();
    return;
  }

  // Request ke proxy Node.js — API key aman di server, tidak terekspos di browser
  const url = `/api/search?${cacheKey}`;

  try {
    const startTime = performance.now();

    const res = await fetch(url, { 
      method: 'GET',
      signal: controller.signal
    });

    const elapsed = ((performance.now() - startTime) / 1000).toFixed(2);

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error('HTTP ' + res.status + ': ' + errBody);
    }

    const data   = await res.json();
    const hits   = data?.hits?.hits || [];
    totalHits    = data?.hits?.total?.value ?? hits.length;
    const tookMs = data?.took ?? 0;

    // Hanya simpan ke cache dan tampilkan jika request ini masih yang terbaru
    if (activeSearchController === controller) {
      // Batasi ukuran cache (maksimal 50 entri)
      if (searchCache.size > 50) {
        const firstKey = searchCache.keys().next().value;
        searchCache.delete(firstKey);
      }
      searchCache.set(cacheKey, data);

      DOM.searchStats.innerHTML = 'Sekitar <strong>' + totalHits.toLocaleString('id-ID') + '</strong> hasil (' + elapsed + ' detik, indeks: ' + (tookMs * 1000).toFixed(0) + ' ms)';

      if (hits.length === 0) {
        DOM.resultsContainer.innerHTML =
          '<div style="margin-top:20px;font-size:15px;color:var(--ink);">Pencarian <strong style="word-break:break-word;overflow-wrap:anywhere;">"' + escapeHTML(query) + '"</strong> tidak menemukan hasil.<br><span style="color:var(--muted);font-size:14px;">Saran: Coba ubah tab, hapus filter waktu, atau turunkan threshold.</span></div>';
      } else {
        DOM.resultsContainer.innerHTML    = renderHits(hits, query);
        DOM.paginationContainer.innerHTML = renderPagination(totalHits, fromOffset, PAGE_SIZE);
      }
      renderActiveFilters();
    }

  } catch (err) {
    if (err.name === 'AbortError') {
      return; // Abaikan error abort karena pencarian baru telah berjalan
    }
    console.error('API Error:', err);
    DOM.searchStats.innerHTML = '';
    DOM.resultsContainer.innerHTML =
      '<div class="api-error"><strong>⚠️ Gagal menghubungi API</strong><br>' + err.message + '</div>';

  } finally {
    // Hanya reset loading state jika request ini adalah yang terbaru
    if (activeSearchController === controller) {
      DOM.rvContent.style.opacity = '1';
      isLoading = false;
    }
  }
}