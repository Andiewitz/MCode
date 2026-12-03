// Tabbed editor backed by Monaco: one model per tab, alive in memory.
// Persisting to disk happens through the save flow (Ctrl/Cmd-S).
// Island look: pill tabs with file-kind icons, gutter bars diffed
// against the last saved snapshot (green = added, blue = modified).
// well this is actully well written looks like someone's a big brain

import { invoke } from './ipc.js';
import { closeIcon, fileIcon } from './icons.js';

const EXT_LANG = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
  json: 'json', jsonc: 'json',
  html: 'html', htm: 'html', css: 'css', scss: 'scss', less: 'less',
  rs: 'rust', py: 'python', go: 'go', java: 'java', kt: 'kotlin', kts: 'kotlin',
  c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp',
  cs: 'csharp', rb: 'ruby', php: 'php', swift: 'swift',
  sh: 'shell', bash: 'shell', zsh: 'shell',
  yml: 'yaml', yaml: 'yaml', toml: 'ini', ini: 'ini',
  md: 'markdown', markdown: 'markdown', sql: 'sql', xml: 'xml', svg: 'xml',
  dockerfile: 'dockerfile', makefile: 'makefile',
};

const EXT_KIND = {
  ts: 'fi-blue', tsx: 'fi-blue', js: 'fi-blue', jsx: 'fi-blue',
  mjs: 'fi-blue', cjs: 'fi-blue', mts: 'fi-blue', cts: 'fi-blue',
  json: 'fi-amber', jsonc: 'fi-amber', toml: 'fi-amber', ini: 'fi-amber',
  rs: 'fi-amber', py: 'fi-green', rb: 'fi-red',
  html: 'fi-p', htm: 'fi-p', xml: 'fi-p', svg: 'fi-p', css: 'fi-p', scss: 'fi-p', less: 'fi-p',
  sh: 'fi-green', bash: 'fi-green', zsh: 'fi-green',
  yml: 'fi-blue', yaml: 'fi-blue', lock: 'fi-amber',
};

function languageForPath(path = '', name = '') {
  const base = (name || path.split(/[\\/]/).pop() || '').toLowerCase();
  if (base === 'dockerfile') return 'dockerfile';
  if (base === 'makefile') return 'makefile';
  const ext = base.includes('.') ? base.split('.').pop() : '';
  return EXT_LANG[ext] || 'plaintext';
}

function kindForPath(path = '', name = '') {
  const base = (name || path.split(/[\\/]/).pop() || '').toLowerCase();
  const ext = base.includes('.') ? base.split('.').pop() : '';
  return EXT_KIND[ext] || '';
}

function loadMonaco() {
  return new Promise((resolve, reject) => {
    if (window.monaco) return resolve(window.monaco);
    if (!window.require?.config || !window.require) {
      return reject(new Error('Monaco loader not available'));
    }
    window.require.config({ paths: { vs: './vendor/monaco/vs' } });
    window.require(['vs/editor/editor.main'], () => resolve(window.monaco), reject);
  });
}

