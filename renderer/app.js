'use strict';

// ─── State ───────────────────────────────────────────────────────────────────

const state = {
  tree: [],                     // Array of root TreeNode objects
  selectedPaths: new Set(),     // Set of selected FILE paths
  allFilePaths: [],             // Flat list of all file paths in tree
  counting: false,
  results: null,                // { results, totalLines, skippedCount }
  sortByLines: true,            // breakdown sort order

  // Extension filter scaffold (for future use)
  extFilter: null,              // null = no filter; Set<string> = allowed extensions
};

// ─── DOM References ───────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);

const elDropZone       = $('drop-zone');
const elTreeContainer  = $('tree-container');
const elFileTree       = $('file-tree');
const elDropContent    = $('drop-content');
const elStatsCount     = $('stats-count');
const elMetaFiles      = $('meta-files');
const elMetaSkipped    = $('meta-skipped');
const elProgressWrap   = $('progress-wrap');
const elProgressBar    = $('progress-bar');
const elProgressLabel  = $('progress-label');
const elBreakdownWrap  = $('breakdown-wrap');
const elBreakdownList  = $('breakdown-list');
const elBreakdownSort  = $('breakdown-sort');
const elStatsPlaceholder = $('stats-placeholder');
const elStatusDot      = $('status-dot');
const elStatusText     = $('status-text');
const elStatusSel      = $('status-selection');
const elBtnCount       = $('btn-count');
const elBtnClear       = $('btn-clear');
const elBtnSelectAll   = $('btn-select-all');
const elBtnSelectNone  = $('btn-select-none');
const elBtnOpenDialog  = $('btn-open-dialog');

// ─── Window Controls ──────────────────────────────────────────────────────────

$('btn-minimize').addEventListener('click', () => window.electronAPI.minimizeWindow());
$('btn-maximize').addEventListener('click', () => window.electronAPI.maximizeWindow());
$('btn-close').addEventListener('click', () => window.electronAPI.closeWindow());

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatNum(n) {
  return n.toLocaleString('en-US');
}

function flattenFiles(nodes, out = []) {
  for (const node of nodes) {
    if (node.type === 'file') out.push(node.path);
    else if (node.children) flattenFiles(node.children, out);
  }
  return out;
}

function flattenNodes(nodes, out = []) {
  for (const node of nodes) {
    out.push(node);
    if (node.children) flattenNodes(node.children, out);
  }
  return out;
}

function setStatus(mode, text) {
  elStatusDot.className = mode;
  elStatusText.textContent = text;
}

function updateSelectionStatus() {
  const sel = state.selectedPaths.size;
  const total = state.allFilePaths.length;
  if (total === 0) {
    elStatusSel.textContent = '';
    return;
  }
  elStatusSel.textContent = `${formatNum(sel)} / ${formatNum(total)} files selected`;
}

// ─── Tree Selection Logic ─────────────────────────────────────────────────────

/** Collect all file paths under a node (recursive) */
function collectFilePaths(node, out = []) {
  if (node.type === 'file') out.push(node.path);
  else if (node.children) node.children.forEach(c => collectFilePaths(c, out));
  return out;
}

/** Select or deselect a node and all its descendants */
function setNodeSelected(node, selected) {
  const paths = collectFilePaths(node);
  paths.forEach(p => {
    if (selected) state.selectedPaths.add(p);
    else state.selectedPaths.delete(p);
  });
}

/** Return 'checked' | 'indeterminate' | 'unchecked' for a node */
function nodeCheckState(node) {
  if (node.type === 'file') {
    return state.selectedPaths.has(node.path) ? 'checked' : 'unchecked';
  }
  const paths = collectFilePaths(node);
  if (paths.length === 0) return 'unchecked';
  const selectedCount = paths.filter(p => state.selectedPaths.has(p)).length;
  if (selectedCount === paths.length) return 'checked';
  if (selectedCount === 0) return 'unchecked';
  return 'indeterminate';
}

// ─── Tree Rendering ───────────────────────────────────────────────────────────

const openFolders = new Set(); // tracks which folder paths are expanded

function renderTree(nodes, container, depth = 0) {
  container.innerHTML = '';
  nodes.forEach(node => {
    container.appendChild(renderNode(node, depth));
  });
}

