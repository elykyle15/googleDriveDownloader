import { escapeHtml, formatBytes } from './utils.js';

// --- STATE ---
let rootFolderId = null;
let selectionMap = {}; // id -> { checked: boolean, indeterminate: boolean }
let parentMap = {};    // childId -> parentId
let folderChildrenMap = {}; // folderId -> [childItems]
let expandedFolders = new Set();
let filesCount = 0;
let foldersCount = 0;

// SVGs for Icons
const folderSvg = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="node-icon folder">
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
  </svg>
`;

const fileSvg = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="node-icon file">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
    <polyline points="14 2 14 8 20 8"/>
  </svg>
`;

// --- DOM ELEMENTS ---
const treeContainer = document.getElementById('explorer-tree-container');
const explorerTitle = document.getElementById('explorer-title');
const explorerBreadcrumbs = document.getElementById('explorer-breadcrumbs');
const checkboxSelectAll = document.getElementById('checkbox-select-all');
const selectionCountText = document.getElementById('selection-count-text');
const btnStartDownload = document.getElementById('btn-start-download');
const btnExpandAll = document.getElementById('btn-expand-all');
const btnCollapseAll = document.getElementById('btn-collapse-all');
const btnRefreshTree = document.getElementById('btn-refresh-tree');

// --- EXPORTED FUNCTIONS ---

export async function loadExplorer(targetId) {
  rootFolderId = targetId;
  selectionMap = {};
  parentMap = {};
  folderChildrenMap = {};
  expandedFolders.clear();
  
  treeContainer.innerHTML = `
    <div class="tree-loading-skeleton">
      <div class="skeleton-line"></div>
      <div class="skeleton-line"></div>
      <div class="skeleton-line"></div>
      <div class="skeleton-line"></div>
    </div>
  `;

  try {
    // 1. Get Root Name
    const rootName = await window.api.getFolderName(rootFolderId);
    explorerTitle.innerText = rootName;
    
    // Reset breadcrumbs
    explorerBreadcrumbs.innerHTML = `<button class="crumb active" style="background: transparent; border: none; cursor: pointer; font: inherit; padding: 0; color: inherit;" aria-label="Go to root folder ${escapeHtml(rootName)}">${escapeHtml(rootName)}</button>`;
    explorerBreadcrumbs.querySelector('.crumb').addEventListener('click', () => loadExplorer(targetId));

    // 2. Fetch Root Directory
    const contents = await window.api.listFolder(rootFolderId);
    folderChildrenMap[rootFolderId] = contents;

    treeContainer.innerHTML = '';
    checkboxSelectAll.checked = false;
    checkboxSelectAll.indeterminate = false;

    if (contents.length === 0) {
      treeContainer.innerHTML = `<div style="text-align: center; color: var(--text-muted); padding: 40px; font-size: 14px;">This folder is empty.</div>`;
      updateSelectionSummary();
      return;
    }

    // Initialize root selection state in map (default to unchecked)
    selectionMap[rootFolderId] = { checked: false, indeterminate: false };

    // 3. Render Root Elements
    contents.forEach(item => {
      parentMap[item.id] = rootFolderId;
      const nodeEl = createNodeDom(item);
      treeContainer.appendChild(nodeEl);
    });

    updateSelectionSummary();
    setupGlobalEventHandlers();

  } catch (err) {
    console.error('Explorer failed to load:', err);
    treeContainer.innerHTML = `<div style="text-align: center; color: var(--color-error); padding: 40px; font-size: 14px;">Failed to load folder: ${escapeHtml(err.message)}</div>`;
  }
}

export function getSelectionState() {
  return {
    rootId: rootFolderId,
    selectionMap: selectionMap
  };
}

// --- CORE LOGIC ---

let globalHandlersSetup = false;