/* Theme colors follow the design reference: the editor lives on an island. */
const THEMES = {
  dark: {
    base: 'vs-dark',
    colors: {
      'editor.background': '#131513',
      'editor.foreground': '#C9CEC8',
      'editorLineNumber.foreground': '#8B928A',
      'editorLineNumber.activeForeground': '#C9CEC8',
      'editor.lineHighlightBackground': '#ffffff0a',
      'editor.selectionBackground': '#2D3529',
      'editor.inactiveSelectionBackground': '#232A21',
      'editorCursor.foreground': '#B5CEA5',
      'editorIndentGuide.background1': '#ffffff0d',
      'editorBracketMatch.background': '#2D3529',
      'editorBracketMatch.border': '#B5CEA5',
      'editorWidget.background': '#252822',
      'editorWidget.border': '#ffffff14',
      'editorSuggestWidget.background': '#252822',
      'editorHoverWidget.background': '#252822',
      'input.background': '#252822',
      'scrollbarSlider.background': '#ffffff14',
      'scrollbarSlider.hoverBackground': '#ffffff1f',
      'scrollbarSlider.activeBackground': '#ffffff29',
      'editorOverviewRuler.border': '#00000000',
    },
    rules: [
      { token: '', foreground: 'C9CEC8' },
      { token: 'keyword', foreground: 'D3A08A' },
      { token: 'string', foreground: '9ACD8F' },
      { token: 'string.escape', foreground: '6FC2C8' },
      { token: 'number', foreground: '6FC2C8' },
      { token: 'comment', foreground: '7F867F', fontStyle: 'italic' },
      { token: 'type', foreground: '7FB6F0' },
      { token: 'type.identifier', foreground: '7FB6F0' },
      { token: 'function', foreground: '7FB6F0' },
      { token: 'identifier', foreground: 'C9CEC8' },
      { token: 'delimiter', foreground: 'C9CEC8' },
      { token: 'operator', foreground: 'C9CEC8' },
      { token: 'tag', foreground: '6FC2C8' },
      { token: 'attribute.name', foreground: 'CF9AD0' },
      { token: 'attribute.value', foreground: '9ACD8F' },
      { token: 'regexp', foreground: '6FC2C8' },
    ],
  },
};

THEMES.paper = {
  base: 'vs',
  colors: {
    'editor.background': '#FBFCF8',
    'editor.foreground': '#34382F',
    'editorLineNumber.foreground': '#6C7169',
    'editorLineNumber.activeForeground': '#34382F',
    'editor.lineHighlightBackground': '#1e2a1410',
    'editor.selectionBackground': '#CFE0C4',
    'editor.inactiveSelectionBackground': '#DDE7D4',
    'editorCursor.foreground': '#4E653F',
    'editorIndentGuide.background1': '#1e2a1412',
    'editorBracketMatch.background': '#DBE7D0',
    'editorBracketMatch.border': '#7F9A6F',
    'editorWidget.background': '#F2F4EC',
    'editorWidget.border': '#1e2a1417',
    'editorSuggestWidget.background': '#F2F4EC',
    'editorHoverWidget.background': '#F2F4EC',
    'input.background': '#F2F4EC',
    'scrollbarSlider.background': '#1e2a1414',
    'scrollbarSlider.hoverBackground': '#1e2a141f',
    'scrollbarSlider.activeBackground': '#1e2a1429',
    'editorOverviewRuler.border': '#00000000',
  },
  rules: [
    { token: '', foreground: '34382F' },
    { token: 'keyword', foreground: '8A4B00' },
    { token: 'string', foreground: '2C7A3F' },
    { token: 'string.escape', foreground: '226B72' },
    { token: 'number', foreground: '226B72' },
    { token: 'comment', foreground: '7B7265', fontStyle: 'italic' },
    { token: 'type', foreground: '2A5FB0' },
    { token: 'type.identifier', foreground: '2A5FB0' },
    { token: 'function', foreground: '2A5FB0' },
    { token: 'identifier', foreground: '34382F' },
    { token: 'delimiter', foreground: '34382F' },
    { token: 'operator', foreground: '34382F' },
    { token: 'tag', foreground: '226B72' },
    { token: 'attribute.name', foreground: '8A3F8F' },
    { token: 'attribute.value', foreground: '2C7A3F' },
    { token: 'regexp', foreground: '226B72' },
  ],
};

const PRETTIER_DARK_RULES = [
  { token: '', foreground: 'E6EDF3' },
  { token: 'keyword', foreground: 'FF7AB2' },
  { token: 'keyword.control', foreground: 'FF7AB2' },
  { token: 'string', foreground: '7EE787' },
  { token: 'string.escape', foreground: 'FFA657' },
  { token: 'number', foreground: 'FFA657' },
  { token: 'constant', foreground: 'FFA657' },
  { token: 'comment', foreground: '8B949E', fontStyle: 'italic' },
  { token: 'type', foreground: '56D4DD' },
  { token: 'type.identifier', foreground: '56D4DD' },
  { token: 'namespace', foreground: '56D4DD' },
  { token: 'function', foreground: '79C0FF' },
  { token: 'identifier', foreground: 'E6EDF3' },
  { token: 'variable', foreground: 'E6EDF3' },
  { token: 'delimiter', foreground: 'E6EDF3' },
  { token: 'operator', foreground: 'FF7AB2' },
  { token: 'tag', foreground: '7EE787' },
  { token: 'attribute.name', foreground: 'D2A8FF' },
  { token: 'attribute.value', foreground: '7EE787' },
  { token: 'regexp', foreground: 'FFA657' },
];

