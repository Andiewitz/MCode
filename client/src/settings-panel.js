// Settings: the quick-settings popover (root menu) and the full settings sheet
// behind it. It owns the persisted theme/editor state and applies it to the
// body, the terminal, and the editor through getters supplied by the
// composition root.

import { $, el, elSpan } from './dom.js';
import { invoke } from './ipc.js';
import { KEYS, persist, readJson } from './storage.js';
import {
  closeIcon,
  settingsIcon,
  githubIcon,
  externalIcon,
  chevronRightIcon,
  paletteIcon,
  fileIcon,
  infoIcon,
  searchIcon,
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

// Preview colors are the only theme data the settings UI keeps of its own:
// the shell cannot report the palette of a theme it is not currently wearing.
const THEME_OPTIONS = [
  {
    id: 'dark',
    label: 'Default',
    frame: '#0a0b0a',
    island: 'rgba(24,26,23,0.8)',
    text: '#c9cec8',
    accent: '#B5CEA5',
  },
  {
    id: 'paper',
    label: 'Paper',
    frame: '#e2e5d9',
    island: '#fbfcf8',
    text: '#34382f',
    accent: '#B5CEA5',
    light: true,
  },
  {
    id: 'ember',
    label: 'Ember',
    frame: '#100e0c',
    island: 'rgba(36,28,24,0.8)',
    text: '#d9cfc7',
    accent: '#E2A277',
  },
  {
    id: 'graphite',
    label: 'Graphite',
    frame: '#000000',
    island: '#101110',
    text: '#c6c8c4',
    accent: '#B5CEA5',
  },
];
const EDITOR_THEME_OPTIONS = [
  { id: 'auto', label: 'Match shell' },
  { id: 'prettier', label: 'Prettier' },
];
const PAGES = [
  { id: 'appearance', label: 'Appearance', icon: paletteIcon },
  { id: 'editor', label: 'Editor', icon: fileIcon },
  { id: 'about', label: 'About', icon: infoIcon },
];
const PRESET_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
];

const PRETTIER_PREVIEW = {
  dark: { k: '#ff7ab2', s: '#7ee787', n: '#ffa657', f: '#79c0ff' },
  light: { k: '#d73a49', s: '#22863a', n: '#e36209', f: '#005cc5' },
};