function setupGlobalEventHandlers() {
  if (globalHandlersSetup) return;
  globalHandlersSetup = true;

  // Global Select All Checkbox
  checkboxSelectAll.onclick = function() {
    const isChecked = this.checked;
    
    // Set root ID state
    selectionMap[rootFolderId] = { checked: isChecked, indeterminate: false };
    
    // Propagate state down to all visible elements in the selectionMap
    Object.keys(selectionMap).forEach(id => {
      selectionMap[id] = { checked: isChecked, indeterminate: false };
    });

    // Re-sync all checkboxes rendered in DOM
    const allCheckboxes = treeContainer.querySelectorAll('.node-checkbox');
    allCheckboxes.forEach(cb => {
      cb.checked = isChecked;
      cb.indeterminate = false;
      const customLabel = cb.closest('.custom-checkbox');
      if (customLabel) customLabel.classList.remove('indeterminate');
    });

    updateSelectionSummary();
  };

  // Expand All visible folders
  btnExpandAll.onclick = () => {
    const folderRows = treeContainer.querySelectorAll('.tree-node[data-type="folder"]');
    folderRows.forEach(async (row) => {
      const id = row.getAttribute('data-id');
      const targetId = row.getAttribute('data-target-id') || id;
      const toggleBtn = row.querySelector('.node-toggle-btn');
      if (toggleBtn && !toggleBtn.classList.contains('expanded')) {
        await expandFolderNode(row, id, targetId, toggleBtn);
      }
    });
  };

  // Collapse All visible folders
  btnCollapseAll.onclick = () => {
    const expandedToggles = treeContainer.querySelectorAll('.node-toggle-btn.expanded');
    expandedToggles.forEach(toggleBtn => {
      const row = toggleBtn.closest('.tree-node');
      const childrenContainer = row.querySelector('.node-children');
      toggleBtn.classList.remove('expanded');
      childrenContainer.classList.remove('visible');
      const id = row.getAttribute('data-id');
      expandedFolders.delete(id);
      updateToggleAria(toggleBtn, false);
    });
  };

  // Refresh tree
  btnRefreshTree.onclick = () => {
    if (rootFolderId) {
      loadExplorer(rootFolderId);
    }
  };
}

function createNodeDom(item) {
  const isShortcut = item.mimeType === 'application/vnd.google-apps.shortcut';
  const isFolder = item.mimeType === 'application/vnd.google-apps.folder' || 
    (isShortcut && item.shortcutDetails && item.shortcutDetails.targetMimeType === 'application/vnd.google-apps.folder');

  const nodeEl = document.createElement('div');
  nodeEl.className = 'tree-node';
  nodeEl.setAttribute('data-id', item.id);
  
  const targetId = (isShortcut && item.shortcutDetails) ? item.shortcutDetails.targetId : item.id;
  nodeEl.setAttribute('data-target-id', targetId);
  nodeEl.setAttribute('data-type', isFolder ? 'folder' : 'file');

  const rowEl = document.createElement('div');
  rowEl.className = 'node-row';

  // Toggle button for folders
  if (isFolder) {
    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'node-toggle-btn';
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.setAttribute('aria-label', `Expand folder ${item.name}`);
    toggleBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
        <polyline points="9 18 15 12 9 6"/>
      </svg>
    `;
    toggleBtn.addEventListener('click', () => handleToggleFolder(nodeEl, item.id, toggleBtn));
    rowEl.appendChild(toggleBtn);
  } else {
    const placeholder = document.createElement('div');
    placeholder.className = 'node-toggle-placeholder';
    rowEl.appendChild(placeholder);
  }

  // Checkbox
  const labelEl = document.createElement('label');
  labelEl.className = 'custom-checkbox node-checkbox-label';
  
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'node-checkbox';
  checkbox.setAttribute('data-id', item.id);
  checkbox.setAttribute('aria-label', `Select ${item.name}`);

  // Sync initial checkbox state based on parent state if not set
  const parentId = parentMap[item.id];
  const parentState = selectionMap[parentId] || { checked: false, indeterminate: false };
  let initialChecked = false;
  let initialIndeterminate = false;

  if (selectionMap[item.id]) {
    initialChecked = selectionMap[item.id].checked;
    initialIndeterminate = selectionMap[item.id].indeterminate;
  } else {
    // Inherit from parent
    initialChecked = parentState.checked;
    selectionMap[item.id] = { checked: initialChecked, indeterminate: false };
  }

  checkbox.checked = initialChecked;
  checkbox.indeterminate = initialIndeterminate;
  if (initialIndeterminate) {
    labelEl.classList.add('indeterminate');
  }

  checkbox.addEventListener('change', (e) => handleCheckboxChange(item.id, e.target.checked));

  const checkmarkSpan = document.createElement('span');
  checkmarkSpan.className = 'checkmark';

  labelEl.appendChild(checkbox);
  labelEl.appendChild(checkmarkSpan);
  rowEl.appendChild(labelEl);

  // Icon Wrapper
  const iconWrapper = document.createElement('span');
  iconWrapper.className = 'node-icon-wrapper';
  iconWrapper.innerHTML = isFolder ? folderSvg : fileSvg;
  
  if (isShortcut) {
    const shortcutBadge = document.createElement('span');
    shortcutBadge.className = 'shortcut-badge';
    shortcutBadge.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
        <line x1="7" y1="17" x2="17" y2="7"></line>
        <polyline points="7 7 17 7 17 17"></polyline>
      </svg>
    `;
    iconWrapper.appendChild(shortcutBadge);
  }
  rowEl.appendChild(iconWrapper);

  // File/Folder Name
  const nameSpan = document.createElement('span');
  nameSpan.className = 'node-name';
  nameSpan.innerText = item.name;
  nameSpan.title = item.name;
  rowEl.appendChild(nameSpan);

  if (isShortcut) {
    const shortcutTag = document.createElement('span');
    shortcutTag.className = 'node-shortcut-tag';
    shortcutTag.innerText = 'Shortcut';
    rowEl.appendChild(shortcutTag);
  }

  // Size
  if (!isFolder) {
    const sizeSpan = document.createElement('span');
    sizeSpan.className = 'node-size';
    if (isShortcut) {
      sizeSpan.innerText = 'Shortcut';
    } else {
      sizeSpan.innerText = formatBytes(parseInt(item.size || 0, 10));
    }
    rowEl.appendChild(sizeSpan);
  }

  nodeEl.appendChild(rowEl);

  // Nested children container
  const childrenContainer = document.createElement('div');
  childrenContainer.className = 'node-children';
  nodeEl.appendChild(childrenContainer);

  return nodeEl;
}

