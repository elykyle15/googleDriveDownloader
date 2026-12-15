const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const url = require('url');
const { google } = require('googleapis');
const crypto = require('crypto');

// --- CONFIGURATION MANAGER ---
class ConfigManager {
  constructor() {
    this.configPath = path.join(app.getPath('userData'), 'downloader-config.json');
    this.defaultConfig = {
      clientId: '',
      clientSecret: '',
      refreshToken: '',
      exportFormatDocs: 'docx',
      exportFormatSheets: 'xlsx',
      exportFormatSlides: 'pptx',
      exportFormatDrawings: 'png',
      downloadPath: path.join(app.getPath('downloads'), 'GoogleDriveDownloads'),
      useTimestampFolders: false,
      shortcutLinkOnly: false,
      appendDocIdToAll: false
    };
    this.config = this.load();
  }

  encrypt(str) {
    if (!str) return '';
    if (!safeStorage.isEncryptionAvailable()) return str;
    try {
      const encryptedBuffer = safeStorage.encryptString(str);
      return encryptedBuffer.toString('base64');
    } catch (err) {
      console.error('Encryption failed:', err);
      return str;
    }
  }

  decrypt(str) {
    if (!str) return '';
    if (!safeStorage.isEncryptionAvailable()) return str;
    try {
      const buffer = Buffer.from(str, 'base64');
      return safeStorage.decryptString(buffer);
    } catch (err) {
      // Fallback for legacy configs containing plaintext credentials
      return str;
    }
  }

  load() {
    try {
      if (fs.existsSync(this.configPath)) {
        const data = fs.readFileSync(this.configPath, 'utf8');
        const parsed = JSON.parse(data);
        
        // Decrypt sensitive fields
        if (parsed.clientSecret) {
          parsed.clientSecret = this.decrypt(parsed.clientSecret);
        }
        if (parsed.refreshToken) {
          parsed.refreshToken = this.decrypt(parsed.refreshToken);
        }
        
        return { ...this.defaultConfig, ...parsed };
      }
    } catch (err) {
      console.error('Failed to load config, using defaults:', err);
    }
    return { ...this.defaultConfig };
  }

  save() {
    try {
      const dir = path.dirname(this.configPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      // Clone config to avoid encrypting the in-memory values permanently
      const configToSave = { ...this.config };
      
      // Encrypt sensitive fields before saving
      if (configToSave.clientSecret) {
        configToSave.clientSecret = this.encrypt(configToSave.clientSecret);
      }
      if (configToSave.refreshToken) {
        configToSave.refreshToken = this.encrypt(configToSave.refreshToken);
      }

      // Write config to disk with 0o600 permissions (read/write for owner only)
      fs.writeFileSync(this.configPath, JSON.stringify(configToSave, null, 2), { encoding: 'utf8', mode: 0o600 });
    } catch (err) {
      console.error('Failed to save config:', err);
    }
  }

  get(key) {
    return this.config[key];
  }

  set(key, value) {
    this.config[key] = value;
    this.save();
  }

  getAll() {
    return this.config;
  }

  setAll(newConfig) {
    this.config = { ...this.config, ...newConfig };
    this.save();
  }
}

let configManager;
let mainWindow;
let activeOAuthServer = null;

// --- GOOGLE API HELPERS ---
function getOAuthClient(redirectUri = 'http://127.0.0.1') {
  const clientId = configManager.get('clientId');
  const clientSecret = configManager.get('clientSecret');
  if (!clientId || !clientSecret) {
    throw new Error('OAuth Client ID and Client Secret are not configured.');
  }
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

async function getDriveClient() {
  const oauth2Client = getOAuthClient();
  const refreshToken = configManager.get('refreshToken');
  if (!refreshToken) {
    throw new Error('User is not authenticated. Please log in first.');
  }

  oauth2Client.setCredentials({ refresh_token: refreshToken });
  
  // Implicitly refresh token to test connection
  await oauth2Client.getAccessToken();
  return google.drive({ version: 'v3', auth: oauth2Client });
}

// --- WINDOW MANAGEMENT ---
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 750,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: 'hiddenInset', // sleek modern titlebar for macos
    backgroundColor: '#0b0f19',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (activeOAuthServer) {
      activeOAuthServer.close();
    }
  });
}

// --- DOWNLOAD STATE ---
let currentDownloadTask = null;

const workspaceMimeTypes = {
  'application/vnd.google-apps.document': {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pdf: 'application/pdf'
  },
  'application/vnd.google-apps.spreadsheet': {
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pdf: 'application/pdf'
  },
  'application/vnd.google-apps.presentation': {
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    pdf: 'application/pdf'
  },
  'application/vnd.google-apps.drawing': {
    png: 'image/png',
    pdf: 'application/pdf'
  }
};

