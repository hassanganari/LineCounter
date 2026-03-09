# LineCounter

> A fast, modern desktop app for counting lines of code — by © Hassang (hassanganari@gmail.com)

![Platform](https://img.shields.io/badge/platform-Windows-blue)
![Electron](https://img.shields.io/badge/Electron-28-47848F?logo=electron)
![License](https://img.shields.io/badge/license-Non--Commercial-red)
![Version](https://img.shields.io/badge/version-1.0.0-orange)

![LineCounter Demo](LineCounter.gif)

LineCounter is a lightweight Electron desktop app that lets you drag & drop files and folders to instantly count lines of code. Built for developers who work on large projects — handles 500,000+ line codebases efficiently using Node.js read streams.

---

## Features

- **Drag & Drop** — drop files or folders directly into the app
- **Interactive file tree** — expand/collapse folders, select/deselect individual files or entire folders with tri-state checkboxes
- **Stream-based counting** — 64 KB chunk reads, never loads entire files into memory
- **Binary detection** — automatically skips images, executables, and other binary files
- **Live progress bar** — see counting progress in real time
- **Per-file breakdown** — sortable list with visual bar charts per file
- **Portable .exe** — single executable, no install required
- **Modern dark UI** — JetBrains Mono + Syne typography, custom titlebar

---

## Download

Grab the latest portable `.exe` from the [Releases](https://github.com/Hassang/LineCounter/releases) page.  
No installation needed — just run it.

---

## Build From Source

### Prerequisites

- [Node.js](https://nodejs.org/) v18 or newer (LTS recommended)

### Run in development

```bash
git clone https://github.com/Hassang/LineCounter.git
cd LineCounter
npm install
npm start
```

### Build portable .exe

```bash
npm run build
```

Output: `dist/LineCounter-Portable.exe`

---

## Project Structure

```
LineCounter/
├── main.js           # Electron main process — file scanning, line counting, IPC
├── preload.js        # Context bridge — secure API exposure to renderer
├── package.json      # Project config & build settings
└── renderer/
    ├── index.html    # App layout
    ├── app.js        # UI logic — tree, selection, stats, events
    ├── styles.css    # Dark theme styles
    └── icon.ico      # App icon
```

---

## How It Works

1. **Scanning** — recursively walks directories, skipping `node_modules`, `.git`, `__pycache__`, and symlinks
2. **Binary detection** — reads first 8 KB of each file, checks for null bytes
3. **Line counting** — streams each file in 64 KB chunks, counts `\n` bytes
4. **IPC** — main/renderer communication via Electron's `contextBridge`

---

## Roadmap

- [ ] File extension filter (e.g. count only `.js`, `.py`, `.ts`)
- [ ] Export results to CSV / JSON
- [ ] Summary statistics (avg lines per file, largest files)
- [ ] macOS & Linux builds

---

## Contributing

Pull requests are welcome! For major changes, please open an issue first.

1. Fork the repo
2. Create your branch: `git checkout -b feature/my-feature`
3. Commit: `git commit -m 'Add my feature'`
4. Push: `git push origin feature/my-feature`
5. Open a Pull Request

---

## License

[MIT](LICENSE) © 2026 Hassang
