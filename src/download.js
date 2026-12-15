import { escapeHtml, formatBytes } from './utils.js';

// --- DOM ELEMENTS ---
const queueList = document.getElementById('download-queue-list');
const progressStatus = document.getElementById('download-progress-status');
const progressDetail = document.getElementById('download-progress-detail');
const overallBar = document.getElementById('download-overall-bar');
const filesCountText = document.getElementById('download-files-count');
const speedText = document.getElementById('download-speed');
const btnCancelDownload = document.getElementById('btn-cancel-download');
const btnExportDownloadCsv = document.getElementById('btn-export-download-csv');
const filterBar = document.querySelector('.queue-filter-bar');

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
let downloadQueueItems = [];
let currentFilter = 'all';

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
    downloadQueueItems = [];
    currentFilter = 'all';
    
    // Clear list
    queueList.innerHTML = '';
    overallBar.style.width = '0%';
    filesCountText.innerText = '0 / 0 files';
    speedText.innerText = '-- MB/s';
    
    progressStatus.innerText = 'Starting Download Job...';
    progressDetail.innerText = 'Connecting to Google Drive APIs';
    
    btnCancelDownload.disabled = false;
    btnCancelDownload.innerText = 'Cancel Download';

    if (btnExportDownloadCsv) {
      btnExportDownloadCsv.classList.add('hidden');
    }

    if (filterBar) {
      filterBar.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
      const allPill = filterBar.querySelector('[data-filter="all"]');
      if (allPill) allPill.classList.add('active');
    }
    updateFilterCounts();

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
    downloadQueueItems = [];
    updateFilterCounts();
    
    // Setup Speed poll interval
    startSpeedPolling();
  });

  // 5. File Download Started
  window.api.onDownloadFileStart((file) => {
    currentFileIndex = file.index;
    fileSizes[file.index] = file.size;
    fileStartTimes[file.index] = Date.now();
    fileDownloadedBytes[file.index] = 0;

    // Save in state array
    const displayFileName = file.localName || file.name;
    downloadQueueItems[file.index] = {
      id: file.id,
      parentId: file.parentId,
      name: file.name,
      localName: displayFileName,
      size: file.size,
      relativePath: file.relativePath,
      status: 'Downloading',
      error: ''
    };
    updateFilterCounts();

    // Create queue item in DOM
    const itemEl = document.createElement('div');
    itemEl.className = 'queue-item';
    itemEl.id = `queue-item-${file.index}`;
    itemEl.setAttribute('data-status', 'downloading');
    itemEl.innerHTML = `
      <div class="queue-item-name-container">
        <div class="queue-item-name" title="${escapeHtml(file.relativePath)}">${escapeHtml(file.relativePath)}</div>
      </div>
      <div class="queue-item-size">${file.size > 0 ? formatBytes(file.size) : 'Workspace File'}</div>
      <div class="queue-item-status">
        <span class="status-badge downloading">Downloading</span>
      </div>
      <div class="queue-item-actions">
        <button class="btn-action-icon copy-btn" title="Copy File Name" data-name="${escapeHtml(displayFileName)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
          </svg>
        </button>
        <button class="btn-action-icon open-btn" title="Open in Google Drive" data-id="${file.id}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
            <polyline points="15 3 21 3 21 9"></polyline>
            <line x1="10" y1="14" x2="21" y2="3"></line>
          </svg>
        </button>
        <button class="btn-action-icon open-parent-btn" title="Open Parent Folder in Google Drive" data-parent-id="${file.parentId}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
          </svg>
        </button>
      </div>
    `;

    queueList.appendChild(itemEl);
    applyFilterToRow(itemEl, currentFilter);
    
    // Smooth scroll down to current item
    itemEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    
    progressStatus.innerText = `Downloading: ${displayFileName}`;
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
          itemEl.setAttribute('data-status', 'uptodate');
          if (downloadQueueItems[status.index]) downloadQueueItems[status.index].status = 'Up to date';
          statusEl.innerHTML = `<span class="status-badge success" style="background-color: rgba(16, 185, 129, 0.05); color: #94a3b8; border: 1px solid var(--border-color);">Up to date</span>`;
        } else {
          itemEl.setAttribute('data-status', 'completed');
          if (downloadQueueItems[status.index]) downloadQueueItems[status.index].status = 'Completed';
          statusEl.innerHTML = `<span class="status-badge success">Completed</span>`;
        }
      } else {
        itemEl.setAttribute('data-status', 'failed');
        const cleanMsg = cleanErrorMessage(status.error);
        if (downloadQueueItems[status.index]) {
          downloadQueueItems[status.index].status = 'Failed';
          downloadQueueItems[status.index].error = cleanMsg;
        }
        
        statusEl.innerHTML = `
          <div class="status-badge-wrapper">
            <span class="status-badge error">Failed</span>
            <button class="btn-error-info" title="Click to view error details">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
              </svg>
            </button>
          </div>
        `;
        
        // Append error details under the file name (starts hidden as display: none)
        const nameContainer = itemEl.querySelector('.queue-item-name-container');
        if (nameContainer) {
          const existingErr = nameContainer.querySelector('.queue-item-error');
          if (existingErr) existingErr.remove();
          
          const errEl = document.createElement('div');
          errEl.className = 'queue-item-error';
          errEl.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="err-icon">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
            <span>Reason: ${escapeHtml(cleanMsg)}</span>
          `;
          nameContainer.appendChild(errEl);
        }
      }
      applyFilterToRow(itemEl, currentFilter);
    }
    updateFilterCounts();

    // Update Overall progress
    const overallPct = ((completedCount / totalFiles) * 100).toFixed(0);
    overallBar.style.width = `${overallPct}%`;
    filesCountText.innerText = `${completedCount} / ${totalFiles} files`;
  });

  // 8. Download Job Success
  window.api.onDownloadSuccess(() => {
    stopSpeedPolling();
    
    const activeItems = downloadQueueItems.filter(Boolean);
    const failedCount = activeItems.filter(item => item.status === 'Failed').length;
    const successCount = activeItems.filter(item => item.status === 'Completed' || item.status === 'Up to date').length;
    
    if (failedCount > 0) {
      progressStatus.innerHTML = `<span style="color: var(--color-warning)">Downloads Completed with Errors</span>`;
      progressDetail.innerText = `${successCount} of ${totalFiles} files processed successfully, ${failedCount} failed. Check the queue below for details.`;
    } else {
      progressStatus.innerHTML = `<span style="color: var(--color-success)">Downloads Completed Successfully!</span>`;
      progressDetail.innerText = `Successfully processed all ${totalFiles} files. You can check your local directory.`;
    }
    
    btnCancelDownload.disabled = true;
    if (btnExportDownloadCsv) {
      btnExportDownloadCsv.classList.remove('hidden');
    }
    setNavigationLocked(false);
  });

  // 9. Download Job Cancelled
  window.api.onDownloadCancelled(() => {
    stopSpeedPolling();
    progressStatus.innerHTML = `<span style="color: var(--color-error)">Download Cancelled</span>`;
    progressDetail.innerText = 'The download operation was cancelled by the user.';
    btnCancelDownload.disabled = true;
    if (btnExportDownloadCsv) {
      btnExportDownloadCsv.classList.remove('hidden');
    }
    setNavigationLocked(false);
  });

  // 10. Download Job Error
  window.api.onDownloadError((message) => {
    stopSpeedPolling();
    progressStatus.innerHTML = `<span style="color: var(--color-error)">Download Error</span>`;
    progressDetail.innerText = `An error occurred: ${message}`;
    btnCancelDownload.disabled = true;
    if (btnExportDownloadCsv) {
      btnExportDownloadCsv.classList.remove('hidden');
    }
    setNavigationLocked(false);
    alert('Download failed: ' + message);
  });

  // 11. Action buttons event delegation (Copy, Open File, Open Parent Folder, & Toggle Collapsible Error)
  queueList.addEventListener('click', (e) => {
    const copyBtn = e.target.closest('.copy-btn');
    const openBtn = e.target.closest('.open-btn');
    const openParentBtn = e.target.closest('.open-parent-btn');
    const errorBtn = e.target.closest('.btn-error-info');

    if (copyBtn) {
      const fileName = copyBtn.getAttribute('data-name');
      navigator.clipboard.writeText(fileName).then(() => {
        // Temporary success visual state
        const originalHtml = copyBtn.innerHTML;
        const originalTitle = copyBtn.getAttribute('title');
        
        copyBtn.innerHTML = `
          <svg viewBox="0 0 24 24" fill="none" stroke="var(--color-success)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
        `;
        copyBtn.setAttribute('title', 'Copied!');
        copyBtn.classList.add('copied');

        setTimeout(() => {
          copyBtn.innerHTML = originalHtml;
          copyBtn.setAttribute('title', originalTitle);
          copyBtn.classList.remove('copied');
        }, 1500);
      }).catch(err => {
        console.error('Failed to copy text: ', err);
      });
    }

    if (openBtn) {
      const fileId = openBtn.getAttribute('data-id');
      if (fileId) {
        window.open(`https://drive.google.com/open?id=${fileId}`, '_blank');
      }
    }

    if (openParentBtn) {
      const parentId = openParentBtn.getAttribute('data-parent-id');
      if (parentId) {
        window.open(`https://drive.google.com/open?id=${parentId}`, '_blank');
      }
    }

    if (errorBtn) {
      const itemEl = errorBtn.closest('.queue-item');
      if (itemEl) {
        const errorEl = itemEl.querySelector('.queue-item-error');
        if (errorEl) {
          errorEl.classList.toggle('visible');
        }
      }
    }
  });

  // 12. Queue Filter Bar Event Listener
  if (filterBar) {
    filterBar.addEventListener('click', (e) => {
      const pill = e.target.closest('.filter-pill');
      if (!pill) return;
      
      filterBar.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      
      currentFilter = pill.getAttribute('data-filter');
      
      queueList.querySelectorAll('.queue-item').forEach(itemEl => {
        applyFilterToRow(itemEl, currentFilter);
      });
    });
  }

  // 13. Export CSV Event Listener
  if (btnExportDownloadCsv) {
    btnExportDownloadCsv.addEventListener('click', async () => {
      const activeItems = downloadQueueItems.filter(Boolean);
      if (activeItems.length === 0) {
        alert('No download queue data available to export.');
        return;
      }
      
      const headers = ['File ID', 'Name', 'Relative Path', 'Size (Bytes)', 'Parent ID', 'Status', 'Error Reason'];
      const rows = activeItems.map(item => {
        return [
          item.id,
          item.name,
          item.relativePath,
          item.size,
          item.parentId,
          item.status,
          item.error
        ].map(escapeCSVString).join(',');
      });
      
      const csvContent = [headers.join(','), ...rows].join('\r\n') + '\r\n';
      const defaultName = `download_report_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '_')}.csv`;
      
      try {
        const res = await window.api.saveCSVFile(defaultName, csvContent);
        if (res && res.success) {
          alert(`Download report CSV saved successfully to:\n${res.filePath}`);
        }
      } catch (err) {
        console.error('Failed to export download report CSV:', err);
        alert('Failed to save CSV file: ' + err.message);
      }
    });
  }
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