function sanitizeFilename(name) {
  const cleaned = String(name ?? '').replace(/[\\/:*?"<>|]/g, '_');
  if (cleaned === '.' || cleaned === '..') {
    return '_'.repeat(cleaned.length);
  }
  return cleaned || '_';
}

function isGoogleCloudOnlyMime(mimeType) {
  const safeMime = mimeType || '';
  return safeMime.startsWith('application/vnd.google-apps.') &&
         safeMime !== 'application/vnd.google-apps.folder' &&
         workspaceMimeTypes[safeMime] === undefined;
}

function getBaseLocalName(rawName, effectiveMimeType, isFolder, config) {
  const cleanName = sanitizeFilename(rawName);
  if (isFolder) {
    return cleanName;
  }

  const safeMime = effectiveMimeType || '';
  if (isGoogleCloudOnlyMime(safeMime)) {
    return `${cleanName}.url`;
  } else if (safeMime === 'application/vnd.google-apps.document') {
    const ext = config.exportFormatDocs || 'docx';
    return `${cleanName}.${ext}`;
  } else if (safeMime === 'application/vnd.google-apps.spreadsheet') {
    const ext = config.exportFormatSheets || 'xlsx';
    return `${cleanName}.${ext}`;
  } else if (safeMime === 'application/vnd.google-apps.presentation') {
    const ext = config.exportFormatSlides || 'pptx';
    return `${cleanName}.${ext}`;
  } else if (safeMime === 'application/vnd.google-apps.drawing') {
    const ext = config.exportFormatDrawings || 'png';
    return `${cleanName}.${ext}`;
  }

  return cleanName;
}

function appendIdToLocalName(baseLocalName, id, isFolder) {
  const safeId = sanitizeFilename(String(id));
  if (isFolder) {
    return `${baseLocalName}_${safeId}`;
  }
  const ext = path.extname(baseLocalName);
  if (ext && ext.length > 1) {
    const stem = baseLocalName.slice(0, -ext.length);
    return `${stem}_${safeId}${ext}`;
  }
  return `${baseLocalName}_${safeId}`;
}

function resolveDirectoryItems(contents, config) {
  const shortcutLinkOnly = config.shortcutLinkOnly === true;
  const appendToAll = config.appendDocIdToAll === true;

  const metaList = contents.map((item) => {
    const isShortcut = item.mimeType === 'application/vnd.google-apps.shortcut';
    const targetId = (isShortcut && item.shortcutDetails && item.shortcutDetails.targetId)
      ? item.shortcutDetails.targetId
      : item.id;
    const targetMimeType = (isShortcut && item.shortcutDetails && item.shortcutDetails.targetMimeType)
      ? item.shortcutDetails.targetMimeType
      : null;

    let effectiveMimeType;
    if (isShortcut && shortcutLinkOnly) {
      effectiveMimeType = 'application/vnd.google-apps.shortcut';
    } else if (isShortcut) {
      effectiveMimeType = targetMimeType || item.mimeType || '';
    } else {
      effectiveMimeType = item.mimeType || '';
    }

    const isFolder = !(isShortcut && shortcutLinkOnly) && effectiveMimeType === 'application/vnd.google-apps.folder';
    const baseLocalName = getBaseLocalName(item.name, effectiveMimeType, isFolder, config);
    const collisionKey = baseLocalName.toLowerCase();

    return {
      item,
      isShortcut,
      targetId,
      targetMimeType,
      effectiveMimeType,
      isFolder,
      baseLocalName,
      collisionKey
    };
  });

  const nameCounts = new Map();
  const targetCountsInGroup = new Map();

  for (const entry of metaList) {
    nameCounts.set(entry.collisionKey, (nameCounts.get(entry.collisionKey) || 0) + 1);
    const groupTargetKey = `${entry.collisionKey}::${entry.targetId}`;
    targetCountsInGroup.set(groupTargetKey, (targetCountsInGroup.get(groupTargetKey) || 0) + 1);
  }

  for (const entry of metaList) {
    const hasNameCollision = (nameCounts.get(entry.collisionKey) || 0) > 1;
    const groupTargetKey = `${entry.collisionKey}::${entry.targetId}`;
    const hasSameTargetCollision = (targetCountsInGroup.get(groupTargetKey) || 0) > 1;

    // Prefer target document/folder ID; fall back to shortcut's own ID if same-named items in one folder target the exact same item
    const chosenId = (entry.isShortcut && hasSameTargetCollision) ? entry.item.id : entry.targetId;
    entry.chosenId = chosenId;
    entry.appendedId = false;

    if (appendToAll || hasNameCollision) {
      entry.finalLocalName = appendIdToLocalName(entry.baseLocalName, chosenId, entry.isFolder);
      entry.appendedId = true;
    } else {
      entry.finalLocalName = entry.baseLocalName;
    }
  }

  // Secondary pass: handle rare cases where an ID-appended filename matches another literal filename in the same folder
  let changed = true;
  while (changed) {
    changed = false;
    const finalNameCounts = new Map();
    for (const entry of metaList) {
      const finalKey = entry.finalLocalName.toLowerCase();
      finalNameCounts.set(finalKey, (finalNameCounts.get(finalKey) || 0) + 1);
    }
    for (const entry of metaList) {
      const finalKey = entry.finalLocalName.toLowerCase();
      if ((finalNameCounts.get(finalKey) || 0) > 1) {
        if (!entry.appendedId) {
          entry.finalLocalName = appendIdToLocalName(entry.baseLocalName, entry.chosenId, entry.isFolder);
          entry.appendedId = true;
          changed = true;
        } else if (entry.isShortcut && entry.chosenId !== entry.item.id) {
          entry.chosenId = entry.item.id;
          entry.finalLocalName = appendIdToLocalName(entry.baseLocalName, entry.chosenId, entry.isFolder);
          changed = true;
        }
      }
    }
  }

  return metaList;
}

function resolveSafeLocalPath(localDirPath, relativePath) {
  const finalPath = path.join(localDirPath, relativePath);
  const resolved = path.resolve(finalPath);
  const resolvedBase = path.resolve(localDirPath);
  if (resolved !== resolvedBase && !resolved.startsWith(resolvedBase + path.sep)) {
    throw new Error('Path traversal detected');
  }
  return resolved;
}

async function executeWithRetry(fn, retries = 3, initialDelay = 1000) {
  let delay = initialDelay;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (err.message === 'Cancelled' || (currentDownloadTask && currentDownloadTask.cancelled)) {
        throw err;
      }
      if (attempt === retries) throw err;
      console.warn(`Attempt ${attempt} failed: ${err.message}. Retrying in ${delay}ms...`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay *= 2;
    }
  }
}

// --- IPC EVENT HANDLERS ---
app.whenReady().then(() => {
  configManager = new ConfigManager();
  createWindow();
  cleanupTmpFiles();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// 1. Config management
ipcMain.handle('get-config', () => {
  return configManager.getAll();
});

ipcMain.handle('save-config', (event, newConfig) => {
  if (typeof newConfig !== 'object' || newConfig === null) return configManager.getAll();
  const allowedKeys = ['clientId', 'clientSecret', 'refreshToken', 'exportFormatDocs', 'exportFormatSheets', 'exportFormatSlides', 'exportFormatDrawings', 'downloadPath', 'useTimestampFolders', 'shortcutLinkOnly', 'appendDocIdToAll'];
  const sanitizedConfig = {};
  for (const key of allowedKeys) {
    if (newConfig[key] !== undefined) {
      sanitizedConfig[key] = newConfig[key];
    }
  }
  configManager.setAll(sanitizedConfig);
  return configManager.getAll();
});

// 2. Authentication Flow
ipcMain.handle('start-oauth', async () => {
  if (activeOAuthServer) {
    activeOAuthServer.close();
  }

  const stateToken = crypto.randomBytes(32).toString('hex');

  return new Promise((resolve, reject) => {
    // 5-minute timeout to clean up hanging OAuth server
    const serverTimeout = setTimeout(() => {
      if (activeOAuthServer) {
        activeOAuthServer.close();
        activeOAuthServer = null;
        console.warn('OAuth authentication server timed out and closed.');
        wrappedReject(new Error('Authentication timed out. Please try again.'));
      }
    }, 5 * 60 * 1000);

    const wrappedResolve = (value) => {
      clearTimeout(serverTimeout);
      resolve(value);
    };

    const wrappedReject = (err) => {
      clearTimeout(serverTimeout);
      reject(err);
    };

    activeOAuthServer = http.createServer(async (req, res) => {
      try {
        const parsedUrl = url.parse(req.url, true);
        if (parsedUrl.pathname === '/') {
          const code = parsedUrl.query.code;
          const returnedState = parsedUrl.query.state;

          if (!code) {
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('Missing auth code.');
            wrappedReject(new Error('OAuth code not found in callback.'));
            activeOAuthServer.close();
            activeOAuthServer = null;
            return;
          }

          if (returnedState !== stateToken) {
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('Invalid state parameter. CSRF attempt detected.');
            wrappedReject(new Error('CSRF state mismatch.'));
            activeOAuthServer.close();
            activeOAuthServer = null;
            return;
          }

          const redirectUri = `http://127.0.0.1:${activeOAuthServer.address().port}`;
          const oauth2Client = getOAuthClient(redirectUri);
          const { tokens } = await oauth2Client.getToken(code);

          if (tokens.refresh_token) {
            configManager.set('refreshToken', tokens.refresh_token);
          } else {
            const existing = configManager.get('refreshToken');
            if (!existing) {
              res.writeHead(400, { 'Content-Type': 'text/plain' });
              res.end('No refresh token returned by Google. Please revoke app access in your Google Account and try again.');
              wrappedReject(new Error('No refresh token returned by Google.'));
              activeOAuthServer.close();
              activeOAuthServer = null;
              return;
            }
          }
            
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`
            <html>
              <body style="font-family: system-ui, -apple-system, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; background-color: #0b0f19; color: #f3f4f6; margin: 0;">
                <div style="text-align: center; padding: 40px; border-radius: 12px; background: rgba(30, 41, 59, 0.7); border: 1px solid rgba(255, 255, 255, 0.1); box-shadow: 0 4px 30px rgba(0,0,0,0.5); backdrop-filter: blur(12px);">
                  <h1 style="color: #10b981; margin: 0 0 16px 0; font-size: 24px;">Authentication Successful!</h1>
                  <p style="font-size: 15px; color: #9ca3af; margin: 0 0 24px 0;">You can close this window and return to the application.</p>
                  <div style="font-size: 11px; color: #6b7280; letter-spacing: 0.05em; text-transform: uppercase;">Google Drive Downloader</div>
                </div>
              </body>
            </html>
          `);

          wrappedResolve({ success: true });
          setTimeout(() => {
            if (activeOAuthServer) {
              activeOAuthServer.close();
              activeOAuthServer = null;
            }
          }, 1000);
        }
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Error during authentication callback: ' + err.message);
        wrappedReject(err);
        if (activeOAuthServer) {
          activeOAuthServer.close();
          activeOAuthServer = null;
        }
      }
    });

    activeOAuthServer.listen(0, '127.0.0.1', (err) => {
      if (err) {
        wrappedReject(err);
      } else {
        const port = activeOAuthServer.address().port;
        const redirectUri = `http://127.0.0.1:${port}`;
        const oauth2Client = getOAuthClient(redirectUri);
        
        const authUrl = oauth2Client.generateAuthUrl({
          access_type: 'offline',
          prompt: 'consent',
          state: stateToken,
          scope: ['https://www.googleapis.com/auth/drive.readonly']
        });
        shell.openExternal(authUrl);
      }
    });
  });
});

ipcMain.handle('logout', () => {
  configManager.set('refreshToken', '');
  return { success: true };
});

ipcMain.handle('check-auth', async () => {
  try {
    const drive = await getDriveClient();
    // Fetch user info to verify credentials
    const about = await drive.about.get({ fields: 'user(displayName, emailAddress)' });
    return { authenticated: true, user: about.data.user };
  } catch (err) {
    return { authenticated: false, error: err.message };
  }
});

// 3. Drive API Operations
ipcMain.handle('list-shared-drives', async () => {
  try {
    const drive = await getDriveClient();
    let drives = [];
    let pageToken = null;
    do {
      const response = await drive.drives.list({
        pageSize: 100,
        fields: 'nextPageToken, drives(id, name)',
        pageToken: pageToken
      });
      if (response.data.drives) {
        drives = drives.concat(response.data.drives);
      }
      pageToken = response.data.nextPageToken;
    } while (pageToken);
    return drives;
  } catch (err) {
    console.error('Failed to list Shared Drives:', err);
    throw new Error(err.message);
  }
});

async function queryFolderContents(drive, parentId) {
  const safeParentId = parentId.replace(/[^a-zA-Z0-9_-]/g, '');
  let files = [];
  let pageToken = null;
  do {
    const response = await drive.files.list({
      q: `'${safeParentId}' in parents and trashed = false`,
      pageSize: 1000,
      fields: 'nextPageToken, files(id, name, mimeType, size, exportLinks, shortcutDetails, modifiedTime, md5Checksum)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      pageToken: pageToken
    });
    if (response.data.files) {
      files = files.concat(response.data.files);
    }
    pageToken = response.data.nextPageToken;
  } while (pageToken);

  // Sort: folders first, then alphabetical
  files.sort((a, b) => {
    const isFolderA = a.mimeType === 'application/vnd.google-apps.folder';
    const isFolderB = b.mimeType === 'application/vnd.google-apps.folder';
    if (isFolderA && !isFolderB) return -1;
    if (!isFolderA && isFolderB) return 1;
    return a.name.localeCompare(b.name);
  });

  return files;
}

ipcMain.handle('list-folder', async (event, parentId) => {
  try {
    const drive = await getDriveClient();
    return await queryFolderContents(drive, parentId);
  } catch (err) {
    console.error(`Failed to list folder ${parentId}:`, err);
    throw new Error(err.message);
  }
});

async function fetchFolderName(drive, folderId) {
  if (folderId === 'root') return 'My Drive';
  
  // Try retrieving it as a Shared Drive name first
  try {
    const sdResponse = await drive.drives.get({
      driveId: folderId
    });
    if (sdResponse.data && sdResponse.data.name) {
      return sdResponse.data.name;
    }
  } catch (sdErr) {
    // If it fails, it's likely a regular folder rather than a Shared Drive
    try {
      const response = await drive.files.get({
        fileId: folderId,
        fields: 'name',
        supportsAllDrives: true
      });
      return response.data.name;
    } catch (err) {
      console.error(`Failed to get folder name for ${folderId}:`, err);
      return `Drive Folder (${folderId})`;
    }
  }
}

ipcMain.handle('get-folder-name', async (event, folderId) => {
  try {
    const drive = await getDriveClient();
    return await fetchFolderName(drive, folderId);
  } catch (err) {
    return `Drive Folder (${folderId})`;
  }
});

// 4. File Dialog choosers
ipcMain.handle('select-download-dir', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

ipcMain.handle('select-credentials-json', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [{ name: 'JSON Credentials', extensions: ['json'] }]
  });
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  const filePath = result.filePaths[0];
  try {
    const data = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(data);
    const credentials = parsed.installed || parsed.web;
    if (!credentials) {
      throw new Error('Invalid JSON format. Credentials must be nested inside an "installed" or "web" key.');
    }
    if (!credentials.client_id || !credentials.client_secret) {
      throw new Error('Missing "client_id" or "client_secret" in credentials file.');
    }
    return {
      clientId: credentials.client_id,
      clientSecret: credentials.client_secret
    };
  } catch (err) {
    console.error('Failed to parse credentials JSON file:', err);
    throw new Error(err.message);
  }
});

