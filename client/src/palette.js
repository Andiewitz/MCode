// Command palette: Ctrl+P quick-opens project files, Ctrl+Shift+P runs shell
// commands. The explorer tree is lazy, so the palette builds its own flat
// index of the project once per root and keeps it until the root changes.

import { $, el } from './dom.js';
import { invoke, ipcAvailable } from './ipc.js';
import { baseName } from './path.js';
import { fileIcon, paletteIcon, searchIcon } from './icons.js';
import { rank } from './fuzzy.js';

const MAX_ROWS = 40;
const MAX_FILES = 6000;
// Directories nobody wants to fuzzy-open a file from.
const SKIP_DIRS = new Set([
  'node_modules',
  'target',
  'dist',
  'build',
  'vendor',
  'coverage',
  'venv',
  '__pycache__',
]);

function relPath(root, path) {
  const rel = path.startsWith(root) ? path.slice(root.length) : path;
  return rel.replace(/^[\\/]+/, '');
}

function dirPart(rel) {
  const cut = Math.max(rel.lastIndexOf('/'), rel.lastIndexOf('\\'));
  return cut > 0 ? rel.slice(0, cut) : '.';
}

/** Flat list of files under `rootPath` (depth-first, caps and skip dirs). */
export async function collectFiles(rootPath, { max = MAX_FILES } = {}) {
  const files = [];
  const stack = [rootPath];
  while (stack.length > 0 && files.length < max) {
    const dir = stack.pop();
    let entries;
    try {
      entries = await invoke('fs_list_dir', { path: dir });
    } catch {
      continue; // unreadable directory — keep walking the rest
    }
    for (const entry of entries) {
      if (entry.is_dir) {
        const name = entry.name.toLowerCase();
        if (!name.startsWith('.') && !SKIP_DIRS.has(name)) stack.push(entry.path);
      } else if (files.length < max) {
        files.push({ name: entry.name, path: entry.path });
      }
    }
  }
  return files;
}

export function createPalette({ getRootPath, getCommands, onOpenFile }) {
  const rootEl = $('palette');
  const scrim = $('palette-scrim');
  const input = $('palette-input');
  const list = $('palette-list');
  const modeEl = $('palette-mode');
  const hintEl = $('palette-hint');
  const iconEl = $('palette-icon');

  let mode = 'files';
  let open = false;
  let selected = 0;
  let items = [];
  let files = null;
  let filesRoot = null;
  let filesToken = 0;
  let closeToken = 0;
  let closeTimer = 0;
  let lastFocus = null;

  iconEl.innerHTML = searchIcon;

  async function ensureFiles() {
    const rootPath = getRootPath();
    if (!rootPath) return;
    if (files && filesRoot === rootPath) return;
    filesRoot = rootPath;
    files = null;
    const token = ++filesToken;
    let found = [];
    try {
      found = await collectFiles(rootPath);
    } catch {
      found = [];
    }
    if (token !== filesToken) return;
    files = found.map((file) => ({ ...file, rel: relPath(rootPath, file.path) }));
    if (open) render();
  }

  function paint() {
    [...list.children].forEach((row, index) => {
      const on = index === selected;
      row.classList.toggle('on', on);
      row.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    list.children[selected]?.scrollIntoView({ block: 'nearest' });
  }

  function render() {
    const query = input.value.trim();
    let notice = '';

    if (mode === 'files') {
      if (!ipcAvailable()) notice = 'Quick open needs the desktop app';
      else if (!getRootPath()) notice = 'Open a project to quick-open its files';
      else if (!files) {
        notice = 'Indexing project…';
        ensureFiles();
      }
      items = files && mode === 'files' ? rank(query, files, (file) => file.rel).slice(0, MAX_ROWS) : [];
    } else {
      items = rank(query, getCommands(), (command) => command.label).slice(0, MAX_ROWS);
    }

    selected = items.length === 0 ? 0 : Math.min(selected, items.length - 1);

    if (notice) {
      list.replaceChildren(el('div', 'palette-empty', notice));
      return;
    }
    if (items.length === 0) {
      list.replaceChildren(el('div', 'palette-empty', query ? 'No matches' : 'Nothing to show'));
      return;
    }

    list.replaceChildren(
      ...items.map((item, index) => {
        const row = el('button', 'palette-row');
        row.type = 'button';
        row.tabIndex = -1;
        row.setAttribute('role', 'option');
        row.style.setProperty('--i', String(Math.min(index, 10)));

        const icon = el('span', `icon${mode === 'files' ? '' : ' accent'}`);
        icon.innerHTML = mode === 'files' ? fileIcon : paletteIcon;
        const label = el('span', 'label', mode === 'files' ? baseName(item.rel) : item.label);
        const hint = el('span', 'hint', mode === 'files' ? dirPart(item.rel) : item.hint ?? '');
        row.append(icon, label, hint);

        row.addEventListener('mousemove', () => {
          if (selected === index) return;
          selected = index;
          paint();
        });
        row.addEventListener('click', () => {
          selected = index;
          choose();
        });
        return row;
      })
    );
    paint();
  }

  function choose() {
    const item = items[selected];
    if (!item) return;
    const wasFiles = mode === 'files';
    close();
    if (wasFiles) onOpenFile?.(item.path);
    else item.run?.();
  }

  function openMode(next) {
    const wanted = next === 'commands' ? 'commands' : 'files';
    if (!open) {
      lastFocus = document.activeElement;
      open = true;
      clearTimeout(closeTimer);
      closeToken += 1;
      rootEl.classList.remove('closing');
      rootEl.classList.remove('hidden');
    }
    mode = wanted;
    modeEl.textContent = wanted === 'commands' ? 'Commands' : 'Files';
    iconEl.innerHTML = wanted === 'commands' ? paletteIcon : searchIcon;
    hintEl.textContent =
      wanted === 'commands' ? 'Enter runs · Esc closes' : 'Enter opens · Esc closes';
    input.value = '';
    selected = 0;
    render();
    input.focus();
  }

  function show(next = 'files') {
    openMode(next);
  }

  function close() {
    if (!open) return;
    open = false;
    rootEl.classList.add('closing');
    const token = ++closeToken;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (token !== closeToken || open) return;
      rootEl.classList.remove('closing');
      rootEl.classList.add('hidden');
    }, 140);
    const back = lastFocus;
    lastFocus = null;
    if (back?.focus) setTimeout(() => back.focus?.(), 0);
  }

  function toggle(next = 'files') {
    const wanted = next === 'commands' ? 'commands' : 'files';
    if (open && mode === wanted) close();
    else openMode(wanted);
  }

  /** Forget the file index (project switched, or files changed on disk). */
  function invalidate() {
    filesToken += 1;
    files = null;
    filesRoot = null;
  }

  input.addEventListener('input', () => {
    selected = 0;
    render();
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      selected = (selected + step + items.length) % items.length;
      paint();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      choose();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });

  scrim.addEventListener('click', close);

  return {
    show,
    toggle,
    close,
    invalidate,
    isOpen: () => open,
  };
}