THEMES['prettier-dark'] = {
  base: 'vs-dark',
  colors: {
    ...THEMES.dark.colors,
    'editorBracketMatch.border': '#FF7AB2',
    'editorCursor.foreground': '#FF7AB2',
  },
  rules: PRETTIER_DARK_RULES,
};

const PRETTIER_LIGHT_RULES = [
  { token: '', foreground: '24292E' },
  { token: 'keyword', foreground: 'D73A49' },
  { token: 'keyword.control', foreground: 'D73A49' },
  { token: 'string', foreground: '22863A' },
  { token: 'string.escape', foreground: 'E36209' },
  { token: 'number', foreground: 'E36209' },
  { token: 'constant', foreground: 'E36209' },
  { token: 'comment', foreground: '6A737D', fontStyle: 'italic' },
  { token: 'type', foreground: '6F42C1' },
  { token: 'type.identifier', foreground: '6F42C1' },
  { token: 'namespace', foreground: '6F42C1' },
  { token: 'function', foreground: '005CC5' },
  { token: 'identifier', foreground: '24292E' },
  { token: 'variable', foreground: '24292E' },
  { token: 'delimiter', foreground: '24292E' },
  { token: 'operator', foreground: 'D73A49' },
  { token: 'tag', foreground: '22863A' },
  { token: 'attribute.name', foreground: '6F42C1' },
  { token: 'attribute.value', foreground: '22863A' },
  { token: 'regexp', foreground: 'E36209' },
];

THEMES['prettier-paper'] = {
  base: 'vs',
  colors: {
    ...THEMES.paper.colors,
    'editorBracketMatch.border': '#D73A49',
    'editorCursor.foreground': '#D73A49',
  },
  rules: PRETTIER_LIGHT_RULES,
};

THEMES.ember = {
  base: 'vs-dark',
  colors: {
    'editor.background': '#171210',
    'editor.foreground': '#D9CFC7',
    'editorLineNumber.foreground': '#9C8F85',
    'editorLineNumber.activeForeground': '#D9CFC7',
    'editor.lineHighlightBackground': '#ffffff0a',
    'editor.selectionBackground': '#3A2A22',
    'editor.inactiveSelectionBackground': '#2A201B',
    'editorCursor.foreground': '#E2A277',
    'editorIndentGuide.background1': '#ffffff0d',
    'editorBracketMatch.background': '#3A2A22',
    'editorBracketMatch.border': '#E2A277',
    'editorWidget.background': '#241B17',
    'editorWidget.border': '#ffffff14',
    'editorSuggestWidget.background': '#241B17',
    'editorHoverWidget.background': '#241B17',
    'input.background': '#241B17',
    'scrollbarSlider.background': '#ffffff14',
    'scrollbarSlider.hoverBackground': '#ffffff1f',
    'scrollbarSlider.activeBackground': '#ffffff29',
    'editorOverviewRuler.border': '#00000000',
  },
  rules: [
    { token: '', foreground: 'D9CFC7' },
    { token: 'keyword', foreground: 'E0A075' },
    { token: 'string', foreground: 'A9CF95' },
    { token: 'string.escape', foreground: 'E2B872' },
    { token: 'number', foreground: 'E2B872' },
    { token: 'comment', foreground: '8B8078', fontStyle: 'italic' },
    { token: 'type', foreground: '8FB8F0' },
    { token: 'type.identifier', foreground: '8FB8F0' },
    { token: 'function', foreground: '8FB8F0' },
    { token: 'identifier', foreground: 'D9CFC7' },
    { token: 'delimiter', foreground: 'D9CFC7' },
    { token: 'operator', foreground: 'D9CFC7' },
    { token: 'tag', foreground: 'E2B872' },
    { token: 'attribute.name', foreground: 'D29AD0' },
    { token: 'attribute.value', foreground: 'A9CF95' },
    { token: 'regexp', foreground: 'E2B872' },
  ],
};

