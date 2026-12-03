// Explorer sidebar: lazily lists directories over Tauri IPC.
// Dirs expand on click (or Enter/Space); files call back into the editor.
// Rows carry depth-based indent, drawn icons, and ellipsis-truncated labels.
// Git statuses (when provided) tint the label: added green, modified blue.

import { invoke, ipcAvailable } from './ipc.js';
import { chevronDownIcon, eyeIcon, eyeOffIcon, folderIcon, fileIcon } from './icons.js';
import { joinPath } from './path.js';
import { replay } from './motion.js';
import { KEYS, persist, readJson } from './storage.js';
import { passesIgnoreFilter, treeRowClass } from './tree-ignore.js';
import { entryMenuItems, openContextMenu } from './context-menu.js';

function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

function elFromHtml(tag, className, html) {
  const node = el(tag, className);
  node.innerHTML = html;
  return node;
}

const EXT_KIND = {
  ts: 'fi-blue', tsx: 'fi-blue', js: 'fi-blue', jsx: 'fi-blue',
  mjs: 'fi-blue', cjs: 'fi-blue', mts: 'fi-blue', cts: 'fi-blue',
  json: 'fi-amber', jsonc: 'fi-amber', toml: 'fi-amber', ini: 'fi-amber', lock: 'fi-amber',
  rs: 'fi-amber', py: 'fi-green', rb: 'fi-red',
  html: 'fi-p', htm: 'fi-p', xml: 'fi-p', svg: 'fi-p', css: 'fi-p', scss: 'fi-p', less: 'fi-p',
  sh: 'fi-green', bash: 'fi-green', zsh: 'fi-green',
  yml: 'fi-blue', yaml: 'fi-blue',
};

function kindForName(name = '') {
  const ext = name.toLowerCase().includes('.') ? name.split('.').pop().toLowerCase() : '';
  return EXT_KIND[ext] || '';
}

/* --- ignored entries --------------------------------------------------- */

// Ignored rows are dimmed by default and hidden when asked. The state lives
// here because the app mounts exactly one tree; a remount (project switch or
// refresh) re-reads it from storage.
let hideIgnored = false;
// Callbacks of the currently mounted tree, for actions that change the
// filesystem (rename, delete, file creation) or leave the explorer.
let treeRefresh = null;
let treeStatus = null;
let treeOpen = null;
let treeSearchIn = null;
let treeOpenTerminal = null;

function loadIgnoreFilter() {
  hideIgnored = Boolean(readJson(KEYS.TREE, { hideIgnored: false }).hideIgnored);
}

function syncIgnoreButton() {
  const btn = document.getElementById('tree-ignore-toggle');
  if (!btn) return;
  btn.innerHTML = hideIgnored ? eyeOffIcon : eyeIcon;
  btn.classList.toggle('on', hideIgnored);
  btn.setAttribute('aria-pressed', hideIgnored ? 'true' : 'false');
  btn.title = hideIgnored ? 'Show ignored files' : 'Hide ignored files';
  btn.setAttribute('aria-label', btn.title);
}

function bindIgnoreToggle(requestRefresh) {
  const btn = document.getElementById('tree-ignore-toggle');
  if (!btn) return;
  // Assignment, not addEventListener: a remount must not stack handlers.
  btn.onclick = () => {
    hideIgnored = !hideIgnored;
    persist(KEYS.TREE, { hideIgnored });
    syncIgnoreButton();
    requestRefresh?.();
  };
}

/* --- file operations --------------------------------------------------- */

function parentDir(path = '') {
  return path.replace(/[\\/][^\\/]*$/, '');
}

function findRow(path) {
  return [...document.querySelectorAll('.tree-node')].find((row) => row.dataset.path === path);
}

function waitFor(predicate, timeout = 2000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (predicate() || Date.now() - started > timeout) resolve();
      else setTimeout(tick, 50);
    };
    tick();
  });
}

