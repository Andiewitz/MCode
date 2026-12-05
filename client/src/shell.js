// Shell state machine: side panel, bottom panel tabs, terminal docking, and
// the right sidebar. The terminal view is a single DOM subtree that is moved
// between hosts so xterm/PTY sessions survive docking changes.

import { $ } from './dom.js';
import { replay } from './motion.js';
import { KEYS, persist } from './storage.js';
import {
  terminalIcon,
  plusIcon,
  closeIcon,
  dockBottomIcon,
  gitIcon,
  playIcon,
  pluginsIcon,
  problemsIcon,
} from './icons.js';

const FILES_ICON =
  '<svg class="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h3.5l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>';
const SEARCH_RAIL_ICON =
  '<svg class="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>';

export function createShell({ getLayout, getTerminal, getRootPath, onOutputRead }) {
  const app = $('app');
  const railBtns = {
    files: $('tool-files'),
    search: $('tool-search'),
    git: $('tool-git'),
    run: $('tool-run'),
    plugins: $('tool-plugins'),
  };
  const railBottomBtns = { terminal: $('tool-terminal'), problems: $('tool-problems') };
  const sideViews = {
    files: $('view-files'),
    search: $('view-search'),
    git: $('view-git'),
    run: $('view-run'),
    plugins: $('view-plugins'),
  };
  const bottomTabBtns = {
    terminal: $('tab-terminal'),
    problems: $('tab-problems'),
    output: $('tab-output'),
  };
  const bottomViews = {
    terminal: $('terminal-view'),
    problems: $('problems-view'),
    output: $('output-view'),
  };
  const bottomIsland = $('bottom-island');
  const rightTerminalBody = $('right-terminal-body');
  const terminalDockBtn = $('terminal-dock-btn');
  const terminalNewBtn = $('terminal-new');
  const bottomCloseBtn = $('bottom-close');
  const rightTerminalNewBtn = $('right-terminal-new');
  const rightTerminalDockBtn = $('right-terminal-dock');
  const rightTerminalCloseBtn = $('right-terminal-close');
  const searchInput = $('search-input');

  let sideTool = 'files';
  let bottomTab = 'terminal';
  let termDock = 'bottom';
  let rightOpen = false;

  function decorate() {
    terminalDockBtn.innerHTML = terminalIcon;
    terminalNewBtn.innerHTML = plusIcon;
    bottomCloseBtn.innerHTML = closeIcon;
    rightTerminalNewBtn.innerHTML = plusIcon;
    rightTerminalDockBtn.innerHTML = dockBottomIcon;
    rightTerminalCloseBtn.innerHTML = closeIcon;

    const railIcons = {
      files: FILES_ICON,
      search: SEARCH_RAIL_ICON,
      git: gitIcon,
      run: playIcon(20),
      plugins: pluginsIcon,
    };
    for (const [key, btn] of Object.entries(railBtns)) {
      btn.insertAdjacentHTML('afterbegin', railIcons[key]);
    }
    for (const [key, btn] of Object.entries(railBottomBtns)) {
      btn.insertAdjacentHTML('afterbegin', key === 'terminal' ? terminalIcon : problemsIcon);
    }
  }

  function load(saved = {}) {
    sideTool = saved.side ?? 'files';
    bottomTab = saved.bottom ?? 'terminal';
    termDock = saved.termDock === 'right' ? 'right' : 'bottom';
    rightOpen = termDock === 'right' && Boolean(saved.rightOpen);
    if (termDock === 'right' && bottomTab === 'terminal') bottomTab = '';
  }

  function saveShell() {
    persist(KEYS.SHELL, { side: sideTool, bottom: bottomTab, termDock, rightOpen });
  }

  function setSideTool(name) {
    sideTool = name;
    for (const [key, btn] of Object.entries(railBtns)) {
      btn.classList.toggle('on', key === name);
      btn.setAttribute('aria-pressed', key === name ? 'true' : 'false');
    }
    for (const [key, view] of Object.entries(sideViews)) {
      const shown = key === name;
      const wasShown = !view.classList.contains('hidden');
      view.classList.toggle('hidden', !shown);
      // Re-entering is a user action; a repeated call for the visible view is
      // not, and replaying there is what made panels flash.
      if (shown && !wasShown) replay(view, 'anim-in');
    }
    getLayout()?.setSideCollapsed(name === '');
    if (name === 'search') setTimeout(() => searchInput.focus(), 0);
    saveShell();
  }

  function toggleSideTool(name) {
    setSideTool(sideTool === name ? '' : name);
  }

  function renderBottomTabs() {
    // The CSS paints the whole island charcoal while the terminal shows;
    // Problems and Output keep the themed surface.
    bottomIsland.dataset.view = bottomTab;
    for (const [key, btn] of Object.entries(bottomTabBtns)) {
      btn.classList.toggle('on', key === bottomTab);
      btn.setAttribute('aria-selected', key === bottomTab ? 'true' : 'false');
    }
    for (const [key, view] of Object.entries(bottomViews)) {
      const shown = key === bottomTab;
      const wasShown = !view.classList.contains('hidden');
      view.classList.toggle('hidden', !shown);
      // Opacity only: a transform over the terminal would blur its canvas.
      if (shown && !wasShown) replay(view, 'fade-in');
    }
    getLayout()?.setBottomCollapsed(bottomTab === '');
  }

  function applyRightOpen() {
    app.dataset.right = rightOpen ? 'expanded' : 'collapsed';
    app.dataset.termDock = termDock;
    getLayout()?.reflow();
    const active = termDock === 'right' && rightOpen;
    terminalDockBtn.classList.toggle('on', active);
    terminalDockBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  // The terminal panel is a single DOM subtree. Moving it keeps every xterm
  // instance and PTY session alive, so a running TUI survives the dock change.
  function placeTerminalView() {
    const view = bottomViews.terminal;
    if (!view) return;
    if (termDock === 'right') {
      if (view.parentElement !== rightTerminalBody) rightTerminalBody.appendChild(view);
      view.classList.remove('hidden');
      return;
    }
    if (view.parentElement !== bottomIsland) {
      bottomIsland.insertBefore(view, bottomViews.problems);
    }
    view.classList.toggle('hidden', bottomTab !== 'terminal');
  }

  function fitTerminalSoon() {
    requestAnimationFrame(() => getTerminal()?.fit());
  }

  function setRightOpen(open) {
    if (open && termDock !== 'right') {
      setTerminalDock('right');
      return;
    }
    rightOpen = Boolean(open);
    applyRightOpen();
    placeTerminalView();
    saveShell();
    if (rightOpen) {
      getTerminal()?.show(getRootPath());
      fitTerminalSoon();
    }
  }

  function setTerminalDock(dock) {
    const next = dock === 'right' ? 'right' : 'bottom';
    if (next === termDock) {
      if (next === 'right') setRightOpen(true);
      else setBottomTab('terminal');
      return;
    }
    termDock = next;
    if (next === 'right') {
      rightOpen = true;
      // The bottom island only holds a terminal when it is docked there.
      if (bottomTab === 'terminal') bottomTab = '';
    } else {
      rightOpen = false;
      bottomTab = 'terminal';
    }
    renderBottomTabs();
    applyRightOpen();
    placeTerminalView();
    saveShell();
    getTerminal()?.show(getRootPath());
    fitTerminalSoon();
  }

  function setBottomTab(name) {
    if (name === 'terminal' && termDock === 'right') {
      setRightOpen(true);
      return;
    }
    bottomTab = name;
    renderBottomTabs();
    placeTerminalView();
    if (name === 'terminal') {
      getTerminal()?.show(getRootPath());
    }
    if (name === 'output') onOutputRead?.();
    saveShell();
  }

  function toggleBottomTab(name) {
    if (name === 'terminal' && termDock === 'right') {
      setRightOpen(!rightOpen);
      return;
    }
    setBottomTab(bottomTab === name ? '' : name);
  }

  function toggleTerminalDock() {
    if (termDock === 'right') setRightOpen(!rightOpen);
    else setTerminalDock('right');
  }

  function revealTerminal() {
    if (termDock === 'right') setRightOpen(true);
    else setBottomTab('terminal');
  }

  function bind() {
    for (const [key, btn] of Object.entries(railBtns)) {
      btn.addEventListener('click', () => toggleSideTool(key));
    }
    for (const [key, btn] of Object.entries(railBottomBtns)) {
      btn.addEventListener('click', () => toggleBottomTab(key));
    }
    for (const [key, btn] of Object.entries(bottomTabBtns)) {
      btn.addEventListener('click', () => setBottomTab(key));
    }
    terminalNewBtn.addEventListener('click', async () => {
      await getTerminal()?.add(getRootPath());
      revealTerminal();
    });
    bottomCloseBtn.addEventListener('click', () => setBottomTab(''));
    terminalDockBtn.addEventListener('click', toggleTerminalDock);
    rightTerminalNewBtn.addEventListener('click', async () => {
      await getTerminal()?.add(getRootPath());
      setRightOpen(true);
    });
    rightTerminalDockBtn.addEventListener('click', () => setTerminalDock('bottom'));
    rightTerminalCloseBtn.addEventListener('click', () => setRightOpen(false));
  }

  return {
    decorate,
    load,
    saveShell,
    bind,
    setSideTool,
    toggleSideTool,
    renderBottomTabs,
    applyRightOpen,
    placeTerminalView,
    fitTerminalSoon,
    setRightOpen,
    setTerminalDock,
    setBottomTab,
    toggleBottomTab,
    toggleTerminalDock,
    revealTerminal,
    get sideTool() {
      return sideTool;
    },
    get bottomTab() {
      return bottomTab;
    },
    get termDock() {
      return termDock;
    },
    get rightOpen() {
      return rightOpen;
    },
  };
}
