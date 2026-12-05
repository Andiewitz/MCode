// Moirai client entry: composes the islands shell — window header, left rail,
// side views (files/search/git/run/plugins), the editor island, the bottom
// island (terminal/problems/output), the status bar, and the theme system.
// Panel behavior lives in the modules under ./; this file wires them together.

import { invoke, ipcAvailable } from './ipc.js';
import { mountFileTree } from './tree.js';
import { createEditor } from './editor.js';
import { createTerminal } from './terminal.js';
import { applyProjectSwitch } from './project-switch.js';
import { initLayout } from './layout.js';
import { $ } from './dom.js';
import { baseName } from './path.js';
import { KEYS, persist, readJson } from './storage.js';
import {
  searchIcon,
  filePlusIcon,
  collapseIcon,
  folderIcon,
  moiraiLogo,
  refreshIcon,
} from './icons.js';
import { createOutput } from './output.js';
import { createProblemsPanel } from './problems.js';
import { createStatusBar } from './statusbar.js';
import { createRunPanel } from './run-panel.js';
import { createSearchPanel } from './search-panel.js';
import { createGitPanel } from './git-panel.js';
import { createSettingsPanel } from './settings-panel.js';
import { createProjectsPanel } from './projects-panel.js';
import { createMenuPopover } from './menu.js';
import { createPalette } from './palette.js';
import { createShell } from './shell.js';
import { readSession, writeSession } from './session.js';

/* --- state ------------------------------------------------------------ */

let version = '';
let rootPath = null;
let rootName = '';
let tree = null;
let editor = null;
let terminal = null;
let layout = null;

let shell;
let menu;
let settings;
let projects;
let palette;

// Session restore writes on a debounce and stays quiet while it reopens tabs.
let sessionTimer = null;
let restoringSession = false;

/* --- panels ------------------------------------------------------------ */

const output = createOutput({ isActive: () => shell?.bottomTab === 'output' });
const setStatus = output.setStatus;
const statusBar = createStatusBar();
const problems = createProblemsPanel({
  onReveal: (problem) =>
    editor?.revealLocation({ path: problem.path, line: problem.line, column: problem.column }),
});
const runPanel = createRunPanel({
  isIpcAvailable: ipcAvailable,
  setStatus,
  onRun: async (preset) => {
    shell.setBottomTab('terminal');
    await terminal?.runCommand(preset.command, rootPath);
  },
});
const searchPanel = createSearchPanel({
  isIpcAvailable: ipcAvailable,
  getRootPath: () => rootPath,
  onReveal: (location) => editor?.revealLocation(location),
});
const gitPanel = createGitPanel({
  getRootPath: () => rootPath,
  getEditor: () => editor,
  setStatus,
  logOutput: output.log,
  onChanges: (changes) => tree?.setGitStatus(changes),
});

settings = createSettingsPanel({
  getEditor: () => editor,
  getTerminal: () => terminal,
  closeSiblings: () => {
    menu?.hide();
    projects?.hide();
  },
});
projects = createProjectsPanel({
  getRootPath: () => rootPath,
  onSwitch: (path) => switchProject(path),
  setStatus,
  closeSiblings: () => {
    menu?.hide();
    settings?.hide();
  },
});
menu = createMenuPopover({
  getVersion: () => version,
  onSettings: () => settings.show(),
  onWebSearch: async () => {
    const query = window.prompt('Web search:');
    if (!query) return;
    try {
      await invoke('open_url', { url: `https://www.google.com/search?q=${encodeURIComponent(query)}` });
    } catch (err) {
      setStatus(`Web search failed: ${err}`);
    }
  },
  onPalette: () => palette?.toggle('files'),
  closeSiblings: () => {
    settings?.hide();
    projects?.hide();
  },
});
shell = createShell({
  getLayout: () => layout,
  getTerminal: () => terminal,
  getRootPath: () => rootPath,
  onOutputRead: output.markRead,
});