/** Swap a row's label for an input; Enter commits, Escape restores. */
function beginRename(entry, row) {
  if (!row) return;
  const label = row.querySelector('.label');
  if (!label || row.querySelector('.tree-inline-input')) return;

  const input = document.createElement('input');
  input.className = 'tree-inline-input';
  input.value = entry.name;
  input.setAttribute('aria-label', `Rename ${entry.name}`);
  label.replaceWith(input);
  input.focus();
  input.select();

  let settled = false;
  const restore = () => {
    if (settled) return;
    settled = true;
    input.replaceWith(label);
  };
  const commit = async () => {
    if (settled) return;
    const name = input.value.trim();
    if (!name || name === entry.name) return restore();
    settled = true;
    try {
      await invoke('fs_rename', { from: entry.path, to: joinPath(parentDir(entry.path), name) });
      treeRefresh?.();
    } catch (err) {
      settled = false;
      restore();
      treeStatus?.(`Rename failed: ${err}`);
    }
  };

  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      restore();
    }
  });
  input.addEventListener('blur', () => {
    if (!settled) commit();
  });
}

/** Add an inline name field as the first row of `dirPath`. */
async function beginCreate(dirPath, kind) {
  const row = findRow(dirPath);
  if (!row || row.dataset.isDir !== 'true') return;
  if (!row.classList.contains('expanded')) {
    row.click();
    await waitFor(() => row.classList.contains('expanded'));
  }
  const container = row.parentElement?.querySelector('.tree-children');
  if (!container) return;

  const holder = el('div', 'tree-node create-row');
  holder.style.setProperty(
    '--depth',
    String(Number(row.style.getPropertyValue('--depth') || 0) + 1)
  );
  const input = document.createElement('input');
  input.className = 'tree-inline-input';
  input.placeholder = kind === 'dir' ? 'New folder name' : 'New file name';
  input.setAttribute('aria-label', input.placeholder);
  holder.appendChild(input);
  container.prepend(holder);
  input.focus();

  let settled = false;
  const finish = () => {
    settled = true;
    holder.remove();
  };
  const commit = async () => {
    if (settled) return;
    const name = input.value.trim();
    if (!name) return finish();
    const target = joinPath(dirPath, name);
    try {
      await invoke(kind === 'dir' ? 'fs_create_dir' : 'fs_create_file', { path: target });
      finish();
      treeRefresh?.();
      if (kind === 'file') treeOpen?.({ name, path: target });
    } catch (err) {
      finish();
      treeStatus?.(`Create failed: ${err}`);
    }
  };

  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      finish();
    }
  });
  input.addEventListener('blur', () => {
    if (!settled) commit();
  });
}

async function runEntryAction(id, entry, isRoot) {
  const dir = entry.is_dir ? entry.path : parentDir(entry.path);
  switch (id) {
    case 'new-file':
      return beginCreate(dir, 'file');
    case 'new-folder':
      return beginCreate(dir, 'dir');
    case 'rename':
      return beginRename(entry, findRow(entry.path));
    case 'copy-path':
      try {
        await navigator.clipboard.writeText(entry.path);
        treeStatus?.(`Copied ${entry.path}`);
      } catch {
        treeStatus?.(entry.path);
      }
      return;
    case 'search-in-folder':
      return treeSearchIn?.(dir);
    case 'reveal-terminal':
      return treeOpenTerminal?.(dir);
    case 'delete': {
      if (isRoot) return;
      if (!window.confirm(`Move “${entry.name}” to the trash?`)) return;
      try {
        await invoke('fs_delete', { path: entry.path });
        treeRefresh?.();
        treeStatus?.(`Moved ${entry.name} to the trash`);
      } catch (err) {
        treeStatus?.(`Delete failed: ${err}`);
      }
      return;
    }
    default:
      return undefined;
  }
}

