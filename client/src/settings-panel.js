// Settings panel: shell theme, accent, editor theme, and editor preferences.
// It owns the persisted theme/editor state and applies it to the body, the
// terminal, and the editor through getters supplied by the composition root.

import { $, el, elSpan } from './dom.js';
import { invoke } from './ipc.js';
import { KEYS, persist, readJson } from './storage.js';
import {
  closeIcon,
  settingsIcon,
  githubIcon,
  externalIcon,
  chevronLeftIcon,
  chevronRightIcon,
  paletteIcon,
} from './icons.js';
import { createPopover, placeBeside } from './popover.js';

const REPO_URL = 'https://github.com/Andiewitz/MCode';

// Each accent carries the ink that stays readable on top of it.
const ACCENTS = [
  { value: '#B5CEA5', ink: '#10140f' },
  { value: '#E2A277', ink: '#1a1209' },
  { value: '#2F6BEB', ink: '#ffffff' },
  { value: '#7C5CFF', ink: '#ffffff' },
  { value: '#E5731F', ink: '#ffffff' },
  { value: '#1FA37A', ink: '#ffffff' },
];
const DEFAULT_ACCENT = ACCENTS[0];

function accentInk(value) {
  const match = ACCENTS.find((a) => a.value.toLowerCase() === String(value).toLowerCase());
  return match ? match.ink : '#ffffff';
}
const FONT_SIZES = [12, 13, 14, 15];
const LIGHT_THEMES = new Set(['paper']);
const THEME_OPTIONS = [
  {
    id: 'dark',
    label: 'Default',
    frame: '#0a0b0a',
    island: 'rgba(24,26,23,0.8)',
    accent: '#B5CEA5',
  },
  { id: 'paper', label: 'Paper', frame: '#e2e5d9', island: '#fbfcf8', accent: '#B5CEA5' },
  { id: 'ember', label: 'Ember', frame: '#100e0c', island: 'rgba(36,28,24,0.8)', accent: '#E2A277' },
  { id: 'graphite', label: 'Graphite', frame: '#000000', island: '#101110', accent: '#B5CEA5' },
];
const EDITOR_THEME_OPTIONS = [
  { id: 'auto', label: 'Match shell' },
  { id: 'prettier', label: 'Prettier' },
];

const AUTO_PREVIEW = {
  dark: { k: '#d3a08a', s: '#9acd8f', n: '#6fc2c8', f: '#7fb6f0' },
  paper: { k: '#8a4b00', s: '#2c7a3f', n: '#226b72', f: '#2a5fb0' },
  ember: { k: '#e0a075', s: '#a9cf95', n: '#e2b872', f: '#8fb8f0' },
  graphite: { k: '#d3a08a', s: '#9acd8f', n: '#6fc2c8', f: '#7fb6f0' },
};
const PRETTIER_PREVIEW = {
  dark: { k: '#ff7ab2', s: '#7ee787', n: '#ffa657', f: '#79c0ff' },
  light: { k: '#d73a49', s: '#22863a', n: '#e36209', f: '#005cc5' },
};