function renderNode(node, depth) {
  const wrapper = document.createElement('div');
  wrapper.className = 'tree-node';

  const row = document.createElement('div');
  row.className = 'tree-row';

  // Indentation
  const indent = document.createElement('div');
  indent.className = 'tree-indent';
  indent.style.width = `${depth * 16 + 4}px`;
  row.appendChild(indent);

  // Chevron (folders only)
  const chevron = document.createElement('div');
  chevron.className = 'tree-chevron';
  if (node.type === 'folder') {
    const isOpen = openFolders.has(node.path);
    chevron.innerHTML = `<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="2">
      <polyline points="3 2 7 5 3 8"/>
    </svg>`;
    chevron.classList.toggle('open', isOpen);
    chevron.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFolder(node, wrapper);
    });
  } else {
    chevron.style.visibility = 'hidden';
  }
  row.appendChild(chevron);

  // Checkbox
  const checkbox = document.createElement('div');
  const checkState = nodeCheckState(node);
  checkbox.className = `tree-checkbox ${checkState}`;
  checkbox.addEventListener('click', (e) => {
    e.stopPropagation();
    const currentState = nodeCheckState(node);
    const newSelected = currentState !== 'checked';
    setNodeSelected(node, newSelected);
    refreshTree();
    updateSelectionStatus();
    onSelectionChange();
  });
  row.appendChild(checkbox);

  // Icon
  const icon = document.createElement('div');
  icon.className = 'tree-icon';
  icon.innerHTML = node.type === 'folder' ? folderIcon() : fileIcon(node.ext);
  row.appendChild(icon);

  // Name
  const name = document.createElement('span');
  name.className = `tree-name${node.type === 'folder' ? ' folder' : ''}`;
  if (node.type === 'file' && state.selectedPaths.has(node.path)) {
    name.classList.add('selected-file');
  }
  name.textContent = node.name;
  name.title = node.path;
  row.appendChild(name);

  // Line count badge
  const badge = document.createElement('span');
  badge.className = 'tree-badge';
  if (node.type === 'file' && state.results) {
    const res = state.results.results.find(r => r.path === node.path);
    if (res) {
      badge.textContent = res.isBinary ? 'binary' : formatNum(res.lineCount);
      badge.classList.toggle('ready', !res.isBinary);
    }
  }
  row.appendChild(badge);

  wrapper.appendChild(row);

  // Children (folders)
  if (node.type === 'folder' && node.children) {
    const childContainer = document.createElement('div');
    childContainer.className = 'tree-children';
    if (!openFolders.has(node.path)) childContainer.classList.add('hidden');
    renderTree(node.children, childContainer, depth + 1);
    wrapper.appendChild(childContainer);
  }

  return wrapper;
}

function toggleFolder(node, wrapper) {
  const childContainer = wrapper.querySelector('.tree-children');
  const chevron = wrapper.querySelector('.tree-chevron');
  if (!childContainer) return;
  const isOpen = openFolders.has(node.path);
  if (isOpen) {
    openFolders.delete(node.path);
    childContainer.classList.add('hidden');
    chevron.classList.remove('open');
  } else {
    openFolders.add(node.path);
    childContainer.classList.remove('hidden');
    chevron.classList.add('open');
  }
}

/** Re-render tree in place (preserves open/close state) */
function refreshTree() {
  renderTree(state.tree, elFileTree);
}

// ─── Icons ───────────────────────────────────────────────────────────────────