THEMES['prettier-ember'] = {
  base: 'vs-dark',
  colors: {
    ...THEMES.ember.colors,
    'editorBracketMatch.border': '#FF7AB2',
    'editorCursor.foreground': '#FF7AB2',
  },
  rules: PRETTIER_DARK_RULES,
};

THEMES.graphite = {
  base: 'vs-dark',
  colors: {
    ...THEMES.dark.colors,
    'editor.background': '#0B0C0B',
    'editor.foreground': '#C6C8C4',
    'editorLineNumber.foreground': '#83867F',
    'editorLineNumber.activeForeground': '#C6C8C4',
    'editorWidget.background': '#141514',
    'editorSuggestWidget.background': '#141514',
    'editorHoverWidget.background': '#141514',
    'input.background': '#141514',
  },
  rules: THEMES.dark.rules,
};

THEMES['prettier-graphite'] = {
  base: 'vs-dark',
  colors: {
    ...THEMES.graphite.colors,
    'editorBracketMatch.border': '#FF7AB2',
    'editorCursor.foreground': '#FF7AB2',
  },
  rules: PRETTIER_DARK_RULES,
};

function defineMcodeTheme(monaco) {
  for (const [name, theme] of Object.entries(THEMES)) {
    monaco.editor.defineTheme(`mcode-${name}`, {
      base: theme.base,
      inherit: true,
      rules: theme.rules,
      colors: theme.colors,
    });
  }
}

/* Gutter diff marks against the last saved snapshot. */
const MARK_CAP = 8000; // skip huge files
const DIFF_CAP = 400; // exact LCS window per side