export function createSettingsPanel({ getEditor, getTerminal, closeSiblings }) {
  const pop = $('settings-pop');
  const anchor = $('tool-settings');

  let theme = { theme: 'dark', accent: DEFAULT_ACCENT.value, editorTheme: 'auto' };
  let editorPrefs = { fontSize: 13, wordWrap: false };
  let themeSwitchFrame = 0;
  // 'menu' is the root list; 'appearance' and 'settings' are sub-views you
  // enter from it and return from with the back row.
  let view = 'menu';

  anchor.innerHTML = settingsIcon;

  function load() {
    theme = readJson(KEYS.THEME, theme);
    if (!THEME_OPTIONS.some((opt) => opt.id === theme.theme)) theme.theme = 'dark';
    // The pre-glass shell defaulted to an indigo accent; move it to the sage
    // signature so a saved profile does not keep the old blue chrome.
    if (String(theme.accent).toLowerCase() === '#2f6beb') theme.accent = DEFAULT_ACCENT.value;
    if (!EDITOR_THEME_OPTIONS.some((opt) => opt.id === theme.editorTheme)) theme.editorTheme = 'auto';

    editorPrefs = readJson(KEYS.EDITOR, editorPrefs);
    const size = Number(editorPrefs.fontSize);
    editorPrefs.fontSize = FONT_SIZES.includes(size) ? size : 13;
    editorPrefs.wordWrap = Boolean(editorPrefs.wordWrap);
  }

  function applyTheme() {
    // Theme changes swap many CSS variables at once. Disable transitions for a
    // frame so every control snaps to the new palette together instead of
    // animating through a muddy, flickering in-between state.
    document.body.classList.add('theme-switching');
    document.body.dataset.theme = theme.theme;
    document.body.style.setProperty('--accent', theme.accent);
    document.body.style.setProperty('--accent-ink', accentInk(theme.accent));
    document.querySelector('meta[name="color-scheme"]').content = LIGHT_THEMES.has(theme.theme)
      ? 'light'
      : 'dark';
    getTerminal()?.setTheme(theme.theme);
    const editorTheme = theme.editorTheme === 'prettier' ? `prettier-${theme.theme}` : theme.theme;
    getEditor()?.setTheme(editorTheme);
    sync();
    cancelAnimationFrame(themeSwitchFrame);
    themeSwitchFrame = requestAnimationFrame(() => {
      themeSwitchFrame = requestAnimationFrame(() =>
        document.body.classList.remove('theme-switching')
      );
    });
  }

  function applyEditorPrefs() {
    getEditor()?.setFontSize(editorPrefs.fontSize);
    getEditor()?.setWordWrap(editorPrefs.wordWrap);
  }

  function settingsSection(title, ...children) {
    const section = el('div', 'settings-section');
    const head = elSpan('settings-section-title', title);
    section.append(head, ...children);
    return section;
  }

  function settingsRow(label, control) {
    const row = el('div', 'settings-row');
    row.append(elSpan('settings-row-label', label), control);
    return row;
  }

  function fontSizeSeg() {
    const wrap = el('div', 'settings-seg');
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Editor font size');
    for (const size of FONT_SIZES) {
      const btn = el('button', `settings-seg-btn${editorPrefs.fontSize === size ? ' on' : ''}`, String(size));
      btn.type = 'button';
      btn.dataset.size = String(size);
      btn.setAttribute('aria-pressed', String(editorPrefs.fontSize === size));
      btn.addEventListener('click', () => {
        editorPrefs.fontSize = size;
        persist(KEYS.EDITOR, editorPrefs);
        getEditor()?.setFontSize(size);
        sync();
      });
      wrap.appendChild(btn);
    }
    return wrap;
  }

  function wordWrapSwitch() {
    const btn = el('button', `settings-switch${editorPrefs.wordWrap ? ' on' : ''}`);
    btn.type = 'button';
    btn.setAttribute('role', 'switch');
    btn.setAttribute('aria-checked', String(editorPrefs.wordWrap));
    btn.setAttribute('aria-label', 'Word wrap');
    const thumb = el('span', 'settings-switch-thumb');
    btn.appendChild(thumb);
    btn.addEventListener('click', () => {
      editorPrefs.wordWrap = !editorPrefs.wordWrap;
      persist(KEYS.EDITOR, editorPrefs);
      getEditor()?.setWordWrap(editorPrefs.wordWrap);
      sync();
    });
    return btn;
  }

  function editorThemeGrid() {
    const wrap = el('div', 'editor-themes');
    const shell = THEME_OPTIONS.find((opt) => opt.id === theme.theme) ?? THEME_OPTIONS[0];
    for (const opt of EDITOR_THEME_OPTIONS) {
      const colors =
        opt.id === 'prettier'
          ? PRETTIER_PREVIEW[LIGHT_THEMES.has(theme.theme) ? 'light' : 'dark']
          : AUTO_PREVIEW[theme.theme] ?? AUTO_PREVIEW.dark;
      const btn = el('button', `editor-theme-btn${theme.editorTheme === opt.id ? ' on' : ''}`);
      btn.type = 'button';
      btn.dataset.editorTheme = opt.id;
      btn.setAttribute('aria-pressed', theme.editorTheme === opt.id ? 'true' : 'false');

      const preview = el('span', 'editor-preview');
      preview.style.background = shell.island;
      const tok = (cls, text, color) => {
        const span = el('span', cls, text);
        span.style.color = color;
        return span;
      };
      preview.append(
        tok('tok-k', 'const', colors.k),
        tok('tok-f', 'x', colors.f),
        tok('tok-op', '=', colors.k),
        tok('tok-n', '42', colors.n),
        tok('tok-s', '"hi"', colors.s)
      );

      const text = el('span', 'editor-theme-text');
      const name = elSpan('editor-theme-name', opt.label);
      const note = elSpan(
        'editor-theme-note',
        opt.id === 'prettier' ? 'Brighter, high-contrast syntax' : `Follows ${shell.label}`
      );
      text.append(name, note);

      btn.append(preview, text);
      btn.addEventListener('click', () => {
        theme.editorTheme = opt.id;
        persist(KEYS.THEME, theme);
        applyTheme();
      });
      wrap.appendChild(btn);
    }
    return wrap;
  }

  function themeGrid() {
    const wrap = el('div', 'themes');
    for (const opt of THEME_OPTIONS) {
      const btn = el('button', `theme-btn${theme.theme === opt.id ? ' on' : ''}`);
      btn.type = 'button';
      btn.dataset.theme = opt.id;
      btn.setAttribute('aria-pressed', theme.theme === opt.id ? 'true' : 'false');
      const dot = el('span', 'theme-dot');
      dot.style.background = `linear-gradient(135deg, ${opt.frame} 0 50%, ${opt.island} 50% 100%)`;
      const label = el('span', 'theme-name', opt.label);
      btn.append(dot, label);
      btn.addEventListener('click', () => {
        // Each theme has a signature accent; follow it while the user has
        // not picked one of their own over the previous theme's default.
        const prev = THEME_OPTIONS.find((item) => item.id === theme.theme);
        const onSignature =
          !prev?.accent || String(theme.accent).toLowerCase() === prev.accent.toLowerCase();
        if (onSignature && opt.accent) theme.accent = opt.accent;
        theme.theme = opt.id;
        persist(KEYS.THEME, theme);
        applyTheme();
      });
      wrap.appendChild(btn);
    }
    return wrap;
  }

  function swatchRow() {
    const wrap = el('div', 'swatches');
    for (const accent of ACCENTS) {
      const on = theme.accent.toLowerCase() === accent.value.toLowerCase();
      const btn = el('button', `swatch${on ? ' on' : ''}`);
      btn.type = 'button';
      btn.dataset.accent = accent.value;
      btn.style.background = accent.value;
      btn.setAttribute('aria-label', `Accent ${accent.value}`);
      btn.addEventListener('click', () => {
        theme.accent = accent.value;
        persist(KEYS.THEME, theme);
        applyTheme();
      });
      wrap.appendChild(btn);
    }
    return wrap;
  }

  function sync() {
    if (pop.classList.contains('hidden')) return;
    const shell = THEME_OPTIONS.find((opt) => opt.id === theme.theme) ?? THEME_OPTIONS[0];
    for (const btn of pop.querySelectorAll('.theme-btn')) {
      const on = btn.dataset.theme === theme.theme;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    for (const btn of pop.querySelectorAll('.swatch')) {
      const on = btn.dataset.accent.toLowerCase() === theme.accent.toLowerCase();
      btn.classList.toggle('on', on);
    }
    for (const btn of pop.querySelectorAll('.editor-theme-btn')) {
      const opt = EDITOR_THEME_OPTIONS.find((item) => item.id === btn.dataset.editorTheme);
      if (!opt) continue;
      const on = theme.editorTheme === opt.id;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
      const colors =
        opt.id === 'prettier'
          ? PRETTIER_PREVIEW[LIGHT_THEMES.has(theme.theme) ? 'light' : 'dark']
          : AUTO_PREVIEW[theme.theme] ?? AUTO_PREVIEW.dark;
      btn.querySelector('.editor-preview').style.background = shell.island;
      btn.querySelector('.tok-k').style.color = colors.k;
      btn.querySelector('.tok-f').style.color = colors.f;
      btn.querySelector('.tok-op').style.color = colors.k;
      btn.querySelector('.tok-n').style.color = colors.n;
      btn.querySelector('.tok-s').style.color = colors.s;
      btn.querySelector('.editor-theme-note').textContent =
        opt.id === 'prettier' ? 'Brighter, high-contrast syntax' : `Follows ${shell.label}`;
    }
    for (const btn of pop.querySelectorAll('.settings-seg-btn')) {
      const on = Number(btn.dataset.size) === editorPrefs.fontSize;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    const wrapSwitch = pop.querySelector('.settings-switch');
    if (wrapSwitch) {
      wrapSwitch.classList.toggle('on', editorPrefs.wordWrap);
      wrapSwitch.setAttribute('aria-checked', String(editorPrefs.wordWrap));
    }
  }

  function iconSpan(className, html) {
    const span = el('span', className);
    span.innerHTML = html;
    return span;
  }

  function navRow({ icon, label, trail, active = false, onClick }) {
    const btn = el('button', `qs-item${active ? ' on' : ''}`);
    btn.type = 'button';
    if (active) btn.setAttribute('aria-current', 'true');
    btn.append(iconSpan('qs-icon', icon), el('span', 'qs-label', label));
    if (trail) btn.appendChild(iconSpan('qs-trail', trail));
    if (onClick) btn.addEventListener('click', onClick);
    return btn;
  }

  async function openRepo() {
    hide();
    try {
      await invoke('open_url', { url: REPO_URL });
    } catch {
      window.open(REPO_URL, '_blank', 'noopener');
    }
  }

  function go(next) {
    view = next;
    render();
    // Sub-views are taller or shorter than the list; re-anchor so the panel
    // never hangs off the bottom of the window.
    placeBeside(anchor.getBoundingClientRect(), pop);
  }

  function backRow() {
    const btn = el('button', 'qs-item qs-back');
    btn.type = 'button';
    btn.append(iconSpan('qs-icon', chevronLeftIcon), el('span', 'qs-label', 'Quick settings'));
    btn.addEventListener('click', () => go('menu'));
    return btn;
  }

  function render() {
    const head = el('div', 'settings-head');
    const titles = { menu: 'Quick settings', appearance: 'Appearance', settings: 'Settings' };
    const title = elSpan('settings-title', titles[view] ?? 'Quick settings');
    const close = el('button', 'settings-close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close quick settings');
    close.innerHTML = closeIcon;
    close.addEventListener('click', hide);
    head.append(title, close);

    const body = el('div', 'settings-body');
    const foot = el('div', 'settings-foot');

    if (view === 'appearance') {
      body.append(
        backRow(),
        settingsSection(
          'Appearance',
          elSpan('lbl', 'Theme'),
          themeGrid(),
          elSpan('lbl', 'Accent'),
          swatchRow(),
          elSpan('lbl', 'Editor theme'),
          editorThemeGrid()
        )
      );
    } else if (view === 'settings') {
      body.append(
        backRow(),
        settingsSection(
          'Editor',
          settingsRow('Font size', fontSizeSeg()),
          settingsRow('Word wrap', wordWrapSwitch())
        )
      );
    } else {
      body.classList.add('settings-body--menu');
      body.append(
        navRow({
          icon: paletteIcon,
          label: 'Appearance',
          trail: chevronRightIcon,
          onClick: () => go('appearance'),
        }),
        navRow({ icon: githubIcon, label: 'GitHub', trail: externalIcon, onClick: openRepo })
      );
      foot.append(
        navRow({ icon: settingsIcon, label: 'Settings', onClick: () => go('settings') })
      );
    }

    if (!foot.childElementCount) foot.classList.add('hidden');
    pop.replaceChildren(head, body, foot);
  }

  const popover = createPopover({
    element: pop,
    anchor,
    closeSiblings,
    render,
    place: placeBeside,
  });

  function hide() {
    popover.hide();
  }

  // Always open on the root list, never inside whichever view was last used.
  function openMenu() {
    view = 'menu';
    popover.show();
  }

  function toggleMenu() {
    if (popover.isOpen()) popover.hide();
    else openMenu();
  }

  return {
    load,
    applyTheme,
    applyEditorPrefs,
    sync,
    show: openMenu,
    hide,
    toggle: toggleMenu,
    isOpen: popover.isOpen,
    get theme() {
      return theme;
    },
    get editorPrefs() {
      return editorPrefs;
    },
  };
}