function openEntryMenu(event, entry, isRoot) {
  event.preventDefault();
  event.stopPropagation();
  openContextMenu({
    x: event.clientX,
    y: event.clientY,
    items: entryMenuItems(entry, { isRoot, isDir: Boolean(entry.is_dir) }),
    onSelect: (id) => runEntryAction(id, entry, isRoot),
  });
}

function note(text, depth = 0) {
  const node = el('div', 'tree-note', text);
  node.style.setProperty('--depth', String(depth));
  return node;
}

function rowShell({ className, path, depth, label, ignored = false }) {
  const row = el('div', className);
  row.dataset.path = path;
  if (ignored) row.title = 'Ignored by git — still openable';
  row.style.setProperty('--depth', String(depth));
  row.setAttribute('role', 'treeitem');
  row.setAttribute('aria-label', label);
  if (className.includes('dir')) {
    row.setAttribute('aria-expanded', 'false');
  }
  row.tabIndex = 0;
  // Keyboard parity with click.
  row.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      row.click();
    }
  });
  return row;
}

function fileNode(entry, onOpen, depth) {
  const row = rowShell({
    className: treeRowClass('tree-node file', entry),
    path: entry.path,
    depth,
    label: entry.name,
    ignored: entry.ignored,
  });
  row.appendChild(el('span', 'spacer12'));
  const kind = kindForName(entry.name);
  const icon = elFromHtml('span', `icon${kind ? ` ${kind}` : ''}`, fileIcon);
  row.appendChild(icon);
  row.appendChild(el('span', 'label', entry.name));
  row.dataset.isDir = 'false';
  row.addEventListener('click', () => onOpen(entry));
  row.addEventListener('dblclick', (event) => {
    event.stopPropagation();
    beginRename(entry, row);
  });
  row.addEventListener('contextmenu', (event) => openEntryMenu(event, entry, false));
  row.addEventListener('keydown', (event) => {
    if (event.key === 'F2') {
      event.preventDefault();
      beginRename(entry, row);
    }
  });
  return row;
}

function dirNode(entry, onOpen, onStatus, depth) {
  const isRoot = depth === 0;
  // The dir is a block container: the clickable row and the nested
  // children list stay out of each other's layout flow.

  const row = rowShell({
    className: treeRowClass(`tree-node dir${isRoot ? ' root' : ''}`, entry),
    path: entry.path,
    depth,
    label: entry.name,
    ignored: entry.ignored,
  });

  const caret = elFromHtml('span', 'caret', chevronDownIcon);
  row.appendChild(caret);
  const icon = elFromHtml('span', 'icon', folderIcon);
  if (!isRoot) icon.style.color = 'var(--text-dim)';
  row.appendChild(icon);
  row.appendChild(el('span', 'label', entry.name));

  const children = el('div', 'tree-children hidden');
  let loaded = false;

  async function expand() {
    if (!loaded) {
      children.replaceChildren(note('loading…', depth + 1));
      try {
        const entries = await invoke('fs_list_dir', { path: entry.path });
        const visible = entries.filter((child) => passesIgnoreFilter(child, hideIgnored));
        const nodes = visible.map((child) =>
          child.is_dir
            ? dirNode(child, onOpen, onStatus, depth + 1)
            : fileNode(child, onOpen, depth + 1)
        );
        if (nodes.length === 0) {
          nodes.push(note(entries.length ? 'only ignored entries' : 'empty', depth + 1));
        }
        children.replaceChildren(...nodes);
        loaded = true;
      } catch (err) {
        onStatus(`Could not read ${entry.path}: ${err}`);
        children.replaceChildren();
      }
    }
    children.classList.remove('hidden');
    replay(children, 'children-in');
    row.classList.add('expanded');
    row.setAttribute('aria-expanded', 'true');
  }

  function collapse() {
    children.classList.add('hidden');
    row.classList.remove('expanded');
    row.setAttribute('aria-expanded', 'false');
  }

  row.addEventListener('click', () => {
    if (row.classList.contains('expanded')) {
      collapse();
    } else {
      expand();
    }
  });

  row.dataset.isDir = 'true';
  row.addEventListener('contextmenu', (event) => openEntryMenu(event, entry, isRoot));
  row.addEventListener('keydown', (event) => {
    if (event.key === 'F2' && !isRoot) {
      event.preventDefault();
      beginRename(entry, row);
    }
  });
  if (!isRoot) {
    row.addEventListener('dblclick', (event) => {
      event.stopPropagation();
      event.preventDefault();
      beginRename(entry, row);
    });
  }

  const wrapper = el('div', 'tree-entry');
  wrapper.appendChild(row);
  wrapper.appendChild(children);
  return wrapper;
}