// Ctrl+P quick-opens files, Ctrl+Shift+P runs commands. The command list is a
// getter so every entry sees the live shell/editor state.
palette = createPalette({
  getRootPath: () => rootPath,
  getCommands: () => [
    { label: 'Go to File…', hint: 'Ctrl+P', run: () => palette.show('files') },
    { label: 'Run a Command…', hint: 'Ctrl+Shift+P', run: () => palette.show('commands') },
    { label: 'Search in Files', hint: 'Ctrl+Shift+F', run: () => shell.setSideTool('search') },
    { label: 'Show File Explorer', hint: 'Ctrl+B', run: () => shell.toggleSideTool('files') },
    {
      label: 'Show Git Panel',
      run: () => {
        shell.setSideTool('git');
        gitPanel.refresh({ animate: true });
      },
    },
    { label: 'Show Problems', run: () => shell.toggleBottomTab('problems') },
    { label: 'Toggle Terminal', hint: 'Ctrl+`', run: () => shell.toggleBottomTab('terminal') },
    { label: 'Toggle Terminal Sidebar', run: () => shell.setRightOpen(!shell.rightOpen) },
    { label: 'Save File', hint: 'Ctrl+S', run: () => editor?.save(saveReporter) },
    { label: 'Refresh Files', run: () => refreshTree() },
    { label: 'Open Settings', run: () => settings.show() },
    { label: 'Reload Window', run: () => location.reload() },
  ],
  onOpenFile: (path) => openPath(path),
});

/* --- status + project switching ---------------------------------------- */

function updateStatus() {
  const info = editor?.activeInfo?.() ?? null;
  statusBar.update({ rootPath, rootName, info });
  tree?.setActiveFile(info?.path ?? null);
  scheduleSessionSave();
}

function saveSession(root = rootPath) {
  if (!root || !editor) return;
  persist(
    KEYS.SESSION,
    writeSession(readJson(KEYS.SESSION, { projects: {} }), root, editor.session())
  );
}

function scheduleSessionSave() {
  if (restoringSession) return;
  clearTimeout(sessionTimer);
  sessionTimer = setTimeout(() => saveSession(), 400);
}

/** Reopen the tabs this project had last time; missing files are skipped. */
async function restoreSession(root) {
  if (!root || !editor || !ipcAvailable()) return;
  const saved = readSession(readJson(KEYS.SESSION, { projects: {} }), root);
  if (!saved) return;
  restoringSession = true;
  const opened = new Set();
  try {
    for (const path of saved.paths) {
      try {
        const text = await invoke('fs_read_text_file', { path });
        editor.open({ name: baseName(path), path, text });
        opened.add(path);
      } catch {
        // Deleted, moved or unreadable since the last run — forget that tab
        // entirely. Opening it with empty text would give a buffer that looks
        // saved and could overwrite the real file on the next Ctrl-S.
      }
    }
    const active = opened.has(saved.active) ? saved.active : null;
    if (active) editor.open({ name: baseName(active), path: active, text: '' });
  } finally {
    restoringSession = false;
    saveSession(root);
  }
}

async function openPath(path) {
  try {
    const text = await invoke('fs_read_text_file', { path });
    editor.open({ name: baseName(path), path, text });
  } catch (err) {
    setStatus(`Could not open ${baseName(path)}: ${err}`);
  }
}

function openFileFromTree(entry) {
  return openPath(entry.path);
}

// Every mount of the explorer gets the same wiring: opening files, reporting
// status, refreshing after a file operation, and the two menu actions that
// leave the panel.
function treeOptions(root = rootPath) {
  return {
    rootPath: root,
    onOpen: openFileFromTree,
    onStatus: setStatus,
    requestRefresh: refreshTree,
    onSearchInFolder: (dir) => {
      shell.setSideTool('search');
      searchPanel.searchIn(dir);
    },
    onOpenInTerminal: async (dir) => {
      await terminal?.add(dir);
      shell.revealTerminal();
      setStatus(`Terminal opened in ${dir}`);
    },
  };
}

async function refreshTree() {
  if (!rootPath) return;
  // New, renamed or deleted files make the quick-open index stale.
  palette?.invalidate();
  tree = await mountFileTree($('file-tree'), treeOptions());
  if (window.__mcode) window.__mcode.tree = tree;
}

