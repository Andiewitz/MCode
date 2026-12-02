// Command palette: Ctrl+P quick-opens project files, Ctrl+Shift+P runs shell
// commands. The explorer tree is lazy, so the palette keeps its own flat index
// of the project: built in the background, refreshed when it may be stale, and
// dropped when the project or the file tree changes.

import { $, el } from './dom.js';
import { ipcAvailable } from './ipc.js';
import { baseName } from './path.js';
import { fileIcon, paletteIcon, searchIcon } from './icons.js';
import { rankFiles, rank } from './fuzzy.js';
import { collectFiles } from './file-index.js';

const MAX_ROWS = 40;
// An index this old may predate files added by git, a build or a terminal
// command, so opening the palette refreshes it in the background.
const STALE_MS = 5000;

function dirPart(rel) {
  const cut = Math.max(rel.lastIndexOf('/'), rel.lastIndexOf('\\'));
  return cut > 0 ? rel.slice(0, cut) : '.';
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
  let filesAt = 0;
  let filesToken = 0;
  let closeToken = 0;
  let closeTimer = 0;
  let lastFocus = null;

  iconEl.innerHTML = searchIcon;

  /** Walk the project now; `keep` leaves the old list on screen meanwhile. */
  function build(rootPath, { keep = false } = {}) {
    const token = ++filesToken;
    filesAt = Date.now();
    if (!keep) {
      files = null;
      filesRoot = rootPath;
    }
    collectFiles(rootPath).then(
      (found) => {
        if (token !== filesToken) return;
        files = found;
        filesRoot = rootPath;
        if (open) render();
      },
      () => {
        // Keep the old list and let the next open retry.
        if (token === filesToken) filesAt = 0;
      }
    );
  }

  /** Build the index when missing, or refresh it when it may be stale. */
  function ensureFiles() {
    if (!ipcAvailable()) return;
    const rootPath = getRootPath();
    if (!rootPath) return;
    const current = Boolean(files) && filesRoot === rootPath;
    if (current && Date.now() - filesAt < STALE_MS) return;
    build(rootPath, { keep: current });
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
      if (!ipcAvailable()) {
        notice = 'Quick open needs the desktop app';
      } else if (!getRootPath()) {
        notice = 'Open a project to quick-open its files';
      } else {
        ensureFiles();
        if (!files) notice = 'Indexing project…';
        else if (files.length === 0) notice = 'This project has no files to index yet';
        else items = rankFiles(query, files).slice(0, MAX_ROWS);
      }
    } else {
      items = rank(query, getCommands(), (command) => command.label).slice(0, MAX_ROWS);
    }

    selected = items.length === 0 ? 0 : Math.min(selected, items.length - 1);

    if (notice) {
      list.replaceChildren(el('div', 'palette-empty', notice));
      return;
    }
    if (items.length === 0) {
      list.replaceChildren(el('div', 'palette-empty', query ? 'No matching files' : 'Nothing to show'));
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

  /** Forget the index (project switched, or files changed on disk). */
  function invalidate() {
    filesToken += 1;
    files = null;
    filesRoot = null;
    filesAt = 0;
  }

  /** Build the index in the background so the first Ctrl+P is instant. */
  function warm() {
    ensureFiles();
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
    warm,
    isOpen: () => open,
    get indexed() {
      return files ? files.length : 0;
    },
  };
}