// --- ERROR MESSAGE CLEANER ---
function cleanErrorMessage(errStr) {
  if (!errStr) return 'Unknown error';
  
  // 1. Try to parse the entire string as JSON
  try {
    const parsed = JSON.parse(errStr);
    if (parsed && parsed.error && parsed.error.message) {
      return parsed.error.message;
    }
    if (parsed && parsed.message) {
      return parsed.message;
    }
  } catch (e) {
    // Not a direct JSON string
  }

  // 2. Try to extract a JSON object from the string (e.g. "Error: {...}")
  const firstBrace = errStr.indexOf('{');
  const lastBrace = errStr.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    const jsonSub = errStr.substring(firstBrace, lastBrace + 1);
    try {
      const parsed = JSON.parse(jsonSub);
      if (parsed && parsed.error && parsed.error.message) {
        return parsed.error.message;
      }
      if (parsed && parsed.message) {
        return parsed.message;
      }
    } catch (e) {
      // Substring was not valid JSON
    }
  }

  // 3. Fallback: clean up common prefixes
  let clean = errStr.replace(/^Error:\s*/i, '');
  clean = clean.replace(/^GaxiosError:\s*/i, '');
  return clean.trim();
}

// --- QUEUE FILTERS & CSV HELPERS ---
function updateFilterCounts() {
  const counts = {
    all: 0,
    downloading: 0,
    completed: 0,
    uptodate: 0,
    failed: 0
  };
  
  downloadQueueItems.forEach(item => {
    if (item) {
      counts.all++;
      if (item.status === 'Downloading') counts.downloading++;
      else if (item.status === 'Completed') counts.completed++;
      else if (item.status === 'Up to date') counts.uptodate++;
      else if (item.status === 'Failed') counts.failed++;
    }
  });
  
  const cAll = document.getElementById('count-all');
  const cDownloading = document.getElementById('count-downloading');
  const cCompleted = document.getElementById('count-completed');
  const cUptodate = document.getElementById('count-uptodate');
  const cFailed = document.getElementById('count-failed');

  if (cAll) cAll.innerText = counts.all;
  if (cDownloading) cDownloading.innerText = counts.downloading;
  if (cCompleted) cCompleted.innerText = counts.completed;
  if (cUptodate) cUptodate.innerText = counts.uptodate;
  if (cFailed) cFailed.innerText = counts.failed;
}

function applyFilterToRow(itemEl, filter) {
  if (filter === 'all') {
    itemEl.style.display = 'grid';
  } else {
    const status = itemEl.getAttribute('data-status');
    if (status === filter) {
      itemEl.style.display = 'grid';
    } else {
      itemEl.style.display = 'none';
    }
  }
}

function escapeCSVString(val) {
  if (val === undefined || val === null) return '""';
  const str = String(val);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}