async function switchProject(path) {
  if (!path) return;
  if (path === rootPath) {
    projects.hide();
    return;
  }
  if (!ipcAvailable()) {
    setStatus('Switching projects needs the Tauri desktop runtime');
    return;
  }
  try {
    await invoke('fs_list_dir', { path });
  } catch (err) {
    setStatus(`Cannot open project: ${err}`);
    return;
  }
  // Tabs belong to a project: remember this one's, then drop its buffers so
  // the next project doesn't inherit them.
  saveSession();
  if (editor && !editor.closeAll()) {
    setStatus('Kept the current project: some files have unsaved changes');
    return;
  }
  rootPath = path;
  rootName = baseName(path);
  persist(KEYS.PROJECT, { path });
  projects.remember(path);
  projects.hide();
  palette.invalidate();
  searchPanel.resetResults();
  try {
    await applyProjectSwitch({
      path,
      resetTerminals: (next) => terminal?.resetAll(next),
      mountTree: (next) => mountFileTree($('file-tree'), treeOptions(next)),
      onTree: (nextTree) => {
        tree = nextTree;
        if (window.__mcode) window.__mcode.tree = nextTree;
      },
      onTerminalError: (err) => setStatus(`Terminal restart failed: ${err}`),
    });
    setStatus(`Project: ${path}`);
  } catch (err) {
    setStatus(`Could not load project tree: ${err}`);
  }
  await restoreSession(path);
  updateStatus();
  gitPanel.refresh();
}

/* --- keyboard + focus -------------------------------------------------- */

function saveReporter(message) {
  setStatus(message);
  gitPanel.schedule();
}

window.addEventListener('keydown', (event) => {
  const mod = event.ctrlKey || event.metaKey;
  if (mod && event.key.toLowerCase() === 'p') {
    event.preventDefault();
    palette.toggle(event.shiftKey ? 'commands' : 'files');
    return;
  }
  if (mod && !event.shiftKey && event.key.toLowerCase() === 's') {
    event.preventDefault();
    editor?.save(saveReporter);
  }
  if (mod && event.key === '`') {
    event.preventDefault();
    shell.toggleBottomTab('terminal');
  }
  if (mod && !event.shiftKey && event.key.toLowerCase() === 'b') {
    event.preventDefault();
    if (shell.sideTool === '') shell.setSideTool('files');
    else shell.setSideTool('');
  }
  if (mod && event.shiftKey && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    shell.setSideTool('search');
  }
});

// Work done elsewhere (a commit, a checkout, a branch switch) should reach the
// panels without a restart. The tree keeps its expansion — it refreshes from
// its own button, or the palette command — while the cheap snapshots rebuild.
window.addEventListener('focus', () => {
  palette?.invalidate();
  gitPanel.schedule();
});

/* --- init -------------------------------------------------------------- */

