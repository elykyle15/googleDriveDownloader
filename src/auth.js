import { escapeHtml } from './utils.js';

// --- STATE ---
let appConfig = null;
let currentAuthStatus = { authenticated: false, user: null };

// --- DOM ELEMENTS ---
const statusPill = document.getElementById('status-pill');
const statusText = statusPill.querySelector('.status-text');

// Connect Tab elements
const authStatusCard = document.getElementById('auth-status-card');
const unauthSection = authStatusCard.querySelector('.auth-card-unauth');
const authSection = authStatusCard.querySelector('.auth-card-auth');
const userAvatarInitials = document.getElementById('user-avatar-initials');
const userDisplayName = document.getElementById('user-display-name');
const userEmailAddress = document.getElementById('user-email-address');
const btnLogin = document.getElementById('btn-login');
const btnLogout = document.getElementById('btn-logout');

const driveSelectorCard = document.getElementById('drive-selector-card');
const tabToggleCustom = document.getElementById('tab-toggle-custom');
const tabToggleList = document.getElementById('tab-toggle-list');
const formCustomId = document.getElementById('form-custom-id');
const formListSelect = document.getElementById('form-list-select');
const driveIdInput = document.getElementById('drive-id-input');
const btnExploreCustom = document.getElementById('btn-explore-custom');
const driveListSelect = document.getElementById('drive-list-select');
const btnExploreList = document.getElementById('btn-explore-list');

// Settings elements
const settingsClientId = document.getElementById('settings-client-id');
const settingsClientSecret = document.getElementById('settings-client-secret');
const settingsDownloadPath = document.getElementById('settings-download-path');
const btnSelectDownloadPath = document.getElementById('btn-select-download-path');
const settingsExportDocs = document.getElementById('settings-export-docs');
const settingsExportSheets = document.getElementById('settings-export-sheets');
const settingsExportSlides = document.getElementById('settings-export-slides');
const settingsExportDrawings = document.getElementById('settings-export-drawings');
const settingsUseTimestamp = document.getElementById('settings-use-timestamp');
const settingsShortcutLinkOnly = document.getElementById('settings-shortcut-link-only');
const settingsAppendIdDuplicates = document.getElementById('settings-append-id-duplicates');
const settingsAppendIdAll = document.getElementById('settings-append-id-all');
const btnSaveSettings = document.getElementById('btn-save-settings');
const toastSaveSuccess = document.getElementById('settings-save-success');
const toastSaveError = document.getElementById('settings-save-error');
const btnImportCredentialsJson = document.getElementById('btn-import-credentials-json');
const btnResetAuth = document.getElementById('btn-reset-auth');

// Nav items
const navExplorer = document.getElementById('nav-explorer');
const navLister = document.getElementById('nav-lister');
const explorerDestPath = document.getElementById('explorer-dest-path');
const tipLink = document.getElementById('tip-link');

// --- EXPORTED FUNCTIONS ---

