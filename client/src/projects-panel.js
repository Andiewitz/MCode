// Projects switcher: current project card, recent project list, and the
// folder picker. Switching itself stays in the composition root because it
// touches the tree, terminals, editor, search, and git panels.

import { $, el, elSpan } from './dom.js';
import { invoke, ipcAvailable } from './ipc.js';
import { baseName } from './path.js';
import { createPopover, placeBelow } from './popover.js';
import { KEYS, persist, readStringArray } from './storage.js';
import { folderIcon, plusIcon, chevronDownIcon } from './icons.js';

export function createProjectsPanel({ getRootPath, onSwitch, setStatus, closeSiblings }) {
  const pop = $('projects-pop');
  const anchor = $('project-chip');
  let recentProjects = [];

  $('project-icon').innerHTML = folderIcon;
  $('project-caret').innerHTML = chevronDownIcon;

  function loadRecent() {
    recentProjects = readStringArray(KEYS.PROJECTS);
  }

  function remember(path) {
    if (!path) return;
    recentProjects = [path, ...recentProjects.filter((p) => p !== path)].slice(0, 8);
    persist(KEYS.PROJECTS, recentProjects);
  }

  function projectRow(path) {
    const row = el('button', 'menu-row project-row');
    row.type = 'button';
    row.title = path;
    row.append(elSpan('proj-name', baseName(path)), elSpan('proj-path', path));
    row.addEventListener('click', () => onSwitch(path));
    return row;
  }

  function currentProjectCard() {
    const card = el('div', 'proj-current');
    const rootPath = getRootPath();
    if (!rootPath) {
      card.appendChild(elSpan('empty-note', 'No project open'));
      return card;
    }
    const icon = el('span', 'proj-current-icon');
    icon.innerHTML = folderIcon;
    const info = el('div', 'proj-current-info');
    info.append(elSpan('proj-name', baseName(rootPath)), elSpan('proj-path', rootPath));
    card.title = rootPath;
    card.append(icon, info);
    return card;
  }

  function newProjectButton() {
    const btn = el('button', 'proj-new');
    btn.type = 'button';
    btn.title = 'Choose a folder to open as a project';
    const icon = el('span', 'proj-new-icon');
    icon.innerHTML = plusIcon;
    btn.append(icon, document.createTextNode('New Project'));
    btn.addEventListener('click', pickProject);
    return btn;
  }

  async function pickProject() {
    if (!ipcAvailable()) {
      setStatus('Opening folders needs the Tauri desktop runtime');
      return;
    }
    popover.hide();
    try {
      const selected = await invoke('plugin:dialog|open', {
        options: {
          title: 'Open project folder',
          directory: true,
          multiple: false,
          defaultPath: getRootPath() || undefined,
        },
      });
      if (typeof selected === 'string' && selected) await onSwitch(selected);
    } catch (err) {
      setStatus(`Could not open the folder picker: ${err}`);
    }
  }

  function render() {
    const rootPath = getRootPath();
    const others = recentProjects.filter((path) => path !== rootPath);
    const nodes = [
      elSpan('lbl', 'Current project'),
      currentProjectCard(),
      newProjectButton(),
    ];
    if (others.length > 0) {
      const list = el('div', 'project-list');
      list.append(...others.map(projectRow));
      nodes.push(elSpan('lbl', 'Recent'), list);
    }
    pop.replaceChildren(...nodes);
  }

  const popover = createPopover({
    element: pop,
    anchor,
    closeSiblings,
    render,
    place: (rect, element) => placeBelow(rect, element, { clampLeft: true }),
  });

  return {
    loadRecent,
    remember,
    show: popover.show,
    hide: popover.hide,
    toggle: popover.toggle,
    isOpen: popover.isOpen,
    get recent() {
      return recentProjects;
    },
  };
}
