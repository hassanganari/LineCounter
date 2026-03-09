'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');

// ─── Window ────────────────────────────────────────────────────────────────

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 780,
    minHeight: 500,
    frame: false,           // custom titlebar
    backgroundColor: '#0e1117',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    show: false,
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// ─── Window Controls ────────────────────────────────────────────────────────

ipcMain.on('window-minimize', () => mainWindow.minimize());
ipcMain.on('window-maximize', () => {
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window-close', () => mainWindow.close());

// ─── Open Dialog ─────────────────────────────────────────────────────────────

ipcMain.handle('open-dialog', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'openDirectory', 'multiSelections'],
    title: 'Select files or folders to analyze',
  });
  return result.canceled ? [] : result.filePaths;
});

// ─── File Tree Scanning ──────────────────────────────────────────────────────

const IGNORED_DIRS = new Set(['.git', '.svn', '.hg', 'node_modules', '__pycache__', '.DS_Store', 'Thumbs.db']);

// ─── Media / Binary Extension Ignore List ───────────────────────────────────
// These are skipped entirely during scanning — never shown in the tree.
// Foundation for future extension filter UI.
const IGNORED_EXTENSIONS = new Set([
  // Images
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.tif', '.tiff',
  '.ico', '.cur', '.svg', '.avif', '.apng', '.heic', '.heif', '.raw',
  '.cr2', '.nef', '.orf', '.sr2', '.arw', '.dng', '.psd', '.xcf',
  '.ai', '.eps', '.indd',
  // Video
  '.mp4', '.mkv', '.avi', '.mov', '.wmv', '.flv', '.webm', '.m4v',
  '.mpeg', '.mpg', '.3gp', '.3g2', '.ogv', '.ts', '.mts', '.m2ts',
  '.vob', '.divx', '.xvid', '.rm', '.rmvb', '.asf',
  // Audio
  '.mp3', '.wav', '.flac', '.aac', '.ogg', '.wma', '.m4a', '.opus',
  '.aiff', '.aif', '.ape', '.mid', '.midi', '.ra', '.amr', '.ac3',
  // Fonts
  '.ttf', '.otf', '.woff', '.woff2', '.eot',
  // Archives & binaries
  '.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.iso',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.dat', '.db', '.sqlite',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  // Misc media
  '.sketch', '.fig', '.lottie',
]);

/**
 * Recursively scans a path and returns a tree node.
 * Returns null if the path should be skipped.
 */
async function scanPath(targetPath, depth = 0) {
  let stat;
  try {
    stat = await fs.promises.lstat(targetPath);
  } catch {
    return null;
  }

  // Skip symlinks to avoid infinite loops
  if (stat.isSymbolicLink()) return null;

  const name = path.basename(targetPath);

  if (stat.isFile()) {
    const ext = path.extname(name).toLowerCase();
    // Skip media, binary, and other non-text file types entirely
    if (IGNORED_EXTENSIONS.has(ext)) return null;
    return {
      id: targetPath,
      name,
      path: targetPath,
      type: 'file',
      size: stat.size,
      ext,
      lineCount: null,
      isBinary: false,
    };
  }

  if (stat.isDirectory()) {
    if (IGNORED_DIRS.has(name) && depth > 0) return null;

    let entries;
    try {
      entries = await fs.promises.readdir(targetPath);
    } catch {
      return null;
    }

    // Sort: folders first, then files, both alphabetical
    const children = [];
    const dirs = [];
    const files = [];

    for (const entry of entries) {
      const childPath = path.join(targetPath, entry);
      let childStat;
      try {
        childStat = await fs.promises.lstat(childPath);
      } catch {
        continue;
      }
      if (childStat.isSymbolicLink()) continue;
      if (childStat.isDirectory()) dirs.push(entry);
      else files.push(entry);
    }

    dirs.sort((a, b) => a.localeCompare(b));
    files.sort((a, b) => a.localeCompare(b));

    for (const entry of [...dirs, ...files]) {
      const child = await scanPath(path.join(targetPath, entry), depth + 1);
      if (child) children.push(child);
    }

    return {
      id: targetPath,
      name,
      path: targetPath,
      type: 'folder',
      children,
    };
  }

  return null;
}

ipcMain.handle('scan-paths', async (event, paths) => {
  const nodes = [];
  for (const p of paths) {
    const node = await scanPath(p, 0);
    if (node) nodes.push(node);
  }
  return nodes;
});

// ─── Binary Detection ────────────────────────────────────────────────────────

const BINARY_CHECK_BYTES = 8192;

async function isBinaryFile(filePath) {
  const fd = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(BINARY_CHECK_BYTES);
    const { bytesRead } = await fd.read(buf, 0, BINARY_CHECK_BYTES, 0);
    for (let i = 0; i < bytesRead; i++) {
      if (buf[i] === 0) return true;
    }
    return false;
  } finally {
    await fd.close();
  }
}

// ─── Line Counting (stream-based, handles 500k+ lines efficiently) ────────────

/**
 * Counts lines in a file using a read stream.
 * A "line" is defined as a sequence of characters ending with \n.
 * Files with no trailing newline still count their last line.
 */
async function countLines(filePath) {
  return new Promise((resolve) => {
    let count = 0;
    let lastByte = null;

    const stream = fs.createReadStream(filePath, {
      highWaterMark: 64 * 1024, // 64 KB chunks — fast for large files
    });

    stream.on('data', (chunk) => {
      for (let i = 0; i < chunk.length; i++) {
        if (chunk[i] === 0x0a) count++; // newline \n
      }
      lastByte = chunk[chunk.length - 1];
    });

    stream.on('end', () => {
      // If file doesn't end with newline and isn't empty, add 1
      if (lastByte !== null && lastByte !== 0x0a) count++;
      resolve(count);
    });

    stream.on('error', () => resolve(0));
  });
}

ipcMain.handle('count-lines', async (event, filePaths) => {
  const results = [];
  let totalLines = 0;
  let skippedCount = 0;

  for (let i = 0; i < filePaths.length; i++) {
    const filePath = filePaths[i];

    // Send progress update to renderer
    event.sender.send('count-progress', {
      current: i + 1,
      total: filePaths.length,
      currentFile: path.basename(filePath),
    });

    let lineCount = 0;
    let binary = false;

    try {
      binary = await isBinaryFile(filePath);
      if (binary) {
        skippedCount++;
      } else {
        lineCount = await countLines(filePath);
        totalLines += lineCount;
      }
    } catch {
      binary = true;
      skippedCount++;
    }

    results.push({
      path: filePath,
      name: path.basename(filePath),
      lineCount,
      isBinary: binary,
    });
  }

  return { results, totalLines, skippedCount };
});