function updateToggleAria(toggleBtn, isExpanded) {
  const row = toggleBtn.closest('.node-row');
  const nameSpan = row ? row.querySelector('.node-name') : null;
  const folderName = nameSpan ? nameSpan.innerText : 'folder';
  toggleBtn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
  toggleBtn.setAttribute('aria-label', isExpanded ? `Collapse folder ${folderName}` : `Expand folder ${folderName}`);
}

async function handleToggleFolder(nodeEl, folderId, toggleBtn) {
  const childrenContainer = nodeEl.querySelector('.node-children');
  const targetFolderId = nodeEl.getAttribute('data-target-id') || folderId;
  
  if (expandedFolders.has(folderId)) {
    // Collapse
    toggleBtn.classList.remove('expanded');
    childrenContainer.classList.remove('visible');
    expandedFolders.delete(folderId);
    updateToggleAria(toggleBtn, false);
  } else {
    // Expand
    await expandFolderNode(nodeEl, folderId, targetFolderId, toggleBtn);
  }
}

async function expandFolderNode(nodeEl, folderId, targetFolderId, toggleBtn) {
  const childrenContainer = nodeEl.querySelector('.node-children');
  toggleBtn.classList.add('expanded');
  childrenContainer.classList.add('visible');
  expandedFolders.add(folderId);
  updateToggleAria(toggleBtn, true);

  // If already loaded children, do not reload
  if (folderChildrenMap[folderId]) {
    return;
  }

  // First time loading children, display skeleton inside container
  childrenContainer.innerHTML = `
    <div style="padding: 10px 0 10px 20px;" class="tree-skeleton-wrapper">
      <div class="skeleton-line" style="width: 50%; height: 16px; margin-bottom: 8px;"></div>
      <div class="skeleton-line" style="width: 75%; height: 16px;"></div>
    </div>
  `;

  try {
    const contents = await window.api.listFolder(targetFolderId);
    folderChildrenMap[folderId] = contents;
    childrenContainer.innerHTML = '';

    if (contents.length === 0) {
      childrenContainer.innerHTML = `<div style="padding: 6px 20px; font-size: 12px; color: var(--text-muted);">Empty folder</div>`;
      return;
    }

    const parentState = selectionMap[folderId] || { checked: false, indeterminate: false };

    contents.forEach(child => {
      parentMap[child.id] = folderId;
      
      // Inherit selection from parent if not already set
      if (!selectionMap[child.id]) {
        selectionMap[child.id] = { checked: parentState.checked, indeterminate: false };
      }

      const childNode = createNodeDom(child);
      childrenContainer.appendChild(childNode);
    });

    // Re-verify the parent state checkbox just in case nested states shifted
    syncItemCheckboxDom(folderId);

  } catch (err) {
    console.error(`Failed to expand folder ${folderId}:`, err);
    childrenContainer.innerHTML = `<div style="padding: 6px 20px; font-size: 12px; color: var(--color-error);">Error loading folder</div>`;
  }
}

function handleCheckboxChange(itemId, isChecked) {
  // 1. Update selection map for toggled item
  selectionMap[itemId] = { checked: isChecked, indeterminate: false };

  // 2. Propagate down to loaded descendants
  propagateSelectionDown(itemId, isChecked);

  // 3. Propagate up to parents
  propagateSelectionUp(itemId);

  // 4. Update the Selection Counter UI
  updateSelectionSummary();
}

function propagateSelectionDown(itemId, isChecked) {
  const children = folderChildrenMap[itemId];
  if (!children) return; // not loaded, nothing to propagate in UI

  children.forEach(child => {
    selectionMap[child.id] = { checked: isChecked, indeterminate: false };
    
    // Sync DOM checkbox
    const cb = treeContainer.querySelector(`.node-checkbox[data-id="${child.id}"]`);
    if (cb) {
      cb.checked = isChecked;
      cb.indeterminate = false;
      const customLabel = cb.closest('.custom-checkbox');
      if (customLabel) customLabel.classList.remove('indeterminate');
    }

    // Recursively propagate
    propagateSelectionDown(child.id, isChecked);
  });
}

