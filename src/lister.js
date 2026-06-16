// --- DOM ELEMENTS ---
const listerIdInput = document.getElementById('lister-id-input');
const btnStartListerScan = document.getElementById('btn-start-lister-scan');
const listerProgressCard = document.getElementById('lister-progress-card');
const listerProgressStatus = document.getElementById('lister-progress-status');
const listerProgressDetail = document.getElementById('lister-progress-detail');
const btnCancelListerScan = document.getElementById('btn-cancel-lister-scan');
const listerOverallBar = document.getElementById('lister-overall-bar');
const listerFilesCount = document.getElementById('lister-files-count');
const listerStatusText = document.getElementById('lister-status-text');

// Nav tabs control access
const navConnect = document.querySelector('[data-tab="connect"]');
const navExplorer = document.querySelector('[data-tab="explorer"]');
const navDownloads = document.querySelector('[data-tab="downloads"]');
const navSettings = document.querySelector('[data-tab="settings"]');
const navLister = document.querySelector('[data-tab="lister"]');

// --- EXPORTED FUNCTIONS ---

export function initListerController(onNavigateTabCallback) {
  // Start scan click handler
  btnStartListerScan.addEventListener('click', async () => {
    const value = listerIdInput.value.trim();
    // Default empty to 'root' (My Drive)
    const targetId = value === '' ? 'root' : value;
    
    btnStartListerScan.disabled = true;
    
    try {
      await window.api.startListerScan(targetId);
    } catch (err) {
      console.error('Scan trigger failed:', err);
      alert('Failed to start scan: ' + err.message);
      resetListerUI();
    }
  });

  // Cancel click handler
  btnCancelListerScan.addEventListener('click', async () => {
    if (confirm('Are you sure you want to cancel the active metadata scan?')) {
      btnCancelListerScan.disabled = true;
      btnCancelListerScan.innerText = 'Cancelling...';
      await window.api.cancelListerScan();
    }
  });

  // 1. Scan Started
  window.api.onListerStarted(() => {
    listerProgressCard.classList.remove('hidden');
    listerProgressStatus.innerText = 'Initializing scan...';
    listerProgressDetail.innerText = 'Connecting to Google Drive API';
    
    listerOverallBar.style.width = '0%';
    listerFilesCount.innerText = '0 items found';
    listerStatusText.innerText = 'Scanning...';
    
    btnCancelListerScan.disabled = false;
    btnCancelListerScan.innerText = 'Cancel Scan';
    
    setNavigationLocked(true);
  });

  // 2. Scan Progress
  window.api.onListerProgress((stats) => {
    listerFilesCount.innerText = `${stats.itemsCount} item${stats.itemsCount !== 1 ? 's' : ''} found`;
    listerProgressStatus.innerText = 'Scanning Metadata...';
    listerProgressDetail.innerText = `Crawled ${stats.foldersScanned} folder${stats.foldersScanned !== 1 ? 's' : ''}`;
    
    // Animate/pulse the progress bar to show activity (e.g. 50% width during run)
    listerOverallBar.style.width = '50%';
  });

  // 3. Saving CSV
  window.api.onListerSaving(() => {
    listerProgressStatus.innerText = 'Saving CSV...';
    listerProgressDetail.innerText = 'Waiting for user to select file path';
    listerOverallBar.style.width = '90%';
  });

  // 4. Scan Success
  window.api.onListerSuccess((filePath) => {
    listerProgressStatus.innerHTML = `<span style="color: var(--color-success)">Export Completed Successfully!</span>`;
    listerProgressDetail.innerText = `Saved to: ${filePath}`;
    listerOverallBar.style.width = '100%';
    btnCancelListerScan.disabled = true;
    setNavigationLocked(false);
    btnStartListerScan.disabled = false;
  });

  // 5. Scan Cancelled
  window.api.onListerCancelled(() => {
    listerProgressStatus.innerHTML = `<span style="color: var(--color-error)">Scan Cancelled</span>`;
    listerProgressDetail.innerText = 'The metadata scan was aborted.';
    listerOverallBar.style.width = '0%';
    btnCancelListerScan.disabled = true;
    setNavigationLocked(false);
    btnStartListerScan.disabled = false;
  });

  // 6. Save Cancelled (User dismissed the file save dialog)
  window.api.onListerCancelledSave(() => {
    listerProgressStatus.innerHTML = `<span style="color: var(--color-warning)">Export Cancelled</span>`;
    listerProgressDetail.innerText = 'CSV save was cancelled by the user. Collected metadata was discarded.';
    listerOverallBar.style.width = '0%';
    btnCancelListerScan.disabled = true;
    setNavigationLocked(false);
    btnStartListerScan.disabled = false;
  });

  // 7. Scan Empty (Nothing found)
  window.api.onListerEmpty(() => {
    listerProgressStatus.innerHTML = `<span style="color: var(--color-warning)">Scan Empty</span>`;
    listerProgressDetail.innerText = 'The target folder has no files or folders.';
    listerOverallBar.style.width = '0%';
    btnCancelListerScan.disabled = true;
    setNavigationLocked(false);
    btnStartListerScan.disabled = false;
  });

  // 8. Scan Error
  window.api.onListerError((message) => {
    listerProgressStatus.innerHTML = `<span style="color: var(--color-error)">Scan Error</span>`;
    listerProgressDetail.innerText = `An error occurred: ${message}`;
    listerOverallBar.style.width = '0%';
    btnCancelListerScan.disabled = true;
    setNavigationLocked(false);
    btnStartListerScan.disabled = false;
    alert('Scan failed: ' + message);
  });
}

function resetListerUI() {
  btnStartListerScan.disabled = false;
  btnCancelListerScan.disabled = true;
  setNavigationLocked(false);
}

function setNavigationLocked(isLocked) {
  if (isLocked) {
    navConnect.setAttribute('disabled', 'true');
    navExplorer.setAttribute('disabled', 'true');
    navDownloads.setAttribute('disabled', 'true');
    navSettings.setAttribute('disabled', 'true');
  } else {
    navConnect.removeAttribute('disabled');
    
    // We only enable explorer if user is connected
    const isConnected = document.getElementById('status-pill').classList.contains('connected');
    if (isConnected) {
      navExplorer.removeAttribute('disabled');
    }
    
    navDownloads.removeAttribute('disabled');
    navSettings.removeAttribute('disabled');
  }
}