async function init() {
  settings.load();
  shell.load(readJson(KEYS.SHELL, {}));
  searchPanel.load(readJson(KEYS.SEARCH, {}));

  $('header-search-btn').innerHTML = searchIcon;
  $('brand').innerHTML = moiraiLogo;
  $('tree-new-file').innerHTML = filePlusIcon;
  $('tree-new-folder').innerHTML = folderIcon;
  $('tree-collapse').innerHTML = collapseIcon;
  $('tree-refresh').innerHTML = refreshIcon;
  shell.decorate();

  layout = initLayout({
    app: $('app'),
    sideGrip: $('side-grip'),
    bottomGrip: $('bottom-grip'),
    rightGrip: $('right-grip'),
  });

  settings.applyTheme();
  searchPanel.renderChips();
  runPanel.render();
  searchPanel.renderRecent();

  try {
    editor = await createEditor({
      container: $('editor'),
      tabsBar: $('tabs'),
      onStateChange: updateStatus,
      readFile: async (path) => invoke('fs_read_text_file', { path }),
    });
  } catch (err) {
    setStatus(`Editor failed to load: ${err}`);
    return;
  }
  settings.applyEditorPrefs();
  editor.onCursor(statusBar.setCursor);
  editor.onMarkers(problems.set);

  terminal = createTerminal({
    host: $('terminal-host'),
    tabs: $('terminal-tabs'),
    onStatus: setStatus,
  });
  // Editor and terminal are created after the first applyTheme call; sync them
  // with the saved theme now that both exist.
  settings.applyTheme();
  shell.applyRightOpen();
  shell.placeTerminalView();

  if (!ipcAvailable()) {
    tree = await mountFileTree($('file-tree'), treeOptions(null));
    // Debug/e2e hook: drive the shell from tests without Tauri IPC.
    window.__mcode = { editor, terminal, tree };
    palette.warm();
    problems.render();
    setStatus('Running outside Tauri — IPC unavailable');
    gitPanel.reset();
    shell.setSideTool(shell.sideTool || 'files');
    shell.setBottomTab(shell.termDock === 'right' ? shell.bottomTab : shell.bottomTab || 'terminal');
    if (shell.rightOpen) {
      terminal?.show(rootPath);
      shell.fitTerminalSoon();
    }
    updateStatus();
    gitPanel.refresh();
    return;
  }

  try {
    version = await invoke('app_version');
  } catch {
    version = '';
  }

  projects.loadRecent();
  const savedProject = readJson(KEYS.PROJECT, { path: '' }).path;
  if (savedProject) {
    try {
      await invoke('fs_list_dir', { path: savedProject });
      rootPath = savedProject;
    } catch {
      rootPath = null;
    }
  }
  if (!rootPath) {
    try {
      rootPath = await invoke('fs_default_root');
    } catch {
      rootPath = null;
    }
  }
  if (rootPath) {
    rootName = baseName(rootPath);
    projects.remember(rootPath);
  }

  tree = await mountFileTree($('file-tree'), treeOptions());

  // Debug/e2e hook: drive the shell from tests without Tauri IPC.
  window.__mcode = { editor, terminal, tree };

  // Index in the background so the first Ctrl+P lists files immediately.
  palette.warm();
  await restoreSession(rootPath);

  shell.setSideTool(shell.sideTool || 'files');
  shell.setBottomTab(shell.termDock === 'right' ? shell.bottomTab : shell.bottomTab || 'terminal');
  if (shell.rightOpen) {
    terminal?.show(rootPath);
    shell.fitTerminalSoon();
  }
  setStatus('Ready — core connected');
  updateStatus();
  gitPanel.refresh();
}

/* --- wire static listeners --------------------------------------------- */

$('menu-btn').addEventListener('click', () => menu.toggle());
$('tool-settings').addEventListener('click', () => settings.toggle());
$('project-chip').addEventListener('click', () => projects.toggle());
$('branch-chip').addEventListener('click', () => {
  shell.toggleSideTool('git');
  gitPanel.refresh();
});
$('run-chip').addEventListener('click', () => runPanel.run(runPanel.presets[0]));
$('header-search-btn').addEventListener('click', () => {
  shell.setSideTool('search');
  searchPanel.focus();
});
$('tree-collapse').addEventListener('click', () => tree?.collapseAll());
$('tree-refresh').addEventListener('click', () => {
  refreshTree();
  setStatus('Refreshed the file tree');
});
$('tree-new-folder').addEventListener('click', () => {
  if (!rootPath) return setStatus('Open a project first');
  tree?.newEntry('dir');
});
$('tree-new-file').addEventListener('click', () => {
  if (!rootPath) return setStatus('Open a project first');
  tree?.newEntry('file');
});
$('run-add').addEventListener('click', () =>
  setStatus('Custom run configurations are on the roadmap')
);

shell.bind();
searchPanel.bind();
gitPanel.bind();

// Window controls go through the Rust side: no ACL or global-API dependency,
// and a failure surfaces in the status bar instead of a dead button.
function windowCommand(command) {
  if (!ipcAvailable()) {
    setStatus('Window controls need the desktop app');
    return;
  }
  invoke(command).catch((err) => setStatus(`Window action failed: ${err}`));
}
$('win-min')?.addEventListener('click', () => windowCommand('window_minimize'));
$('win-max')?.addEventListener('click', () => windowCommand('window_toggle_maximize'));
$('win-close')?.addEventListener('click', () => windowCommand('window_close'));

init().catch((err) => {
  document.body.innerHTML = `<pre style="color:#fff;padding:16px">Init failed: ${err?.stack || err}</pre>`;
});
