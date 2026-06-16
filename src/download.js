import { escapeHtml, formatBytes } from './utils.js';

// --- DOM ELEMENTS ---
const queueList = document.getElementById('download-queue-list');
const progressStatus = document.getElementById('download-progress-status');
const progressDetail = document.getElementById('download-progress-detail');
const overallBar = document.getElementById('download-overall-bar');
const filesCountText = document.getElementById('download-files-count');
const speedText = document.getElementById('download-speed');
const btnCancelDownload = document.getElementById('btn-cancel-download');

// Nav tabs control access
const navConnect = document.querySelector('[data-tab="connect"]');
const navExplorer = document.querySelector('[data-tab="explorer"]');
const navSettings = document.querySelector('[data-tab="settings"]');
const navDownloads = document.querySelector('[data-tab="downloads"]');
const navLister = document.querySelector('[data-tab="lister"]');

// --- STATE ---
let totalFiles = 0;
let completedCount = 0;
let fileStartTimes = {};
let fileSizes = {};
let speedInterval = null;
let lastBytesDownloaded = 0;
let currentFileIndex = -1;
let fileDownloadedBytes = {};

// --- EXPORTED FUNCTIONS ---

export function initDownloadController(onNavigateTabCallback) {
  // Cancel button handler
  btnCancelDownload.addEventListener('click', async () => {
    if (confirm('Are you sure you want to cancel the active download?')) {
      btnCancelDownload.disabled = true;
      btnCancelDownload.innerText = 'Cancelling...';
      await window.api.cancelDownload();
    }
  });

  // 1. Download Started
  window.api.onDownloadStarted(() => {
    totalFiles = 0;
    completedCount = 0;
    fileStartTimes = {};
    fileSizes = {};
    fileDownloadedBytes = {};
    lastBytesDownloaded = 0;
    currentFileIndex = -1;
    
    // Clear list
    queueList.innerHTML = '';
    overallBar.style.width = '0%';
    filesCountText.innerText = '0 / 0 files';
    speedText.innerText = '-- MB/s';
    
    progressStatus.innerText = 'Starting Download Job...';
    progressDetail.innerText = 'Connecting to Google Drive APIs';
    
    btnCancelDownload.disabled = false;
    btnCancelDownload.innerText = 'Cancel Download';

    // Lock other navigation tabs during download
    setNavigationLocked(true);
    
    // Switch to downloads tab
    onNavigateTabCallback('downloads');
  });

  // 2. Scan Started
  window.api.onDownloadScanStart(() => {
    progressStatus.innerText = 'Scanning Selection...';
    progressDetail.innerText = 'Enumerating nested folders and checking file exclusions';
  });

  // 3. Scan Progress
  window.api.onDownloadScanProgress((count) => {
    progressDetail.innerText = `Scanning... Found ${count} file${count > 1 ? 's' : ''} to download`;
  });

  // 4. Queue Ready
  window.api.onDownloadQueueReady((data) => {
    totalFiles = data.totalFiles;
    filesCountText.innerText = `0 / ${totalFiles} files`;
    progressStatus.innerText = 'Downloading Files...';
    progressDetail.innerText = `Preparing to download ${totalFiles} file${totalFiles > 1 ? 's' : ''}`;
    
    if (totalFiles === 0) {
      progressStatus.innerText = 'Nothing to Download';
      progressDetail.innerText = 'All selected folders were empty.';
      btnCancelDownload.disabled = true;
      setNavigationLocked(false);
      return;
    }

    // Populate queue list skeleton
    queueList.innerHTML = '';
    
    // Setup Speed poll interval
    startSpeedPolling();
  });

  // 5. File Download Started
  window.api.onDownloadFileStart((file) => {
    currentFileIndex = file.index;
    fileSizes[file.index] = file.size;
    fileStartTimes[file.index] = Date.now();
    fileDownloadedBytes[file.index] = 0;

    // Create queue item in DOM
    const itemEl = document.createElement('div');
    itemEl.className = 'queue-item';
    itemEl.id = `queue-item-${file.index}`;
    itemEl.innerHTML = `
      <div class="queue-item-name" title="${escapeHtml(file.relativePath)}">${escapeHtml(file.relativePath)}</div>
      <div class="queue-item-size">${file.size > 0 ? formatBytes(file.size) : 'Workspace File'}</div>
      <div class="queue-item-status">
        <span class="status-badge downloading">Downloading</span>
      </div>
    `;

    queueList.appendChild(itemEl);
    
    // Smooth scroll down to current item
    itemEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    
    progressStatus.innerText = `Downloading: ${file.name}`;
    progressDetail.innerText = `File ${file.index + 1} of ${totalFiles}`;
  });

  // 6. File Progress
  window.api.onDownloadFileProgress((progress) => {
    fileDownloadedBytes[progress.index] = progress.downloadedBytes;
    
    const itemEl = document.getElementById(`queue-item-${progress.index}`);
    if (itemEl) {
      const pctVal = Math.min(99, Math.floor((progress.downloadedBytes / progress.totalBytes) * 100));
      const statusEl = itemEl.querySelector('.queue-item-status');
      statusEl.innerHTML = `<span class="status-badge downloading">${pctVal}%</span>`;
    }
  });

  // 7. File Complete
  window.api.onDownloadFileComplete((status) => {
    completedCount++;
    const itemEl = document.getElementById(`queue-item-${status.index}`);
    if (itemEl) {
      const statusEl = itemEl.querySelector('.queue-item-status');
      if (status.success) {
        if (status.skipped) {
          statusEl.innerHTML = `<span class="status-badge success" style="background-color: rgba(16, 185, 129, 0.05); color: #94a3b8; border: 1px solid var(--border-color);">Up to date</span>`;
        } else {
          statusEl.innerHTML = `<span class="status-badge success">Completed</span>`;
        }
      } else {
        statusEl.innerHTML = `<span class="status-badge error" title="${escapeHtml(status.error)}">Failed</span>`;
      }
    }

    // Update Overall progress
    const overallPct = ((completedCount / totalFiles) * 100).toFixed(0);
    overallBar.style.width = `${overallPct}%`;
    filesCountText.innerText = `${completedCount} / ${totalFiles} files`;
  });

  // 8. Download Job Success
  window.api.onDownloadSuccess(() => {
    stopSpeedPolling();
    progressStatus.innerHTML = `<span style="color: var(--color-success)">Downloads Completed Successfully!</span>`;
    progressDetail.innerText = `Successfully processed all files. You can check your local directory.`;
    btnCancelDownload.disabled = true;
    setNavigationLocked(false);
  });

  // 9. Download Job Cancelled
  window.api.onDownloadCancelled(() => {
    stopSpeedPolling();
    progressStatus.innerHTML = `<span style="color: var(--color-error)">Download Cancelled</span>`;
    progressDetail.innerText = 'The download operation was cancelled by the user.';
    btnCancelDownload.disabled = true;
    setNavigationLocked(false);
  });

  // 10. Download Job Error
  window.api.onDownloadError((message) => {
    stopSpeedPolling();
    progressStatus.innerHTML = `<span style="color: var(--color-error)">Download Error</span>`;
    progressDetail.innerText = `An error occurred: ${message}`;
    btnCancelDownload.disabled = true;
    setNavigationLocked(false);
    alert('Download failed: ' + message);
  });
}

