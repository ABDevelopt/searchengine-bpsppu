document.addEventListener('DOMContentLoaded', () => {
  // DOM Caching - menyimpan referensi elemen beranda
  const searchInputHome = document.getElementById('searchInputHome');
  const suggestRow = document.querySelector('.suggest-row');

  // Event Listener untuk tombol Enter di kolom input
  if (searchInputHome) {
    searchInputHome.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        executeSearch(searchInputHome.value);
      }
    });
  }

  // Event Delegation untuk Chip Saran Pertanyaan (Lebih hemat memori)
  if (suggestRow) {
    suggestRow.addEventListener('click', (e) => {
      // Memastikan yang diklik adalah elemen dengan class 's-chip'
      if (e.target.classList.contains('s-chip')) {
        executeSearch(e.target.textContent.trim());
      }
    });
  }
});

// Fungsi Eksekusi Pencarian & Redireksi
function executeSearch(query) {
  if (!query || !query.trim()) return;
  
  // Mengarahkan ke halaman search.html dengan membawa parameter 'q' dari root url aplikasi
  window.location.href = '/search.html?q=' + encodeURIComponent(query.trim());
}