ipcMain.handle('save-csv-file', async (event, { defaultName, csvContent }) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Save Download Report CSV',
    defaultPath: path.join(app.getPath('downloads'), defaultName),
    filters: [{ name: 'CSV Files', extensions: ['csv'] }]
  });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }
  fs.writeFileSync(result.filePath, csvContent, 'utf8');
  return { success: true, filePath: result.filePath };
});

// 5. Download pipeline
ipcMain.handle('start-download', async (event, { rootId, selectionMap }) => {
  if (currentDownloadTask) {
    throw new Error('A download is already in progress.');
  }

  const destPath = configManager.get('downloadPath');
  if (!destPath) {
    throw new Error('Download directory is not selected.');
  }

  currentDownloadTask = { cancelled: false };
  mainWindow.webContents.send('download-started');

  try {
    const drive = await getDriveClient();
    const config = { ...configManager.getAll() };
    
    // Generate job destination path depending on whether timestamp folders are enabled
    const rootName = await fetchFolderName(drive, rootId);
    let jobDestPath;
    if (config.useTimestampFolders) {
      const now = new Date();
      const timestamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
      jobDestPath = path.join(destPath, timestamp, sanitizeFilename(rootName));
    } else {
      jobDestPath = path.join(destPath, sanitizeFilename(rootName));
    }
    
    const filesToDownload = [];

    // Stage 1: Recursive scan to find all files to download
    mainWindow.webContents.send('download-scan-start');
    
    const scannedFolderIds = new Set();

    async function scanFolder(folderId, currentRelPath, folderSelectionMap) {
      if (currentDownloadTask.cancelled) return;
      if (scannedFolderIds.has(folderId)) return;
      scannedFolderIds.add(folderId);

      const parentState = folderSelectionMap[folderId] || { checked: true };
      const contents = await queryFolderContents(drive, folderId);
      const resolvedEntries = resolveDirectoryItems(contents, config);

      for (const entry of resolvedEntries) {
        if (currentDownloadTask.cancelled) return;

        const { item, isShortcut, targetId, effectiveMimeType, isFolder, finalLocalName } = entry;
        const shortcutLinkOnly = config.shortcutLinkOnly === true;
        
        const itemState = folderSelectionMap[item.id];
        
        let isSelected = false;
        let isChildFolderChecked = false;

        if (itemState) {
          if (!itemState.checked && !itemState.indeterminate) {
            continue; // Skipped
          }
          isSelected = itemState.checked || itemState.indeterminate;
          isChildFolderChecked = itemState.checked;
        } else {
          // Inherit from parent
          isSelected = parentState.checked;
          isChildFolderChecked = parentState.checked;
        }

        if (!isSelected) {
          continue;
        }

        const relativePath = path.join(currentRelPath, finalLocalName);
        if (isFolder) {
          // Create sub selection map
          const subMap = { ...folderSelectionMap };
          if (isChildFolderChecked && !subMap[item.id]) {
            subMap[item.id] = { checked: true };
          }
          await scanFolder(targetId, relativePath, subMap);
        } else {
          const resolveShortcutTarget = isShortcut && !shortcutLinkOnly;
          filesToDownload.push({
            id: targetId,
            parentId: folderId,
            name: item.name,
            localName: finalLocalName,
            mimeType: effectiveMimeType,
            size: resolveShortcutTarget ? 0 : parseInt(item.size || 0, 10),
            exportLinks: resolveShortcutTarget ? null : item.exportLinks,
            isShortcut: resolveShortcutTarget,
            relativePath,
            modifiedTime: item.modifiedTime,
            md5Checksum: item.md5Checksum
          });
          mainWindow.webContents.send('download-scan-progress', filesToDownload.length);
        }
      }
    }

    const rootState = selectionMap[rootId] || { checked: true };
    if (rootState.checked || rootState.indeterminate) {
      await scanFolder(rootId, '', selectionMap);
    }

    if (currentDownloadTask.cancelled) {
      mainWindow.webContents.send('download-cancelled');
      currentDownloadTask = null;
      return { status: 'cancelled' };
    }

    const totalFiles = filesToDownload.length;
    mainWindow.webContents.send('download-queue-ready', { totalFiles });

    // Stage 2: Downloading files

    async function downloadFile(i) {
      if (currentDownloadTask.cancelled) return;

      const file = filesToDownload[i];

      if (file.isShortcut) {
        try {
          const targetMeta = await executeWithRetry(async () => {
            return await drive.files.get({
              fileId: file.id,
              fields: 'size, exportLinks, modifiedTime, md5Checksum',
              supportsAllDrives: true
            });
          }, 3, 1000);
          file.size = parseInt(targetMeta.data.size || 0, 10);
          file.exportLinks = targetMeta.data.exportLinks;
          file.modifiedTime = targetMeta.data.modifiedTime;
          file.md5Checksum = targetMeta.data.md5Checksum;
        } catch (metaErr) {
          console.error(`Failed to fetch metadata for shortcut target ${file.id}:`, metaErr);
        }
      }

      const targetLocalPath = resolveSafeLocalPath(jobDestPath, file.relativePath);
      const tmpPath = targetLocalPath + '.tmp';
      
      // Resume / Skip Check:
      // If file already exists locally, compare its size and modification time with Google Drive.
      let shouldSkip = false;
      if (fs.existsSync(targetLocalPath)) {
        const isWorkspace = workspaceMimeTypes[file.mimeType] !== undefined;
        const isGoogleCloudOnly = isGoogleCloudOnlyMime(file.mimeType);
        try {
          const stats = fs.statSync(targetLocalPath);
          
          let mtimeMatches = false;
          if (file.modifiedTime) {
            const driveMtime = new Date(file.modifiedTime).getTime();
            const localMtime = stats.mtime.getTime();
            // Compare within 2 seconds to account for filesystem precision differences (e.g. FAT/exFAT)
            mtimeMatches = Math.abs(localMtime - driveMtime) < 2000;
          }

          if (isWorkspace || isGoogleCloudOnly) {
            // Workspace files & cloud-only shortcuts: skip if they exist (size > 0) AND modification times match
            if (stats.size > 0 && mtimeMatches) {
              shouldSkip = true;
            }
          } else {
            // Regular files: skip if size matches AND modification times match
            if (stats.size === file.size && mtimeMatches) {
              shouldSkip = true;
            }
          }
        } catch (statErr) {
          console.error(`Failed to stat local file ${file.name}:`, statErr);
        }
      }

      if (shouldSkip) {
        mainWindow.webContents.send('download-file-start', {
          index: i,
          id: file.id,
          parentId: file.parentId,
          name: file.name,
          localName: file.localName,
          size: file.size,
          relativePath: file.relativePath
        });
        mainWindow.webContents.send('download-file-complete', {
          index: i,
          success: true,
          skipped: true
        });
        return;
      }

      const relativeDestDir = path.dirname(targetLocalPath);
      // Create local folder structure
      if (!fs.existsSync(relativeDestDir)) {
        fs.mkdirSync(relativeDestDir, { recursive: true });
      }

      const isGoogleCloudOnly = isGoogleCloudOnlyMime(file.mimeType);

      if (isGoogleCloudOnly) {
        // Notify UI of active file download
        mainWindow.webContents.send('download-file-start', {
          index: i,
          id: file.id,
          parentId: file.parentId,
          name: file.name,
          localName: file.localName,
          size: file.size,
          relativePath: file.relativePath
        });
        
        try {
          const urlContent = `[InternetShortcut]\r\nURL=https://drive.google.com/open?id=${file.id}\r\n`;
          fs.writeFileSync(tmpPath, urlContent, 'utf8');
          
          if (currentDownloadTask.cancelled) {
            try {
              if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            } catch (_) {}
            throw new Error('Cancelled');
          }

          fs.renameSync(tmpPath, targetLocalPath);
          if (file.modifiedTime) {
            try {
              const driveMtime = new Date(file.modifiedTime);
              fs.utimesSync(targetLocalPath, driveMtime, driveMtime);
            } catch (utimesErr) {
              console.error(`Failed to set modification time for ${targetLocalPath}:`, utimesErr);
            }
          }
          mainWindow.webContents.send('download-file-complete', {
            index: i,
            success: true
          });
        } catch (err) {
          try {
            if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
          } catch (_) {}
          console.error(`Failed to write shortcut file for ${file.name}:`, err);
          mainWindow.webContents.send('download-file-complete', {
            index: i,
            success: false,
            error: err.message
          });
        }
        return;
      }

      // Notify UI of active file download
      mainWindow.webContents.send('download-file-start', {
        index: i,
        id: file.id,
        parentId: file.parentId,
        name: file.name,
        localName: file.localName,
        size: file.size,
        relativePath: file.relativePath
      });

      try {
        await executeWithRetry(async () => {
          if (currentDownloadTask.cancelled) {
            throw new Error('Cancelled');
          }

          const isWorkspace = workspaceMimeTypes[file.mimeType] !== undefined;
          let responseStream;

          if (isWorkspace) {
            const formats = workspaceMimeTypes[file.mimeType];
            const exportFormat = file.mimeType === 'application/vnd.google-apps.document'
              ? (config.exportFormatDocs || 'docx')
              : file.mimeType === 'application/vnd.google-apps.spreadsheet'
                ? (config.exportFormatSheets || 'xlsx')
                : file.mimeType === 'application/vnd.google-apps.drawing'
                  ? (config.exportFormatDrawings || 'png')
                  : (config.exportFormatSlides || 'pptx');
            
            const targetMime = formats[exportFormat];
            
            if (file.exportLinks && file.exportLinks[targetMime]) {
              const exportUrl = file.exportLinks[targetMime];
              const oauth2Client = drive.context._options.auth;
              const response = await oauth2Client.request({
                url: exportUrl,
                responseType: 'stream'
              });
              responseStream = response.data;
            } else {
              const response = await drive.files.export(
                { fileId: file.id, mimeType: targetMime },
                { responseType: 'stream' }
              );
              responseStream = response.data;
            }
          } else {
            const response = await drive.files.get(
              { fileId: file.id, alt: 'media', supportsAllDrives: true },
              { responseType: 'stream' }
            );
            responseStream = response.data;
          }

          // Use atomic writing: write to a .tmp file first
          const fileWriter = fs.createWriteStream(tmpPath);
          responseStream.pipe(fileWriter);

          let downloadedBytes = 0;
          
          await new Promise((resolve, reject) => {
            responseStream.on('data', (chunk) => {
              if (currentDownloadTask && currentDownloadTask.cancelled) {
                responseStream.destroy();
                fileWriter.destroy();
                try {
                  if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
                } catch (_) {}
                reject(new Error('Cancelled'));
                return;
              }

              downloadedBytes += chunk.length;
              
              // Only send progress updates for non-workspace files that have an actual size
              if (file.size > 0) {
                mainWindow.webContents.send('download-file-progress', {
                  index: i,
                  downloadedBytes,
                  totalBytes: file.size
                });
              }
            });

            fileWriter.on('finish', resolve);
            fileWriter.on('error', (err) => {
              try {
                if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
              } catch (_) {}
              reject(err);
            });
          });

          // Rename tmpPath to final targetLocalPath upon successful completion
          if (currentDownloadTask.cancelled) {
            try {
              if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            } catch (_) {}
            throw new Error('Cancelled');
          }

          fs.renameSync(tmpPath, targetLocalPath);
          if (file.modifiedTime) {
            try {
              const driveMtime = new Date(file.modifiedTime);
              fs.utimesSync(targetLocalPath, driveMtime, driveMtime);
            } catch (utimesErr) {
              console.error(`Failed to set modification time for ${targetLocalPath}:`, utimesErr);
            }
          }
        }, 3, 1000);

        mainWindow.webContents.send('download-file-complete', {
          index: i,
          success: true
        });

      } catch (fileErr) {
        // Cleanup tmp file if failed
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch (_) {}

        if (fileErr.message === 'Cancelled' || (currentDownloadTask && currentDownloadTask.cancelled)) {
          throw fileErr;
        }

        console.error(`Failed downloading ${file.name} after retries:`, fileErr);
        mainWindow.webContents.send('download-file-complete', {
          index: i,
          success: false,
          error: fileErr.message
        });
      }
    }

    // Concurrency Worker Pool
    const MAX_CONCURRENT_DOWNLOADS = 3;
    const indices = Array.from({ length: totalFiles }, (_, i) => i);

    async function worker() {
      while (indices.length > 0 && !currentDownloadTask.cancelled) {
        const i = indices.shift();
        try {
          await downloadFile(i);
        } catch (workerErr) {
          if (workerErr.message === 'Cancelled' || (currentDownloadTask && currentDownloadTask.cancelled)) {
            break;
          }
        }
      }
    }

    const workers = [];
    const activeConcurrency = Math.min(MAX_CONCURRENT_DOWNLOADS, totalFiles);
    for (let w = 0; w < activeConcurrency; w++) {
      workers.push(worker());
    }

    await Promise.all(workers);

    if (currentDownloadTask.cancelled) {
      mainWindow.webContents.send('download-cancelled');
      currentDownloadTask = null;
      return { status: 'cancelled' };
    }

    mainWindow.webContents.send('download-success');
    currentDownloadTask = null;
    return { status: 'completed' };

  } catch (err) {
    console.error('Download queue failed:', err);
    mainWindow.webContents.send('download-error', err.message);
    currentDownloadTask = null;
    throw err;
  }
});

