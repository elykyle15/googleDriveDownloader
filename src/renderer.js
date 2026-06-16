import { initAuthAndSettings } from './auth.js';
import { loadExplorer, getSelectionState } from './explorer.js';
import { initDownloadController } from './download.js';
import { initListerController } from './lister.js';

// --- TAB NAVIGATION SYSTEM ---
const navItems = document.querySelectorAll('.nav-item');
const tabContents = document.querySelectorAll('.tab-content');

export function switchTab(tabId) {
  // Deactivate all nav buttons and views
  navItems.forEach(btn => {
    if (btn.getAttribute('data-tab') === tabId) {
      btn.classList.add('active');
      btn.setAttribute('aria-current', 'page');
    } else {
      btn.classList.remove('active');
      btn.removeAttribute('aria-current');
    }
  });

  tabContents.forEach(section => {
    if (section.id === `tab-${tabId}`) {
      section.classList.add('active');
    } else {
      section.classList.remove('active');
    }
  });
}

function initNavigation() {
  navItems.forEach(item => {
    item.addEventListener('click', () => {
      // Don't click if disabled
      if (item.hasAttribute('disabled')) return;
      
      const tabId = item.getAttribute('data-tab');
      switchTab(tabId);
    });
  });
}

// --- INITIALIZE APPLICATION ---
document.addEventListener('DOMContentLoaded', async () => {
  // 0. One-time disclaimer popup check
  const disclaimerModal = document.getElementById('disclaimer-modal');
  const btnAcceptDisclaimer = document.getElementById('btn-accept-disclaimer');
  
  if (!localStorage.getItem('gdrive_disclaimer_accepted')) {
    disclaimerModal.classList.remove('hidden');
    btnAcceptDisclaimer.focus();
    
    // Focus trap: since accept button is the only focusable item, keep focus on it.
    const trapFocus = (e) => {
      if (!disclaimerModal.classList.contains('hidden') && e.key === 'Tab') {
        e.preventDefault();
        btnAcceptDisclaimer.focus();
      }
    };
    document.addEventListener('keydown', trapFocus);

    btnAcceptDisclaimer.addEventListener('click', () => {
      localStorage.setItem('gdrive_disclaimer_accepted', 'true');
      disclaimerModal.classList.add('hidden');
      document.removeEventListener('keydown', trapFocus);
    });
  }

  // 1. Initialize tabs navigation
  initNavigation();

  // 2. Initialize Auth & Settings
  // Define callback when user clicks "Explore" in the connect tab
  await initAuthAndSettings((targetId) => {
    // Enable explorer nav button
    const navExplorer = document.getElementById('nav-explorer');
    navExplorer.removeAttribute('disabled');
    
    // Switch to explorer tab
    switchTab('explorer');
    
    // Load directory tree
    loadExplorer(targetId);
  });

  // 3. Initialize Download Controller
  // Define callback to allow downloads controller to force switch tab
  initDownloadController((targetTabId) => {
    const navDownloads = document.getElementById('nav-downloads');
    navDownloads.removeAttribute('disabled');
    switchTab(targetTabId);
  });

  // 3b. Initialize Lister Controller
  initListerController((targetTabId) => {
    switchTab(targetTabId);
  });

  // 4. Bind "Start Download" button in explorer
  const btnStartDownload = document.getElementById('btn-start-download');
  btnStartDownload.addEventListener('click', async () => {
    btnStartDownload.disabled = true;
    
    try {
      const { rootId, selectionMap } = getSelectionState();
      
      // Call main process download queue
      await window.api.startDownload(rootId, selectionMap);
    } catch (err) {
      console.error('Download trigger failed:', err);
      alert('Failed to start download: ' + err.message);
    } finally {
      btnStartDownload.disabled = false;
    }
  });
});
