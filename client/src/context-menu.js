// Right-click menu for the explorer.
//
// The item list is a pure function so the available actions can be tested
// without a DOM; openContextMenu only renders it and closes on the usual
// gestures (outside click, Escape, window blur).

import { el } from './dom.js';

let openMenu = null;

function onOutsideClick(event) {
  if (openMenu && !openMenu.contains(event.target)) closeContextMenu();
}

function onKeyDown(event) {
  if (event.key === 'Escape') {
    event.stopPropagation();
    closeContextMenu();
  }
}

/** Actions for a tree entry. Directories get folder-only entries. */
export function entryMenuItems(entry, { isRoot = false, isDir = Boolean(entry?.is_dir) } = {}) {
  const items = [
    { id: 'new-file', label: 'New File…' },
    { id: 'new-folder', label: 'New Folder…' },
    { id: 'rename', label: 'Rename', hint: 'F2', disabled: isRoot },
    { id: 'copy-path', label: 'Copy Path' },
  ];
  if (isDir) items.push({ id: 'search-in-folder', label: 'Search in Folder' });
  items.push({ id: 'reveal-terminal', label: 'Open in Terminal' });
  items.push({ id: 'delete', label: 'Delete', hint: 'Trash', danger: true, disabled: isRoot });
  return items;
}

export function closeContextMenu() {
  if (!openMenu) return;
  openMenu.remove();
  openMenu = null;
  document.removeEventListener('mousedown', onOutsideClick, true);
  document.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('blur', closeContextMenu);
}

/** Show `items` at a point; `onSelect(id)` runs the chosen action. */
export function openContextMenu({ x, y, items, onSelect }) {
  closeContextMenu();

  const menu = el('div', 'ctx-menu');
  menu.setAttribute('role', 'menu');
  for (const item of items) {
    const row = el('button', `ctx-row${item.danger ? ' danger' : ''}`, item.label);
    row.type = 'button';
    row.setAttribute('role', 'menuitem');
    row.disabled = Boolean(item.disabled);
    if (item.hint) row.appendChild(el('span', 'ctx-hint', item.hint));
    row.addEventListener('click', () => {
      closeContextMenu();
      onSelect?.(item.id);
    });
    menu.appendChild(row);
  }

  document.body.appendChild(menu);
  // Measure after mounting, then keep the menu inside the window.
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(6, Math.min(x, window.innerWidth - rect.width - 8))}px`;
  menu.style.top = `${Math.max(6, Math.min(y, window.innerHeight - rect.height - 8))}px`;

  openMenu = menu;
  document.addEventListener('mousedown', onOutsideClick, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('blur', closeContextMenu);
  return menu;
}
