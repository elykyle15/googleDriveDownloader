const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Config Manager
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (newConfig) => ipcRenderer.invoke('save-config', newConfig),

  // Auth Operations
  startOAuth: () => ipcRenderer.invoke('start-oauth'),
  logout: () => ipcRenderer.invoke('logout'),
  checkAuth: () => ipcRenderer.invoke('check-auth'),

  // Drive Operations
  listSharedDrives: () => ipcRenderer.invoke('list-shared-drives'),
  listFolder: (folderId) => ipcRenderer.invoke('list-folder', folderId),
  getFolderName: (folderId) => ipcRenderer.invoke('get-folder-name', folderId),

  // Local I/O Directory Chooser
  selectDownloadDir: () => ipcRenderer.invoke('select-download-dir'),
  selectCredentialsJson: () => ipcRenderer.invoke('select-credentials-json'),
  saveCSVFile: (defaultName, csvContent) => ipcRenderer.invoke('save-csv-file', { defaultName, csvContent }),

  // Downloader Controls
  startDownload: (rootId, selectionMap) => ipcRenderer.invoke('start-download', { rootId, selectionMap }),
  cancelDownload: () => ipcRenderer.invoke('cancel-download'),

  // Downloader Listeners
  onDownloadStarted: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('download-started', handler);
    return () => ipcRenderer.removeListener('download-started', handler);
  },
  onDownloadScanStart: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('download-scan-start', handler);
    return () => ipcRenderer.removeListener('download-scan-start', handler);
  },
  onDownloadScanProgress: (callback) => {
    const handler = (event, count) => callback(count);
    ipcRenderer.on('download-scan-progress', handler);
    return () => ipcRenderer.removeListener('download-scan-progress', handler);
  },
  onDownloadQueueReady: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('download-queue-ready', handler);
    return () => ipcRenderer.removeListener('download-queue-ready', handler);
  },
  onDownloadFileStart: (callback) => {
    const handler = (event, file) => callback(file);
    ipcRenderer.on('download-file-start', handler);
    return () => ipcRenderer.removeListener('download-file-start', handler);
  },
  onDownloadFileProgress: (callback) => {
    const handler = (event, progress) => callback(progress);
    ipcRenderer.on('download-file-progress', handler);
    return () => ipcRenderer.removeListener('download-file-progress', handler);
  },
  onDownloadFileComplete: (callback) => {
    const handler = (event, status) => callback(status);
    ipcRenderer.on('download-file-complete', handler);
    return () => ipcRenderer.removeListener('download-file-complete', handler);
  },
  onDownloadSuccess: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('download-success', handler);
    return () => ipcRenderer.removeListener('download-success', handler);
  },
  onDownloadCancelled: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('download-cancelled', handler);
    return () => ipcRenderer.removeListener('download-cancelled', handler);
  },
  onDownloadError: (callback) => {
    const handler = (event, message) => callback(message);
    ipcRenderer.on('download-error', handler);
    return () => ipcRenderer.removeListener('download-error', handler);
  },

  // Lister Controls
  startListerScan: (targetId) => ipcRenderer.invoke('start-lister-scan', { targetId }),
  cancelListerScan: () => ipcRenderer.invoke('cancel-lister-scan'),

  // Lister Listeners
  onListerStarted: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('lister-started', handler);
    return () => ipcRenderer.removeListener('lister-started', handler);
  },
  onListerProgress: (callback) => {
    const handler = (event, stats) => callback(stats);
    ipcRenderer.on('lister-progress', handler);
    return () => ipcRenderer.removeListener('lister-progress', handler);
  },
  onListerSaving: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('lister-saving', handler);
    return () => ipcRenderer.removeListener('lister-saving', handler);
  },
  onListerSuccess: (callback) => {
    const handler = (event, filePath) => callback(filePath);
    ipcRenderer.on('lister-success', handler);
    return () => ipcRenderer.removeListener('lister-success', handler);
  },
  onListerCancelled: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('lister-cancelled', handler);
    return () => ipcRenderer.removeListener('lister-cancelled', handler);
  },
  onListerCancelledSave: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('lister-cancelled-save', handler);
    return () => ipcRenderer.removeListener('lister-cancelled-save', handler);
  },
  onListerEmpty: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('lister-empty', handler);
    return () => ipcRenderer.removeListener('lister-empty', handler);
  },
  onListerError: (callback) => {
    const handler = (event, message) => callback(message);
    ipcRenderer.on('lister-error', handler);
    return () => ipcRenderer.removeListener('lister-error', handler);
  },

  // Shell operations
  showItemInFolder: (filePath) => ipcRenderer.invoke('show-item-in-folder', filePath),
  openPath: (filePath) => ipcRenderer.invoke('open-path', filePath),
  getPlatform: () => process.platform
});