export function createSettingsPanel({ getEditor, getTerminal, closeSiblings }) {
  const pop = $('settings-pop');
  const anchor = $('tool-settings');
  const sheet = $('settings-sheet');
  const nav = $('settings-nav');
  const pageEl = $('settings-page');
  const titleEl = $('settings-page-title');
  const search = $('settings-search');

  let theme = { theme: 'dark', accent: DEFAULT_ACCENT.value, editorTheme: 'auto' };
  let editorPrefs = { fontSize: 13, wordWrap: false };
  let themeSwitchFrame = 0;
  let themeSwitchTimer = 0;
  let page = 'appearance';
  let filter = 'all';
  let query = '';
  let sheetOpen = false;
  let sheetCloseTimer = 0;
  let presetGrid = null;
  // The page currently on screen, so only a deliberate switch animates.
  let shownPage = null;

  anchor.innerHTML = settingsIcon;
  $('settings-sheet-close').innerHTML = closeIcon;
  $('settings-search-icon').innerHTML = searchIcon;

  const shellOf = (id) => THEME_OPTIONS.find((opt) => opt.id === id) ?? THEME_OPTIONS[0];
  const isLight = () => Boolean(shellOf(theme.theme).light);

  // The shell previews its own syntax colors, so read them off the applied
  // theme instead of keeping a second copy of the values here.
  function shellSyntax() {
    const css = getComputedStyle(document.body);
    const read = (name) => css.getPropertyValue(name).trim();
    return { k: read('--k'), s: read('--s'), n: read('--n'), f: read('--f') };
  }

  const previewColors = (opt) =>
    opt.id === 'prettier' ? PRETTIER_PREVIEW[isLight() ? 'light' : 'dark'] : shellSyntax();

  /* --- state ------------------------------------------------------------- */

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
    document.querySelector('meta[name="color-scheme"]').content = isLight() ? 'light' : 'dark';
    getTerminal()?.setTheme(theme.theme);
    const editorTheme = theme.editorTheme === 'prettier' ? `prettier-${theme.theme}` : theme.theme;
    getEditor()?.setTheme(editorTheme);
    sync();
    const settle = () => document.body.classList.remove('theme-switching');
    cancelAnimationFrame(themeSwitchFrame);
    clearTimeout(themeSwitchTimer);
    themeSwitchFrame = requestAnimationFrame(() => {
      themeSwitchFrame = requestAnimationFrame(settle);
    });
    // Frames do not run while the window is hidden, and a stuck class would
    // leave every transition and animation in the shell disabled.
    themeSwitchTimer = setTimeout(settle, 250);
  }

  function applyEditorPrefs() {
    getEditor()?.setFontSize(editorPrefs.fontSize);
    getEditor()?.setWordWrap(editorPrefs.wordWrap);
  }

  function selectTheme(opt) {
    // Each theme has a signature accent; follow it while the user has not
    // picked one of their own over the previous theme's default.
    const prev = shellOf(theme.theme);
    const onSignature =
      !prev.accent || String(theme.accent).toLowerCase() === prev.accent.toLowerCase();
    if (onSignature && opt.accent) theme.accent = opt.accent;
    theme.theme = opt.id;
    persist(KEYS.THEME, theme);
    applyTheme();
  }

  /* --- building blocks --------------------------------------------------- */

  function iconSpan(className, html) {
    const span = el('span', className);
    span.innerHTML = html;
    return span;
  }

  // A miniature of the IDE: rail, editor lines and a bottom panel, so a preset
  // reads as this application rather than as a swatch.
  function themeMock(opt) {
    const mock = el('span', 'mock');
    mock.style.background = opt.frame;
    mock.style.color = opt.text;

    const rail = el('span', 'mock-rail');
    rail.style.background = opt.island;
    for (let i = 0; i < 3; i += 1) rail.appendChild(el('span', 'mock-dot'));

    const main = el('span', 'mock-main');
    main.appendChild(el('span', 'mock-bar mock-bar--wide'));
    const lines = el('span', 'mock-lines');
    for (const width of [78, 56, 88, 44]) {
      const line = el('span', 'mock-bar');
      line.style.width = `${width}%`;
      lines.appendChild(line);
    }
    const panel = el('span', 'mock-panel');
    panel.style.background = opt.island;
    const chip = el('span', 'mock-chip');
    chip.style.background = opt.accent;
    panel.appendChild(chip);
    main.append(lines, panel);

    mock.append(rail, main);
    return mock;
  }

  function card({ icon, title, aside } = {}, ...children) {
    const box = el('div', 'sheet-card');
    if (title) {
      const head = el('div', 'sheet-card-head');
      head.append(iconSpan('sheet-card-icon', icon ?? ''), elSpan('sheet-card-title', title));
      if (aside) head.appendChild(aside);
      box.appendChild(head);
    }
    box.append(...children);
    return box;
  }

  function row(label, control) {
    const line = el('div', 'sheet-row');
    line.append(elSpan('sheet-row-label', label), control);
    return line;
  }

  // Segmented controls share one highlight that slides between options. The
  // pill is placed in JS because the options are as wide as their labels.
  function segWrap(label, extraClass) {
    const wrap = el('div', `seg${extraClass ? ` ${extraClass}` : ''}`);
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', label);
    wrap.appendChild(el('span', 'seg-ind'));
    return wrap;
  }

  function placeSegs(animate) {
    for (const wrap of pageEl.querySelectorAll('.seg')) {
      const on = wrap.querySelector('.seg-btn.on');
      const ind = wrap.querySelector('.seg-ind');
      // Zero width means the sheet is still hidden and nothing has laid out.
      if (!on || !ind || !on.offsetWidth) continue;
      if (!animate || ind.dataset.placed !== '1') {
        // A freshly rendered control has no previous position to move from.
        ind.style.transition = 'none';
        ind.style.width = `${on.offsetWidth}px`;
        ind.style.transform = `translateX(${on.offsetLeft}px)`;
        ind.getBoundingClientRect();
        ind.style.transition = '';
        ind.dataset.placed = '1';
      } else {
        ind.style.width = `${on.offsetWidth}px`;
        ind.style.transform = `translateX(${on.offsetLeft}px)`;
      }
    }
  }

  function themeFeature() {
    const shell = shellOf(theme.theme);
    const box = el('div', 'theme-feature');
    const thumb = el('span', 'theme-feature-thumb');
    thumb.appendChild(themeMock(shell));

    const info = el('div', 'theme-feature-info');
    info.append(el('div', 'theme-feature-name', shell.label));
    const chips = el('div', 'theme-chips');
    for (const color of [shell.frame, shell.island, shell.accent]) {
      const chip = el('span', 'theme-chip');
      chip.style.background = color;
      chips.appendChild(chip);
    }
    info.append(chips, elSpan('theme-feature-note', shell.light ? 'Light shell' : 'Dark shell'));

    box.append(thumb, info);
    return box;
  }

  function filterTabs() {
    const wrap = segWrap('Filter presets', 'seg--tabs');
    for (const tab of PRESET_FILTERS) {
      const btn = el('button', `seg-btn${filter === tab.id ? ' on' : ''}`, tab.label);
      btn.type = 'button';
      btn.dataset.filter = tab.id;
      btn.setAttribute('aria-pressed', String(filter === tab.id));
      btn.addEventListener('click', () => {
        if (filter === tab.id) return;
        filter = tab.id;
        // Only the tiles change: keeping the section mounted lets the pill
        // slide to its new option instead of being rebuilt in place.
        renderPresets();
        sync();
      });
      wrap.appendChild(btn);
    }
    return wrap;
  }

  function presetTile(opt) {
    const on = theme.theme === opt.id;
    const btn = el('button', `preset${on ? ' on' : ''}`);
    btn.type = 'button';
    btn.dataset.theme = opt.id;
    btn.setAttribute('aria-pressed', String(on));
    const thumb = el('span', 'preset-thumb');
    thumb.appendChild(themeMock(opt));
    btn.append(thumb, elSpan('preset-name', opt.label));
    btn.addEventListener('click', () => {
      selectTheme(opt);
      sync();
    });
    return btn;
  }

  function fillPresets(grid) {
    for (const opt of THEME_OPTIONS) {
      if (filter === 'dark' && opt.light) continue;
      if (filter === 'light' && !opt.light) continue;
      grid.appendChild(presetTile(opt));
    }
  }

  function renderPresets() {
    if (!presetGrid?.isConnected) return;
    presetGrid.replaceChildren();
    fillPresets(presetGrid);
  }

  function presetSection() {
    const section = el('section', 'sheet-section');
    const head = el('div', 'sheet-section-head');
    head.append(iconSpan('sheet-card-icon', paletteIcon), elSpan('sheet-section-title', 'Select a preset'));
    head.appendChild(filterTabs());
    presetGrid = el('div', 'preset-grid');
    fillPresets(presetGrid);
    section.append(head, presetGrid);
    return section;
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

  function syntaxPreview(colors) {
    const preview = el('span', 'editor-preview');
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
    return preview;
  }

  function syntaxGrid() {
    const wrap = el('div', 'syntax-grid');
    const shell = shellOf(theme.theme);
    for (const opt of EDITOR_THEME_OPTIONS) {
      const on = theme.editorTheme === opt.id;
      const btn = el('button', `syntax-option${on ? ' on' : ''}`);
      btn.type = 'button';
      btn.dataset.editorTheme = opt.id;
      btn.setAttribute('aria-pressed', String(on));

      const preview = syntaxPreview(previewColors(opt));
      preview.style.background = shell.island;
      const text = el('span', 'syntax-text');
      text.append(
        elSpan('syntax-name', opt.label),
        elSpan(
          'syntax-note',
          opt.id === 'prettier' ? 'Brighter, high-contrast syntax' : `Follows ${shell.label}`
        )
      );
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

  function fontSizeSeg() {
    const wrap = segWrap('Editor font size');
    for (const size of FONT_SIZES) {
      const on = editorPrefs.fontSize === size;
      const btn = el('button', `seg-btn${on ? ' on' : ''}`, String(size));
      btn.type = 'button';
      btn.dataset.size = String(size);
      btn.setAttribute('aria-pressed', String(on));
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
    const btn = el('button', `sheet-switch${editorPrefs.wordWrap ? ' on' : ''}`);
    btn.type = 'button';
    btn.setAttribute('role', 'switch');
    btn.setAttribute('aria-checked', String(editorPrefs.wordWrap));
    btn.setAttribute('aria-label', 'Word wrap');
    btn.appendChild(el('span', 'sheet-switch-thumb'));
    btn.addEventListener('click', () => {
      editorPrefs.wordWrap = !editorPrefs.wordWrap;
      persist(KEYS.EDITOR, editorPrefs);
      getEditor()?.setWordWrap(editorPrefs.wordWrap);
      sync();
    });
    return btn;
  }

  function repoButton() {
    const btn = el('button', 'sheet-btn');
    btn.type = 'button';
    btn.append(elSpan('sheet-btn-label', 'Open repository'), iconSpan('sheet-btn-icon', externalIcon));
    btn.addEventListener('click', openRepo);
    return btn;
  }

  /* --- pages ------------------------------------------------------------- */

  function pageCards(id) {
    const cards = [];
    if (id === 'appearance') {
      cards.push(card({}, themeFeature()));
      cards.push(presetSection());
      cards.push(card({ icon: paletteIcon, title: 'Accent' }, swatchRow()));
      cards.push(card({ icon: fileIcon, title: 'Syntax theme' }, syntaxGrid()));
    } else if (id === 'editor') {
      cards.push(
        card(
          { icon: fileIcon, title: 'Editor' },
          row('Font size', fontSizeSeg()),
          row('Word wrap', wordWrapSwitch())
        )
      );
    } else {
      cards.push(
        card(
          { icon: infoIcon, title: 'About' },
          elSpan(
            'sheet-note',
            'Moirai is a desktop IDE built on Tauri, with Monaco for editing and xterm for the terminal.'
          ),
          row('Source', repoButton())
        )
      );
    }
    return cards;
  }

  // Search checks every page on every keystroke, and building a page's controls
  // just to read their text is the expensive part of that. Cache the text per
  // page/filter/theme — the three things that change the words on screen — so a
  // keystroke only compares strings.
  const pageTexts = new Map();

  function pageText(id) {
    const key = `${id}|${filter}|${theme.theme}`;
    let blocks = pageTexts.get(key);
    if (!blocks) {
      blocks = pageCards(id).map((node) => node.textContent.toLowerCase());
      pageTexts.set(key, blocks);
    }
    return blocks;
  }

  // A page counts as a hit when its name or any of its settings matches.
  function pageMatches(id) {
    if (!query) return true;
    const entry = PAGES.find((item) => item.id === id);
    if (entry.label.toLowerCase().includes(query)) return true;
    return pageText(id).some((text) => text.includes(query));
  }

  function renderPage() {
    const current = PAGES.find((entry) => entry.id === page) ?? PAGES[0];
    titleEl.textContent = current.label;
    presetGrid = null;
    let content = pageCards(page);
    if (query && !current.label.toLowerCase().includes(query)) {
      content = content.filter((node) => node.textContent.toLowerCase().includes(query));
    }
    pageEl.classList.remove('page-in');
    if (!content.length) {
      const empty = el('div', 'sheet-empty', 'No settings match that search.');
      pageEl.replaceChildren(empty);
      return;
    }
    content.forEach((node, index) => node.style.setProperty('--i', String(index)));
    pageEl.replaceChildren(...content);
    // Typing rebuilds the page on every keystroke, so only a page switch gets
    // the entrance; search results stay still.
    if (shownPage !== page) {
      pageEl.getBoundingClientRect();
      pageEl.classList.add('page-in');
    }
    shownPage = page;
  }

  function renderNav() {
    const items = PAGES.filter((entry) => pageMatches(entry.id));
    const rows = items.map((entry) => {
      const on = entry.id === page;
      const btn = el('button', `sheet-nav-item${on ? ' on' : ''}`);
      btn.type = 'button';
      btn.dataset.page = entry.id;
      btn.setAttribute('aria-current', on ? 'page' : 'false');
      btn.append(iconSpan('sheet-nav-icon', entry.icon), elSpan('sheet-nav-label', entry.label));
      btn.addEventListener('click', () => {
        page = entry.id;
        renderNav();
        renderPage();
        sync();
        // Re-rendering replaces the row that was clicked; keep focus in the
        // sheet on the row that now represents it.
        nav.querySelector('.sheet-nav-item.on')?.focus({ preventScroll: true });
      });
      return btn;
    });
    nav.replaceChildren(...rows);
  }

  /* --- sync -------------------------------------------------------------- */

  function sync() {
    if (!sheetOpen) return;
    for (const btn of nav.querySelectorAll('.sheet-nav-item')) {
      const on = btn.dataset.page === page;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-current', on ? 'page' : 'false');
    }
    for (const btn of pageEl.querySelectorAll('.preset')) {
      const on = btn.dataset.theme === theme.theme;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    for (const btn of pageEl.querySelectorAll('.swatch')) {
      btn.classList.toggle('on', btn.dataset.accent.toLowerCase() === theme.accent.toLowerCase());
    }
    for (const btn of pageEl.querySelectorAll('.syntax-option')) {
      const opt = EDITOR_THEME_OPTIONS.find((item) => item.id === btn.dataset.editorTheme);
      if (!opt) continue;
      const on = theme.editorTheme === opt.id;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
      const colors = previewColors(opt);
      const shell = shellOf(theme.theme);
      btn.querySelector('.editor-preview').style.background = shell.island;
      btn.querySelector('.tok-k').style.color = colors.k;
      btn.querySelector('.tok-f').style.color = colors.f;
      btn.querySelector('.tok-op').style.color = colors.k;
      btn.querySelector('.tok-n').style.color = colors.n;
      btn.querySelector('.tok-s').style.color = colors.s;
      btn.querySelector('.syntax-note').textContent =
        opt.id === 'prettier' ? 'Brighter, high-contrast syntax' : `Follows ${shell.label}`;
    }
    for (const btn of pageEl.querySelectorAll('.seg-btn[data-size]')) {
      const on = Number(btn.dataset.size) === editorPrefs.fontSize;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    for (const btn of pageEl.querySelectorAll('.seg-btn[data-filter]')) {
      const on = btn.dataset.filter === filter;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    const wrapSwitch = pageEl.querySelector('.sheet-switch');
    if (wrapSwitch) {
      wrapSwitch.classList.toggle('on', editorPrefs.wordWrap);
      wrapSwitch.setAttribute('aria-checked', String(editorPrefs.wordWrap));
    }
    // The theme card wears the live shell colors, so rebuild it on a switch.
    const feature = pageEl.querySelector('.theme-feature');
    if (feature) feature.replaceWith(themeFeature());
    placeSegs(true);
  }

  /* --- sheet ------------------------------------------------------------- */

  function onSheetKey(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSheet();
      return;
    }
    if (event.key !== 'Tab') return;
    // Focus stays inside the dialog: Tab wraps around the visible controls and
    // never reaches the editor behind the sheet.
    const focusable = [
      ...sheet.querySelectorAll('button, input, [href], [tabindex]:not([tabindex="-1"])'),
    ].filter((node) => !node.disabled && node.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!sheet.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function openSheet(next) {
    hide();
    if (next) page = next;
    query = '';
    search.value = '';
    sheetOpen = true;
    renderNav();
    // Opening animates the sheet itself, so the first page arrives with it.
    shownPage = page;
    renderPage();
    sync();
    clearTimeout(sheetCloseTimer);
    sheet.classList.remove('sheet-closing');
    sheet.classList.remove('hidden');
    placeSegs(false);
    document.body.classList.add('sheet-open');
    anchor.setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', onSheetKey);
    search.focus({ preventScroll: true });
  }

  function closeSheet() {
    if (!sheetOpen) return;
    sheetOpen = false;
    document.body.classList.remove('sheet-open');
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', onSheetKey);
    anchor.focus({ preventScroll: true });
    // Animate out first; the sheet leaves the layout after it has shrunk away.
    sheet.classList.add('sheet-closing');
    clearTimeout(sheetCloseTimer);
    sheetCloseTimer = setTimeout(() => {
      if (sheetOpen) return;
      sheet.classList.remove('sheet-closing');
      sheet.classList.add('hidden');
    }, 150);
  }

  search.addEventListener('input', () => {
    query = search.value.trim().toLowerCase();
    // Land on a page that has the hit instead of leaving the previous one on
    // screen with the results hidden behind it.
    if (query && !pageMatches(page)) {
      const hit = PAGES.find((entry) => pageMatches(entry.id));
      if (hit) page = hit.id;
    }
    renderNav();
    renderPage();
    sync();
  });

  sheet.addEventListener('pointerdown', (event) => {
    if (event.target.closest('[data-sheet-close]')) closeSheet();
  });
  $('settings-sheet-close').addEventListener('click', closeSheet);

  /* --- quick settings popover -------------------------------------------- */

  async function openRepo() {
    hide();
    try {
      await invoke('open_url', { url: REPO_URL });
    } catch {
      window.open(REPO_URL, '_blank', 'noopener');
    }
  }

  function navRow({ icon, label, trail, onClick }) {
    const btn = el('button', 'qs-item');
    btn.type = 'button';
    btn.append(iconSpan('qs-icon', icon), el('span', 'qs-label', label));
    if (trail) btn.appendChild(iconSpan('qs-trail', trail));
    if (onClick) btn.addEventListener('click', onClick);
    return btn;
  }

  function render() {
    const head = el('div', 'settings-head');
    const close = el('button', 'settings-close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close quick settings');
    close.innerHTML = closeIcon;
    close.addEventListener('click', hide);
    head.append(elSpan('settings-title', 'Quick settings'), close);

    const body = el('div', 'settings-body settings-body--menu');
    body.append(
      navRow({
        icon: paletteIcon,
        label: 'Appearance',
        trail: chevronRightIcon,
        onClick: () => openSheet('appearance'),
      }),
      navRow({ icon: githubIcon, label: 'GitHub', trail: externalIcon, onClick: openRepo })
    );

    const foot = el('div', 'settings-foot');
    foot.append(navRow({ icon: settingsIcon, label: 'Settings', onClick: () => openSheet(page) }));

    pop.replaceChildren(head, body, foot);
  }

  function show() {
    if (sheetOpen) return;
    popover.show();
  }

  function hide() {
    popover.hide();
    closeSheet();
  }

  function toggle() {
    if (sheetOpen) closeSheet();
    else if (popover.isOpen()) popover.hide();
    else popover.show();
  }

  const popover = createPopover({
    element: pop,
    anchor,
    closeSiblings,
    render,
    place: placeBeside,
  });

  return {
    load,
    applyTheme,
    applyEditorPrefs,
    sync,
    show,
    hide,
    toggle,
    isOpen: () => sheetOpen || popover.isOpen(),
    get theme() {
      return theme;
    },
    get editorPrefs() {
      return editorPrefs;
    },
  };
}