/**
 * Fill `rootEl` with a tree rooted at `rootPath` (the active project).
 * Calls `onStatus(message)` on failures, `onOpen(entry)` on file click.
 * Returns `{ setActiveFile(path), setGitStatus(changes), collapseAll() }`.
 */
export async function mountFileTree(
  rootEl,
  { rootPath, onOpen, onStatus, requestRefresh, onSearchInFolder, onOpenInTerminal }
) {
  rootEl.replaceChildren();
  treeRefresh = requestRefresh ?? null;
  treeStatus = onStatus ?? null;
  treeOpen = onOpen ?? null;
  treeSearchIn = onSearchInFolder ?? null;
  treeOpenTerminal = onOpenInTerminal ?? null;
  loadIgnoreFilter();
  syncIgnoreButton();
  bindIgnoreToggle(requestRefresh);

  if (!ipcAvailable()) {
    rootEl.appendChild(
      note('No Tauri IPC here — run the desktop app to browse files')
    );
    return { setActiveFile() {}, setGitStatus() {}, collapseAll() {} };
  }
  if (!rootPath) {
    rootEl.appendChild(note('No project folder — pick one from Projects'));
    return { setActiveFile() {}, setGitStatus() {}, collapseAll() {} };
  }

  let gitByPath = null; // Map<absolute path, code>

  function applyGitStatus() {
    if (!gitByPath) return;
    rootEl.querySelectorAll('.tree-node.file').forEach((row) => {
      const code = gitByPath.get(row.dataset.path);
      if (code) {
        row.dataset.git = code;
        row.title = `git: ${code}`;
      } else {
        delete row.dataset.git;
        row.removeAttribute('title');
      }
    });
  }

  try {
    const rootName = rootPath.split(/[\\/]/).filter(Boolean).pop() || rootPath;
    const root = dirNode(
      { name: rootName, path: rootPath, is_dir: true },
      onOpen,
      onStatus,
      0
    );
    rootEl.appendChild(root);
    root.querySelector('.tree-node')?.click(); // expand the root on startup
    onStatus(`Ready — ${rootPath}`);
  } catch (err) {
    onStatus(`Explorer failed: ${err}`);
  }

  return {
    setActiveFile(path) {
      rootEl.querySelectorAll('.tree-node.sel').forEach((n) => n.classList.remove('sel'));
      if (!path) return;
      const target = rootEl.querySelector(`.tree-node[data-path="${CSS.escape(path)}"]`);
      if (target) {
        target.classList.add('sel');
        target.scrollIntoView({ block: 'nearest' });
      }
    },
    collapseAll() {
      rootEl.querySelectorAll('.tree-node.expanded').forEach((n) => n.click());
    },
    // Header buttons create at the project root, same flow as the menu.
    newEntry(kind) {
      return beginCreate(rootPath, kind);
    },
    // changes: [{ code: 'M', path: 'relative/path' }] — matched by suffix
    setGitStatus(changes) {
      gitByPath = null;
      if (changes && changes.length) {
        gitByPath = new Map();
        const rootPrefix = rootEl.querySelector('.tree-node.root')?.dataset.path ?? '';
        for (const change of changes) {
          const abs = joinPath(rootPrefix, change.path);
          gitByPath.set(abs, change.code);
        }
      }
      applyGitStatus();
    },
  };
}