ipcMain.handle('cancel-download', () => {
  if (currentDownloadTask) {
    currentDownloadTask.cancelled = true;
    return { success: true };
  }
  return { success: false };
});

// --- LISTER STATE ---
let currentListerTask = null;

// Helper to escape values for RFC 4180 CSV compliance
function escapeCSV(val) {
  if (val === undefined || val === null) return '';
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// Handler for recursive file/folder scanning and CSV export
ipcMain.handle('start-lister-scan', async (event, { targetId }) => {
  if (currentListerTask) {
    throw new Error('A metadata scan is already in progress.');
  }

  currentListerTask = { cancelled: false };

  try {
    const drive = await getDriveClient();
    const driveName = await fetchFolderName(drive, targetId);

    mainWindow.webContents.send('lister-started');
    mainWindow.webContents.send('lister-saving'); // Temporarily show "Waiting..." UI

    // Prompt user to save the CSV file BEFORE scanning
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Drive List CSV',
      defaultPath: path.join(app.getPath('downloads'), `${sanitizeFilename(driveName)}_drive_list.csv`),
      filters: [{ name: 'CSV Files', extensions: ['csv'] }]
    });

    if (result.canceled || !result.filePath) {
      mainWindow.webContents.send('lister-cancelled-save');
      currentListerTask = null;
      return { status: 'cancelled-save' };
    }

    // Now restart the UI state to Scanning
    mainWindow.webContents.send('lister-started');

    const csvStream = fs.createWriteStream(result.filePath, 'utf8');
    const headers = [
      'ID', 'Name', 'Relative Path', 'Type', 'Mime Type', 'Size (Bytes)',
      'Owner Name', 'Owner Email', 'Created Time', 'Modified Time', 'Parent ID', 'Drive Link'
    ];
    csvStream.write(headers.join(',') + '\r\n');

    let itemsCount = 0;
    const scannedFolderIds = new Set();
    const folderQueue = [ { id: targetId, relPath: '' } ];
    let activeWorkers = 0;

    async function processFolder({ id: folderId, relPath: currentRelPath }) {
      if (scannedFolderIds.has(folderId)) return;
      scannedFolderIds.add(folderId);

      let pageToken = null;
      let folderContents = [];

      do {
        if (currentListerTask.cancelled) break;

        const safeFolderId = folderId.replace(/[^a-zA-Z0-9_-]/g, '');
        const response = await executeWithRetry(async () => {
          return await drive.files.list({
            q: `'${safeFolderId}' in parents and trashed = false`,
            pageSize: 1000,
            fields: 'nextPageToken, files(id, name, mimeType, size, owners(displayName, emailAddress), parents, createdTime, modifiedTime, shortcutDetails)',
            supportsAllDrives: true,
            includeItemsFromAllDrives: true,
            pageToken: pageToken
          });
        }, 10, 1000); // Higher retry count to gracefully handle concurrency limits

        if (response.data.files) {
          folderContents = folderContents.concat(response.data.files);
        }
        pageToken = response.data.nextPageToken;
      } while (pageToken);

      if (currentListerTask.cancelled) return;

      const rows = [];
      for (const item of folderContents) {
        const isShortcut = item.mimeType === 'application/vnd.google-apps.shortcut';
        const targetMimeType = isShortcut && item.shortcutDetails ? item.shortcutDetails.targetMimeType : null;
        const targetId = isShortcut && item.shortcutDetails ? item.shortcutDetails.targetId : item.id;
        const isFolder = item.mimeType === 'application/vnd.google-apps.folder' || targetMimeType === 'application/vnd.google-apps.folder';

        let ownerName = '';
        let ownerEmail = '';
        if (item.owners && item.owners.length > 0) {
          ownerName = item.owners[0].displayName || '';
          ownerEmail = item.owners[0].emailAddress || '';
        }

        const relativePath = path.join(currentRelPath, sanitizeFilename(item.name));
        const itemType = isFolder ? 'Folder' : 'File';
        const itemSize = isFolder ? '' : (item.size || '0');
        const driveLink = `https://drive.google.com/open?id=${item.id}`;

        rows.push([
          item.id,
          item.name,
          relativePath,
          itemType,
          isShortcut ? (targetMimeType || item.mimeType) : item.mimeType,
          itemSize,
          ownerName,
          ownerEmail,
          item.createdTime || '',
          item.modifiedTime || '',
          folderId,
          driveLink
        ].map(escapeCSV).join(','));

        itemsCount++;

        if (isFolder) {
          folderQueue.push({ id: targetId, relPath: relativePath });
        }
      }

      if (rows.length > 0 && !currentListerTask.cancelled) {
        csvStream.write(rows.join('\r\n') + '\r\n');
      }

      // Update UI with progress
      mainWindow.webContents.send('lister-progress', {
        itemsCount: itemsCount,
        foldersScanned: scannedFolderIds.size
      });
    }

    async function processQueue() {
      while (!currentListerTask.cancelled) {
        if (folderQueue.length === 0) {
          if (activeWorkers === 0) {
            return;
          } else {
            await new Promise(resolve => setTimeout(resolve, 100));
            continue;
          }
        }
        
        const task = folderQueue.shift();
        activeWorkers++;
        try {
          await processFolder(task);
        } catch (e) {
          if (e.message !== 'Cancelled' && (!currentListerTask || !currentListerTask.cancelled)) {
            console.error('Folder scan error', e);
          }
        } finally {
          activeWorkers--;
        }
      }
    }

    const MAX_CONCURRENCY = 8;
    const workers = [];
    for (let i = 0; i < MAX_CONCURRENCY; i++) {
      workers.push(processQueue());
    }

    await Promise.all(workers);

    csvStream.end();

    if (currentListerTask.cancelled) {
      mainWindow.webContents.send('lister-cancelled');
      currentListerTask = null;
      try { fs.unlinkSync(result.filePath); } catch (_) {}
      return { status: 'cancelled' };
    }

    if (itemsCount === 0) {
      mainWindow.webContents.send('lister-empty');
      currentListerTask = null;
      try { fs.unlinkSync(result.filePath); } catch (_) {}
      return { status: 'empty' };
    }

    mainWindow.webContents.send('lister-success', result.filePath);
    currentListerTask = null;
    return { status: 'completed', filePath: result.filePath };

  } catch (err) {
    console.error('Lister scan failed:', err);
    mainWindow.webContents.send('lister-error', err.message);
    currentListerTask = null;
    throw err;
  }
});

ipcMain.handle('cancel-lister-scan', () => {
  if (currentListerTask) {
    currentListerTask.cancelled = true;
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('show-item-in-folder', async (event, filePath) => {
  shell.showItemInFolder(filePath);
  return true;
});

ipcMain.handle('open-path', async (event, filePath) => {
  const err = await shell.openPath(filePath);
  if (err) {
    throw new Error(err);
  }
  return true;
});


async function cleanupTmpFiles() {
  try {
    const destPath = configManager.get('downloadPath');
    if (!destPath || !fs.existsSync(destPath)) return;
    async function walk(dir) {
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath).catch(()=>{});
        } else if (entry.name.endsWith('.tmp')) {
          fs.promises.unlink(fullPath).catch(()=>{});
        }
      }
    }
    walk(destPath).catch(()=>{});
  } catch (err) {
    console.error('Tmp cleanup error:', err);
  }
}