function computeLineMarks(oldLines, newLines) {
  const marks = [];
  let start = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (start < minLen && oldLines[start] === newLines[start]) start++;
  let endOld = oldLines.length;
  let endNew = newLines.length;
  while (endOld > start && endNew > start && oldLines[endOld - 1] === newLines[endNew - 1]) {
    endOld--;
    endNew--;
  }
  const o = oldLines.slice(start, endOld);
  const n = newLines.slice(start, endNew);
  if (o.length === 0) {
    for (let i = 0; i < n.length; i++) marks.push({ line: start + i + 1, type: 'add' });
    return marks;
  }
  if (n.length === 0) {
    if (start > 0) marks.push({ line: start, type: 'mod' });
    return marks;
  }
  if (o.length <= DIFF_CAP && n.length <= DIFF_CAP) {
    const m = o.length;
    const k = n.length;
    const dp = new Uint16Array((m + 1) * (k + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = k - 1; j >= 0; j--) {
        dp[i * (k + 1) + j] =
          o[i] === n[j]
            ? dp[(i + 1) * (k + 1) + (j + 1)] + 1
            : Math.max(dp[(i + 1) * (k + 1) + j], dp[i * (k + 1) + (j + 1)]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < k) {
      if (o[i] === n[j]) {
        i++;
        j++;
      } else if (dp[(i + 1) * (k + 1) + j] >= dp[i * (k + 1) + (j + 1)]) {
        marks.push({ line: start + j + 1, type: 'add' });
        j++;
      } else {
        marks.push({ line: start + j + 1, type: 'mod' });
        i++;
        j++;
      }
    }
    while (j < k) {
      marks.push({ line: start + j + 1, type: 'add' });
      j++;
    }
    return marks;
  }
  // region too large for an exact diff — coarse modified band
  for (let idx = 0; idx < n.length; idx++) marks.push({ line: start + idx + 1, type: 'mod' });
  return marks;
}

export async function createEditor({ container, tabsBar, onStateChange, readFile }) {
  const monaco = await loadMonaco();
  defineMcodeTheme(monaco);

  const editor = monaco.editor.create(container, {
    model: null,
    theme: 'mcode-dark',
    automaticLayout: true,
    minimap: { enabled: false },
    fontFamily: "'JetBrains Mono', 'Fira Code', ui-monospace, 'Cascadia Mono', monospace",
    fontSize: 13,
    lineHeight: 20,
    tabSize: 2,
    insertSpaces: true,
    scrollBeyondLastLine: false,
    renderWhitespace: 'selection',
    showFoldingControls: 'mouseover',
    smoothScrolling: true,
    padding: { top: 12, bottom: 12 },
    guides: { indentation: true },
  });

  let tabs = [];
  let activeIndex = -1;
  let cursorCb = null;
  let markersCb = null;
  // Which tabs were already on screen, so only a new one animates in.
  let shownTabs = new Set();
  let shownActive = null;

  function tabLabel(tab) {
    return tab.name || tab.path.split(/[\\/]/).pop() || 'untitled';
  }

  function renderTabs() {
    const seen = new Set();
    tabsBar.replaceChildren(
      ...tabs.map((tab, index) => {
        const node = document.createElement('div');
        const key = tab.path ?? tabLabel(tab);
        seen.add(key);
        const wasShown = shownTabs.has(key);
        const entered = !wasShown || (index === activeIndex && key !== shownActive);
        node.className = `tab${index === activeIndex ? ' active' : ''}${
          entered ? (wasShown ? ' tab-activate' : ' tab-new') : ''
        }`;
        node.title = tab.path || tabLabel(tab);
        node.tabIndex = 0;
        node.setAttribute('role', 'tab');
        node.setAttribute('aria-selected', index === activeIndex ? 'true' : 'false');
        node.setAttribute('aria-label', tabLabel(tab));

        const icon = document.createElement('span');
        icon.className = `icon ${kindForPath(tab.path, tabLabel(tab))}`.trim();
        icon.innerHTML = fileIcon;
        node.appendChild(icon);

        const label = document.createElement('span');
        label.className = 'label';
        label.textContent = tabLabel(tab);
        node.appendChild(label);

        if (tab.dirty) {
          const dot = document.createElement('span');
          dot.className = 'dot';
          dot.title = 'Unsaved changes';
          node.appendChild(dot);
        } else {
          const closeBtn = document.createElement('button');
          closeBtn.type = 'button';
          closeBtn.className = 'tab-close';
          closeBtn.title = `Close ${tabLabel(tab)}`;
          closeBtn.setAttribute('aria-label', `Close ${tabLabel(tab)}`);
          closeBtn.innerHTML = closeIcon;
          closeBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            closeTab(index);
          });
          node.appendChild(closeBtn);
        }

        node.addEventListener('click', () => activate(index));
        node.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            activate(index);
          }
        });
        return node;
      })
    );
    shownTabs = seen;
    shownActive = activeIndex >= 0 ? tabs[activeIndex].path ?? tabLabel(tabs[activeIndex]) : null;
  }

  function refreshMarks(tab) {
    if (!tab || !tab.model) return;
    const lines = tab.model.getValue().split('\n');
    if (lines.length > MARK_CAP || (tab.savedLines?.length ?? 0) > MARK_CAP) return;
    const marks = computeLineMarks(tab.savedLines ?? [], lines);
    const decorations = marks.map((mk) => ({
      range: new monaco.Range(mk.line, 1, mk.line, 1),
      options: {
        isWholeLine: true,
        linesDecorationsClassName: mk.type === 'add' ? 'gw gw-add' : 'gw gw-mod',
        stickiness: monaco.editor.TrackedRangeStickiness?.NeverGrowsWhenTypingAtEdges ?? 0,
      },
    }));
    tab.model.deltaDecorations(tab.markIds ?? [], decorations);
    tab.markIds = decorations.map((d) => d.id);
  }

  function activate(index) {
    activeIndex = index;
    const tab = tabs[index];
    if (tab) editor.setModel(tab.model);
    editor.updateOptions({ readOnly: Boolean(tab?.readOnly) });
    renderTabs();
    onStateChange();
  }

  function attachModel(model, { name, path, readOnly = false }) {
    const tab = {
      name,
      path,
      readOnly,
      dirty: false,
      savedVersionId: model.getAlternativeVersionId(),
      model,
    };
    tab.savedLines = model.getValue().split('\n');
    model.onDidChangeContent(() => {
      const nowDirty = model.getAlternativeVersionId() !== tab.savedVersionId;
      if (nowDirty !== tab.dirty) {
        tab.dirty = nowDirty;
        renderTabs();
      }
      onStateChange();
      clearTimeout(tab.markTimer);
      tab.markTimer = setTimeout(() => refreshMarks(tab), 300);
    });
    tabs.push(tab);
    activate(tabs.length - 1);
  }

  function openBuffer({ name, path, text, readOnly = false }) {
    const existing = tabs.findIndex((tab) => tab.path === path);
    if (existing !== -1) {
      activate(existing); // already open — keep its in-memory model
      return;
    }
    const uri = monaco.Uri.file(path || name);
    let model = monaco.editor.getModel(uri);
    const lang = languageForPath(path, name);
    if (model) {
      model.setValue(text);
      monaco.editor.setModelLanguage(model, lang);
    } else {
      model = monaco.editor.createModel(text, lang, uri);
    }
    attachModel(model, { name, path, readOnly });
  }

  // Reattach a model that was opened before (its buffer still in memory).
  function openModel(model, path) {
    const existing = tabs.findIndex((tab) => tab.model === model);
    if (existing !== -1) return activate(existing);
    attachModel(model, { name: path.split(/[\\/]/).pop(), path });
  }

  function closeTab(index) {
    const tab = tabs[index];
    if (!tab) return;
    if (tab.dirty && !window.confirm(`Close unsaved “${tabLabel(tab)}”?`)) {
      return;
    }
    tabs.splice(index, 1);
    if (tabs.length === 0) {
      activeIndex = -1;
      editor.setModel(null);
    } else {
      activeIndex = Math.min(index, tabs.length - 1);
      editor.setModel(tabs[activeIndex].model);
    }
    renderTabs();
    onStateChange();
  }

  async function save(report) {
    const tab = tabs[activeIndex];
    if (!tab) return;
    if (tab.readOnly) {
      report?.(`“${tabLabel(tab)}” is a read-only view`);
      return;
    }
    if (!tab.path) {
      report?.(`“${tabLabel(tab)}” has no backing file yet`);
      return;
    }
    if (!tab.dirty) {
      report?.(`${tabLabel(tab)} already saved`);
      return;
    }
    try {
      const contents = tab.model.getValue();
      await invoke('fs_write_text_file', { path: tab.path, contents });
      tab.savedVersionId = tab.model.getAlternativeVersionId();
      tab.dirty = false;
      tab.savedLines = contents.split('\n');
      refreshMarks(tab);
      renderTabs();
      onStateChange();
      report?.(`Saved ${tabLabel(tab)}`);
    } catch (err) {
      report?.(`Save failed: ${err}`);
    }
  }

  // Jump to a location, loading the file if no buffer exists for it.
  async function revealLocation({ path, line, column }) {
    let tab = tabs.find((t) => t.path === path);
    if (!tab) {
      const model = monaco.editor.getModel(monaco.Uri.file(path));
      if (model) {
        openModel(model, path);
      } else {
        if (!readFile) return;
        const text = await readFile(path);
        openBuffer({ name: path.split(/[\\/]/).pop(), path, text });
      }
      tab = tabs.find((t) => t.path === path);
    }
    if (!tab) return;
    editor.revealLineInCenter(line);
    editor.setPosition({ lineNumber: line, column: column ?? 1 });
    editor.focus();
  }

  /** Drop every buffer (project switch). Declining a dirty prompt aborts it. */
  function closeAll() {
    const dirty = tabs.filter((tab) => tab.dirty);
    if (
      dirty.length &&
      !window.confirm(
        `Close ${dirty.length} unsaved file${dirty.length === 1 ? '' : 's'}?`
      )
    ) {
      return false;
    }
    for (const tab of tabs) {
      try {
        tab.model?.dispose?.();
      } catch {
        // model already gone
      }
    }
    tabs = [];
    activeIndex = -1;
    editor.setModel(null);
    renderTabs();
    onStateChange();
    return true;
  }

  function collectMarkers() {
    const all = monaco.editor.getModelMarkers({});
    const seen = new Set();
    const out = [];
    for (const m of all) {
      if (m.severity < monaco.MarkerSeverity.Info) continue;
      const key = `${m.resource}|${m.startLineNumber}|${m.startColumn}|${m.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const model = monaco.editor.getModel(m.resource);
      const path = model ? model.uri.fsPath : m.resource.fsPath ?? '';
      out.push({
        path,
        name: path.split(/[\\/]/).pop() || path,
        line: m.startLineNumber,
        column: m.startColumn,
        severity: m.severity,
        message: m.message,
      });
    }
    out.sort((a, b) => b.severity - a.severity || a.path.localeCompare(b.path) || a.line - b.line);
    return out;
  }

  let markerTimer = null;
  monaco.editor.onDidChangeMarkers(() => {
    if (!markersCb) return;
    clearTimeout(markerTimer);
    markerTimer = setTimeout(() => markersCb(collectMarkers()), 200);
  });

  editor.onDidChangeCursorPosition((event) => {
    cursorCb?.({
      line: event.position.lineNumber,
      column: event.position.column,
    });
  });

  // Arrow keys walk the tab strip without reaching the page.
  tabsBar.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || activeIndex < 0 || tabs.length < 2) {
      return;
    }
    event.preventDefault();
    const next =
      event.key === 'ArrowLeft'
        ? Math.max(0, activeIndex - 1)
        : Math.min(tabs.length - 1, activeIndex + 1);
    if (next !== activeIndex) activate(next);
  });

  const langNames = {
    typescript: 'TypeScript',
    javascript: 'JavaScript',
    json: 'JSON',
    html: 'HTML',
    css: 'CSS',
    scss: 'SCSS',
    less: 'Less',
    rust: 'Rust',
    python: 'Python',
    go: 'Go',
    java: 'Java',
    kotlin: 'Kotlin',
    csharp: 'C#',
    ruby: 'Ruby',
    php: 'PHP',
    swift: 'Swift',
    shell: 'Shell',
    yaml: 'YAML',
    ini: 'INI',
    markdown: 'Markdown',
    sql: 'SQL',
    xml: 'XML',
    dockerfile: 'Dockerfile',
    makefile: 'Makefile',
    plaintext: 'Plain Text',
    c: 'C',
    cpp: 'C++',
  };

  return {
    open: openBuffer,
    save,
    close: closeTab,
    closeAll,
    revealLocation,
    /** What to persist so the workspace can be restored per project. */
    session() {
      return {
        paths: tabs.map((tab) => tab.path).filter(Boolean),
        active: tabs[activeIndex]?.path ?? null,
      };
    },
    hasDirty() {
      return tabs.some((tab) => tab.dirty);
    },
    setTheme(theme) {
      editor.updateOptions({ theme: THEMES[theme] ? `mcode-${theme}` : 'mcode-dark' });
    },
    setFontSize(size) {
      editor.updateOptions({ fontSize: size, lineHeight: Math.round(size * 1.55) });
    },
    setWordWrap(on) {
      editor.updateOptions({ wordWrap: on ? 'on' : 'off' });
    },
    onCursor(cb) {
      cursorCb = cb;
    },
    onMarkers(cb) {
      markersCb = cb;
    },
    activeInfo() {
      const tab = tabs[activeIndex];
      if (!tab || !tab.model) return null;
      const model = tab.model;
      return {
        path: tab.path,
        name: tabLabel(tab),
        dirty: tab.dirty,
        language: langNames[model.getLanguageId()] ?? model.getLanguageId(),
        eol: model.getEOL() === '\r\n' ? 'CRLF' : 'LF',
        spaces: model.getOptions().tabSize,
      };
    },
    get active() {
      return tabs[activeIndex] ?? null;
    },
  };
}