function folderIcon() {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none">
    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"
      fill="rgba(76,201,240,0.2)" stroke="#4cc9f0" stroke-width="1.5"/>
  </svg>`;
}

const EXT_COLORS = {
  '.js': '#f7df1e', '.ts': '#3178c6', '.jsx': '#61dafb', '.tsx': '#61dafb',
  '.py': '#3776ab', '.rs': '#ce422b', '.go': '#00add8', '.java': '#ed8b00',
  '.cs': '#9b4993', '.cpp': '#00599c', '.c': '#00599c', '.h': '#888',
  '.html': '#e34c26', '.css': '#264de4', '.scss': '#cd6799', '.less': '#1d365d',
  '.json': '#8bc34a', '.xml': '#ff6600', '.yaml': '#cb171e', '.yml': '#cb171e',
  '.md': '#aaa', '.sh': '#4eaa25', '.bash': '#4eaa25', '.php': '#777bb4',
  '.rb': '#cc342d', '.swift': '#fa7343', '.kt': '#7f52ff', '.lua': '#000080',
  '.vue': '#42b883', '.svelte': '#ff3e00', '.dart': '#0175c2',
};

function fileIcon(ext) {
  const color = EXT_COLORS[ext] || '#667';
  return `<svg width="12" height="14" viewBox="0 0 12 14" fill="none">
    <path d="M1 1h7l3 3v9a1 1 0 0 1-1 1H1a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1z"
      fill="rgba(255,255,255,0.03)" stroke="${color}" stroke-width="1.2"/>
    <path d="M8 1v3h3" stroke="${color}" stroke-width="1.2" opacity=".5"/>
  </svg>`;
}

// ─── Scan & Load Paths ────────────────────────────────────────────────────────

async function loadPaths(paths) {
  if (paths.length === 0) return;
  setStatus('working', 'Scanning...');
  elBtnCount.style.display = 'none';
  elBtnClear.style.display = 'none';

  try {
    const nodes = await window.electronAPI.scanPaths(paths);
    if (nodes.length === 0) {
      setStatus('ready', 'No readable files found.');
      return;
    }

    // Merge with existing tree (allow multiple drops)
    state.tree = [...state.tree, ...nodes];

    // Open all folders by default
    flattenNodes(state.tree).forEach(n => {
      if (n.type === 'folder') openFolders.add(n.path);
    });

    // Build flat file list and auto-select all
    const newFiles = flattenFiles(nodes);
    newFiles.forEach(p => state.selectedPaths.add(p));
    state.allFilePaths = flattenFiles(state.tree);

    // Show tree
    elDropZone.style.display = 'none';
    elTreeContainer.style.display = 'flex';
    elTreeContainer.style.flexDirection = 'column';
    refreshTree();
    updateSelectionStatus();
    onSelectionChange();

    setStatus('ready', `Ready — ${formatNum(state.allFilePaths.length)} files found.`);
  } catch (err) {
    setStatus('error', 'Error scanning paths.');
    console.error(err);
  }
}

// ─── Selection Change ─────────────────────────────────────────────────────────

function onSelectionChange() {
  const sel = state.selectedPaths.size;
  elBtnCount.style.display = sel > 0 ? 'flex' : 'none';
  elBtnClear.style.display = state.tree.length > 0 ? 'flex' : 'none';
  elBtnCount.disabled = state.counting;
}

// ─── Counting ─────────────────────────────────────────────────────────────────

async function startCounting() {
  if (state.counting) return;

  const selectedFiles = state.allFilePaths.filter(p => state.selectedPaths.has(p));
  if (selectedFiles.length === 0) return;

  state.counting = true;
  state.results = null;
  elBtnCount.disabled = true;
  elBreakdownWrap.style.display = 'none';
  elStatsPlaceholder.style.display = 'none';
  elProgressWrap.style.display = 'block';
  elProgressBar.style.width = '0%';
  elStatsCount.textContent = '...';
  elStatsCount.className = '';
  elMetaFiles.textContent = '';
  elMetaSkipped.textContent = '';
  setStatus('working', 'Counting...');

  // Listen to progress
  window.electronAPI.onCountProgress((data) => {
    const pct = Math.round((data.current / data.total) * 100);
    elProgressBar.style.width = `${pct}%`;
    elProgressLabel.textContent = `${data.current} / ${data.total}  —  ${data.currentFile}`;
    setStatus('working', `Counting... ${pct}%`);
  });

  try {
    const result = await window.electronAPI.countLines(selectedFiles);
    state.results = result;

    window.electronAPI.removeCountProgressListener();
    elProgressWrap.style.display = 'none';

    // Update hero
    const total = result.totalLines;
    elStatsCount.textContent = formatNum(total);
    elStatsCount.className = total === 0 ? 'zero' : '';

    const counted = result.results.filter(r => !r.isBinary).length;
    elMetaFiles.textContent = `${formatNum(counted)} file${counted !== 1 ? 's' : ''} counted`;
    elMetaSkipped.textContent = result.skippedCount > 0
      ? `${result.skippedCount} binary skipped`
      : 'no binary files';
    if (result.skippedCount > 0) elMetaSkipped.classList.add('has-skipped');
    else elMetaSkipped.classList.remove('has-skipped');

    // Render breakdown
    renderBreakdown(result.results);

    // Update tree badges
    refreshTree();

    setStatus('done', `Done — ${formatNum(total)} lines in ${formatNum(counted)} files.`);
  } catch (err) {
    setStatus('error', 'Error during line counting.');
    console.error(err);
    elStatsCount.textContent = '!';
    elProgressWrap.style.display = 'none';
  }

  state.counting = false;
  elBtnCount.disabled = false;
  onSelectionChange();
}

// ─── Breakdown Panel ──────────────────────────────────────────────────────────

function renderBreakdown(results) {
  const sorted = [...results].sort((a, b) =>
    state.sortByLines ? b.lineCount - a.lineCount : a.name.localeCompare(b.name)
  );

  const maxLines = Math.max(...sorted.filter(r => !r.isBinary).map(r => r.lineCount), 1);

  elBreakdownList.innerHTML = '';
  sorted.forEach(r => {
    const item = document.createElement('div');
    item.className = 'breakdown-item';

    const nameEl = document.createElement('span');
    nameEl.className = `breakdown-name${r.isBinary ? ' binary' : ''}`;
    nameEl.textContent = r.name;
    nameEl.title = r.path;

    const barWrap = document.createElement('div');
    barWrap.className = 'breakdown-bar-wrap';
    const bar = document.createElement('div');
    bar.className = `breakdown-bar${r.isBinary ? ' binary' : ''}`;
    bar.style.width = r.isBinary ? '8%' : `${(r.lineCount / maxLines) * 100}%`;
    barWrap.appendChild(bar);

    const linesEl = document.createElement('span');
    linesEl.className = `breakdown-lines${r.isBinary ? ' binary' : ''}`;
    linesEl.textContent = r.isBinary ? 'binary' : formatNum(r.lineCount);

    item.appendChild(nameEl);
    item.appendChild(barWrap);
    item.appendChild(linesEl);
    elBreakdownList.appendChild(item);
  });

  elBreakdownWrap.style.display = 'flex';
  elStatsPlaceholder.style.display = 'none';
}

// Sort toggle
elBreakdownSort.addEventListener('click', () => {
  state.sortByLines = !state.sortByLines;
  elBreakdownSort.textContent = state.sortByLines ? 'Sort by lines ↓' : 'Sort by name ↑';
  if (state.results) renderBreakdown(state.results.results);
});

// ─── Clear ────────────────────────────────────────────────────────────────────

function clearAll() {
  state.tree = [];
  state.selectedPaths.clear();
  state.allFilePaths = [];
  state.counting = false;
  state.results = null;
  openFolders.clear();

  elFileTree.innerHTML = '';
  elDropZone.style.display = '';
  elTreeContainer.style.display = 'none';
  elBreakdownWrap.style.display = 'none';
  elProgressWrap.style.display = 'none';
  elStatsPlaceholder.style.display = 'flex';
  elStatsCount.textContent = '—';
  elStatsCount.className = '';
  elMetaFiles.textContent = '—';
  elMetaSkipped.textContent = '—';
  elMetaSkipped.classList.remove('has-skipped');
  elBtnCount.style.display = 'none';
  elBtnClear.style.display = 'none';
  elStatusSel.textContent = '';
  setStatus('ready', 'Ready');

  window.electronAPI.removeCountProgressListener();
}

// ─── Select All / None ────────────────────────────────────────────────────────

elBtnSelectAll.addEventListener('click', () => {
  state.allFilePaths.forEach(p => state.selectedPaths.add(p));
  refreshTree();
  updateSelectionStatus();
  onSelectionChange();
});

elBtnSelectNone.addEventListener('click', () => {
  state.selectedPaths.clear();
  refreshTree();
  updateSelectionStatus();
  onSelectionChange();
});

// ─── Drag & Drop ──────────────────────────────────────────────────────────────

// Block browser default for the whole window
document.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); });
document.addEventListener('drop',     (e) => { e.preventDefault(); e.stopPropagation(); });

// SINGLE handler on the whole left column — fires once per drop, no bubbling duplicates
const elColTree = $('col-tree');

elColTree.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.stopPropagation();
  elDropZone.classList.add('dragover');
});

elColTree.addEventListener('dragleave', (e) => {
  if (!elColTree.contains(e.relatedTarget)) {
    elDropZone.classList.remove('dragover');
  }
});

elColTree.addEventListener('drop', async (e) => {
  e.preventDefault();
  e.stopPropagation();
  elDropZone.classList.remove('dragover');
  const paths = Array.from(e.dataTransfer.files).map(f => f.path).filter(Boolean);
  if (paths.length > 0) await loadPaths(paths);
});

// ─── Open Dialog ──────────────────────────────────────────────────────────────

elBtnOpenDialog.addEventListener('click', async () => {
  const paths = await window.electronAPI.openDialog();
  await loadPaths(paths);
});

// ─── Button Events ────────────────────────────────────────────────────────────

elBtnCount.addEventListener('click', startCounting);
elBtnClear.addEventListener('click', clearAll);

// ─── Init ─────────────────────────────────────────────────────────────────────

setStatus('ready', 'Ready');
elStatsPlaceholder.style.display = 'flex';