function propagateSelectionUp(itemId) {
  const parentId = parentMap[itemId];
  if (!parentId) {
    // We reached the root. Sync "Select All" checkbox.
    syncSelectAllCheckbox();
    return;
  }

  const siblings = folderChildrenMap[parentId];
  if (!siblings || siblings.length === 0) return;

  let allChecked = true;
  let allUnchecked = true;
  let anyIndeterminate = false;

  siblings.forEach(sibling => {
    const state = selectionMap[sibling.id] || { checked: false, indeterminate: false };
    if (state.checked) {
      allUnchecked = false;
    } else {
      allChecked = false;
    }
    if (state.indeterminate) {
      anyIndeterminate = true;
      allChecked = false;
      allUnchecked = false;
    }
  });

  let newParentChecked = false;
  let newParentIndeterminate = false;

  if (allChecked) {
    newParentChecked = true;
  } else if (allUnchecked) {
    newParentChecked = false;
  } else {
    newParentIndeterminate = true;
  }

  selectionMap[parentId] = { checked: newParentChecked, indeterminate: newParentIndeterminate };

  // Sync Parent DOM
  syncItemCheckboxDom(parentId);

  // Propagate further up
  propagateSelectionUp(parentId);
}

function syncItemCheckboxDom(itemId) {
  const cb = treeContainer.querySelector(`.node-checkbox[data-id="${itemId}"]`);
  if (!cb) return;

  const state = selectionMap[itemId] || { checked: false, indeterminate: false };
  cb.checked = state.checked;
  cb.indeterminate = state.indeterminate;

  const customLabel = cb.closest('.custom-checkbox');
  if (customLabel) {
    if (state.indeterminate) {
      customLabel.classList.add('indeterminate');
    } else {
      customLabel.classList.remove('indeterminate');
    }
  }
}

function syncSelectAllCheckbox() {
  const contents = folderChildrenMap[rootFolderId];
  if (!contents || contents.length === 0) return;

  let allChecked = true;
  let allUnchecked = true;
  let anyIndeterminate = false;

  contents.forEach(item => {
    const state = selectionMap[item.id] || { checked: false, indeterminate: false };
    if (state.checked) {
      allUnchecked = false;
    } else {
      allChecked = false;
    }
    if (state.indeterminate) {
      anyIndeterminate = true;
      allChecked = false;
      allUnchecked = false;
    }
  });

  if (allChecked) {
    checkboxSelectAll.checked = true;
    checkboxSelectAll.indeterminate = false;
    checkboxSelectAll.closest('.custom-checkbox').classList.remove('indeterminate');
  } else if (allUnchecked) {
    checkboxSelectAll.checked = false;
    checkboxSelectAll.indeterminate = false;
    checkboxSelectAll.closest('.custom-checkbox').classList.remove('indeterminate');
  } else {
    checkboxSelectAll.checked = false;
    checkboxSelectAll.indeterminate = true;
    checkboxSelectAll.closest('.custom-checkbox').classList.add('indeterminate');
  }
}

function updateSelectionSummary() {
  filesCount = 0;
  foldersCount = 0;

  // Walk selectionMap and count checked items
  Object.keys(selectionMap).forEach(id => {
    // Skip root ID
    if (id === rootFolderId) return;

    const state = selectionMap[id];
    if (state && state.checked) {
      // Check if it's a folder or file by searching DOM attributes
      const nodeEl = treeContainer.querySelector(`.tree-node[data-id="${id}"]`);
      if (nodeEl) {
        const type = nodeEl.getAttribute('data-type');
        if (type === 'folder') {
          foldersCount++;
        } else {
          filesCount++;
        }
      }
    }
  });

  let selectionText = 'No items selected';
  if (filesCount > 0 || foldersCount > 0) {
    const parts = [];
    if (foldersCount > 0) {
      parts.push(`${foldersCount} folder${foldersCount > 1 ? 's' : ''}`);
    }
    if (filesCount > 0) {
      parts.push(`${filesCount} file${filesCount > 1 ? 's' : ''}`);
    }
    selectionText = `${parts.join(' and ')} selected`;
    btnStartDownload.removeAttribute('disabled');
  } else {
    btnStartDownload.setAttribute('disabled', 'true');
  }

  // Also enable if root is explicitly checked or indeterminate (meaning some sub-item is selected)
  const rootState = selectionMap[rootFolderId] || { checked: false, indeterminate: false };
  if (rootState.checked || rootState.indeterminate) {
    btnStartDownload.removeAttribute('disabled');
  } else {
    if (filesCount === 0 && foldersCount === 0) {
      btnStartDownload.setAttribute('disabled', 'true');
    }
  }

  selectionCountText.innerText = selectionText;
}