export async function initAuthAndSettings(onExploreCallback) {
  // Load configuration
  await refreshConfig();

  // Setup tab toggles for selector form
  tabToggleCustom.addEventListener('click', () => {
    tabToggleCustom.classList.add('active');
    tabToggleCustom.setAttribute('aria-selected', 'true');
    tabToggleList.classList.remove('active');
    tabToggleList.setAttribute('aria-selected', 'false');
    formCustomId.classList.remove('hidden');
    formListSelect.classList.add('hidden');
  });

  tabToggleList.addEventListener('click', () => {
    tabToggleList.classList.add('active');
    tabToggleList.setAttribute('aria-selected', 'true');
    tabToggleCustom.classList.remove('active');
    tabToggleCustom.setAttribute('aria-selected', 'false');
    formCustomId.classList.add('hidden');
    formListSelect.classList.remove('hidden');
    loadSharedDrivesDropdown();
  });

  // Explore button inputs watcher
  driveIdInput.addEventListener('input', () => {
    // Enable explorer even for empty ID (will represent My Drive root)
    btnExploreCustom.removeAttribute('disabled');
  });

  // Custom ID exploration trigger
  btnExploreCustom.addEventListener('click', () => {
    const value = driveIdInput.value.trim();
    // Default empty to 'root' (My Drive)
    const targetId = value === '' ? 'root' : value;
    onExploreCallback(targetId);
  });

  // Dropdown list exploration trigger
  btnExploreList.addEventListener('click', () => {
    const targetId = driveListSelect.value;
    if (targetId) {
      onExploreCallback(targetId);
    }
  });

  // Login click handler
  btnLogin.addEventListener('click', async () => {
    if (!appConfig.clientId || !appConfig.clientSecret) {
      alert('Please configure GCP OAuth Client ID and Secret in the GCP Settings tab first.');
      return;
    }
    btnLogin.disabled = true;
    btnLogin.innerHTML = `<svg class="spinner-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin 1s linear infinite;"><circle cx="12" cy="12" r="10"/><path d="M12 2v4"/></svg> Authenticating...`;

    try {
      await window.api.startOAuth();
      await checkAuthentication();
    } catch (err) {
      console.error(err);
      alert('Authentication failed: ' + err.message);
    } finally {
      btnLogin.disabled = false;
      btnLogin.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M13.8 12H3"/>
        </svg> Sign in with Google`;
    }
  });

  // Logout click handler
  btnLogout.addEventListener('click', async () => {
    if (confirm('Are you sure you want to sign out?')) {
      await window.api.logout();
      await checkAuthentication();
    }
  });

  // Save Settings handler
  btnSaveSettings.addEventListener('click', async () => {
    const newConfig = {
      clientId: settingsClientId.value.trim(),
      clientSecret: settingsClientSecret.value.trim(),
      downloadPath: settingsDownloadPath.value.trim(),
      exportFormatDocs: settingsExportDocs.value,
      exportFormatSheets: settingsExportSheets.value,
      exportFormatSlides: settingsExportSlides.value,
      exportFormatDrawings: settingsExportDrawings.value,
      useTimestampFolders: settingsUseTimestamp.checked,
      shortcutLinkOnly: settingsShortcutLinkOnly.checked,
      appendDocIdToAll: settingsAppendIdAll.checked
    };

    try {
      appConfig = await window.api.saveConfig(newConfig);
      showToast(toastSaveSuccess);
      await refreshConfig();
      await checkAuthentication(); // re-verify with new credentials
    } catch (err) {
      showToast(toastSaveError);
    }
  });

  // Folder Dialog chooser
  btnSelectDownloadPath.addEventListener('click', async () => {
    const selectedPath = await window.api.selectDownloadDir();
    if (selectedPath) {
      settingsDownloadPath.value = selectedPath;
    }
  });

  // Import Credentials JSON file chooser
  btnImportCredentialsJson.addEventListener('click', async () => {
    try {
      const credentials = await window.api.selectCredentialsJson();
      if (credentials) {
        settingsClientId.value = credentials.clientId;
        settingsClientSecret.value = credentials.clientSecret;
      }
    } catch (err) {
      console.error('Failed to import credentials JSON file:', err);
      alert('Failed to import credentials file: ' + err.message);
    }
  });

  // Reset Auth handler
  btnResetAuth.addEventListener('click', async () => {
    if (confirm('Are you sure you want to reset all credentials and sign out? This will delete your Client ID, Client Secret, and authorization token.')) {
      try {
        const resetConfig = {
          clientId: '',
          clientSecret: '',
          refreshToken: ''
        };
        appConfig = await window.api.saveConfig(resetConfig);
        await refreshConfig();
        await checkAuthentication();
        alert('Application credentials and authentication state have been reset.');
      } catch (err) {
        alert('Failed to reset: ' + err.message);
      }
    }
  });

  // Initial authentication check
  await checkAuthentication();
}

export async function refreshConfig() {
  appConfig = await window.api.getConfig();

  // Populate settings form fields
  settingsClientId.value = appConfig.clientId || '';
  settingsClientSecret.value = appConfig.clientSecret || '';
  settingsDownloadPath.value = appConfig.downloadPath || '';
  settingsExportDocs.value = appConfig.exportFormatDocs || 'docx';
  settingsExportSheets.value = appConfig.exportFormatSheets || 'xlsx';
  settingsExportSlides.value = appConfig.exportFormatSlides || 'pptx';
  settingsExportDrawings.value = appConfig.exportFormatDrawings || 'png';
  settingsUseTimestamp.checked = appConfig.useTimestampFolders === true;
  settingsShortcutLinkOnly.checked = appConfig.shortcutLinkOnly === true;
  if (settingsAppendIdDuplicates) {
    settingsAppendIdDuplicates.checked = true;
    settingsAppendIdDuplicates.disabled = true;
  }
  if (settingsAppendIdAll) {
    settingsAppendIdAll.checked = appConfig.appendDocIdToAll === true;
  }

  // Update Explorer status save destination
  explorerDestPath.innerText = appConfig.downloadPath || 'Not configured';
  explorerDestPath.title = appConfig.downloadPath || '';

  // Enable custom explore button immediately if configured
  btnExploreCustom.removeAttribute('disabled');
}

export async function checkAuthentication() {
  currentAuthStatus = await window.api.checkAuth();

  if (currentAuthStatus.authenticated) {
    // Connection Pill
    statusPill.className = 'connection-status-pill connected';
    statusText.innerText = 'Connected';

    // Toggle panels
    unauthSection.classList.add('hidden');
    authSection.classList.remove('hidden');

    // Populate user profile info
    const name = currentAuthStatus.user.displayName || 'Google User';
    const email = currentAuthStatus.user.emailAddress || 'Connected';
    userDisplayName.innerText = name;
    userEmailAddress.innerText = email;
    userAvatarInitials.innerText = name.charAt(0).toUpperCase();

    // Enable explorer navigation and selector layout
    navExplorer.removeAttribute('disabled');
    navLister.removeAttribute('disabled');
    driveSelectorCard.classList.remove('disabled');

    // Enable list exploration by default
    btnExploreList.removeAttribute('disabled');

    // Only show tip widget for non-academic (.edu) authenticated users
    const isEdu = email.toLowerCase().endsWith('.edu');
    if (isEdu) {
      tipLink.classList.add('hidden');
    } else {
      tipLink.classList.remove('hidden');
    }
  } else {
    // Connection Pill
    statusPill.className = 'connection-status-pill disconnected';
    statusText.innerText = 'Disconnected';

    // Toggle panels
    unauthSection.classList.remove('hidden');
    authSection.classList.add('hidden');

    // Disable explorer navigation and selector layout
    navExplorer.setAttribute('disabled', 'true');
    navLister.setAttribute('disabled', 'true');
    driveSelectorCard.classList.add('disabled');
    btnExploreList.setAttribute('disabled', 'true');

    // Hide tip widget if disconnected
    tipLink.classList.add('hidden');
  }
  return currentAuthStatus.authenticated;
}

// --- PRIVATE HELPERS ---

async function loadSharedDrivesDropdown() {
  driveListSelect.innerHTML = `<option value="" disabled selected>Loading Shared Drives...</option>`;

  try {
    const sharedDrives = await window.api.listSharedDrives();

    if (sharedDrives.length === 0) {
      driveListSelect.innerHTML = `<option value="" disabled>No Shared Drives found</option>`;
      btnExploreList.setAttribute('disabled', 'true');
      return;
    }

    driveListSelect.innerHTML = sharedDrives.map(drive =>
      `<option value="${drive.id}">${escapeHtml(drive.name)}</option>`
    ).join('');

    btnExploreList.removeAttribute('disabled');
  } catch (err) {
    console.error('Failed to load shared drives list dropdown:', err);
    driveListSelect.innerHTML = `<option value="" disabled>Error loading drives: ${escapeHtml(err.message)}</option>`;
    btnExploreList.setAttribute('disabled', 'true');
  }
}

function showToast(element) {
  element.classList.remove('hidden');
  setTimeout(() => {
    element.classList.add('hidden');
  }, 4000);
}