// --- SPEED CALCULATOR POLL ---

function startSpeedPolling() {
  lastBytesDownloaded = 0;
  if (speedInterval) clearInterval(speedInterval);
  
  speedInterval = setInterval(() => {
    let currentTotalDownloaded = 0;
    
    // Sum up bytes downloaded for current active files
    Object.keys(fileDownloadedBytes).forEach(index => {
      currentTotalDownloaded += fileDownloadedBytes[index];
    });

    const diff = currentTotalDownloaded - lastBytesDownloaded;
    lastBytesDownloaded = currentTotalDownloaded;
    
    if (diff > 0) {
      // Speed in MB/s
      const speedMB = (diff / 1024 / 1024).toFixed(1);
      speedText.innerText = `${speedMB} MB/s`;
    } else {
      // If no active file download changes, keep last or show idle
      // We check if current file has size
      if (currentFileIndex >= 0 && fileSizes[currentFileIndex] === 0) {
        speedText.innerText = 'Exporting...';
      } else {
        speedText.innerText = '0.0 MB/s';
      }
    }
  }, 1000);
}

function stopSpeedPolling() {
  if (speedInterval) {
    clearInterval(speedInterval);
    speedInterval = null;
  }
  speedText.innerText = '-- MB/s';
}

let navStatesBeforeLock = {};
let isNavLocked = false;

// Lock sidebar tabs when running download tasks to avoid interrupted sockets/files
function setNavigationLocked(isLocked) {
  if (isLocked) {
    if (isNavLocked) return;
    isNavLocked = true;

    navStatesBeforeLock = {
      connect: navConnect.hasAttribute('disabled'),
      explorer: navExplorer.hasAttribute('disabled'),
      settings: navSettings.hasAttribute('disabled'),
      lister: navLister ? navLister.hasAttribute('disabled') : true,
    };

    navConnect.setAttribute('disabled', 'true');
    navExplorer.setAttribute('disabled', 'true');
    navSettings.setAttribute('disabled', 'true');
    if (navLister) navLister.setAttribute('disabled', 'true');
  } else {
    isNavLocked = false;
    if (!navStatesBeforeLock.connect) navConnect.removeAttribute('disabled');
    if (!navStatesBeforeLock.explorer) navExplorer.removeAttribute('disabled');
    if (!navStatesBeforeLock.settings) navSettings.removeAttribute('disabled');
    if (navLister && !navStatesBeforeLock.lister) navLister.removeAttribute('disabled');
  }
}

