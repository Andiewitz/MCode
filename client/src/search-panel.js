// Search panel: query input, option chips, recent queries, and grouped
// results. Searching is delegated to search.js; opening a hit is delegated to
// the composition root.

import { $, el, elSpan } from './dom.js';
import { searchFiles, highlight } from './search.js';
import { stagger } from './motion.js';
import { KEYS, persist } from './storage.js';
import { clockIcon, closeIcon } from './icons.js';

export function createSearchPanel({ isIpcAvailable, getRootPath, onReveal }) {
  const input = $('search-input');
  const results = $('search-results');
  const recentWrap = $('search-recent-wrap');
  const recentEl = $('search-recent');
  const chips = {
    case: $('search-case'),
    word: $('search-word'),
    regex: $('search-regex'),
  };
  const clearBtn = $('search-clear');

  let opts = { case: false, word: false, regex: false };
  let recent = [];
  let timer = null;
  // A folder picked from the explorer's menu narrows the search without
  // changing the open project.
  let scope = null;
  const scopeEl = $('search-scope');

  clearBtn.innerHTML = closeIcon;

  function load(saved = {}) {
    opts = {
      case: Boolean(saved.case),
      word: Boolean(saved.word),
      regex: Boolean(saved.regex),
    };
    recent = Array.isArray(saved.recent) ? saved.recent : [];
  }

  function renderChips() {
    for (const [key, chip] of Object.entries(chips)) {
      chip.classList.toggle('on', opts[key]);
      chip.setAttribute('aria-pressed', opts[key] ? 'true' : 'false');
    }
  }

  function renderScope() {
    if (!scopeEl) return;
    scopeEl.classList.toggle('hidden', !scope);
    if (!scope) return;
    const label = el('span', 'search-scope-scope mono', scope);
    label.title = scope;
    const clear = el('button', null, '×');
    clear.type = 'button';
    clear.title = 'Search the whole project again';
    clear.setAttribute('aria-label', 'Clear search scope');
    clear.addEventListener('click', () => {
      scope = null;
      renderScope();
      run();
    });
    scopeEl.replaceChildren(label, clear);
  }

  /** Restrict the next searches to `dir` (from "Search in Folder"). */
  function searchIn(dir) {
    scope = dir || null;
    renderScope();
    if (input.value.trim()) run();
    else input.focus();
  }

  function renderRecent({ animate = false } = {}) {
    if (!recent.length || input.value) {
      recentWrap.classList.add('hidden');
      return;
    }
    recentWrap.classList.remove('hidden');
    recentEl.replaceChildren(
      ...recent.map((query) => {
        const row = el('button', 'row');
        row.type = 'button';
        row.style.paddingLeft = '8px';
        const icon = el('span');
        icon.innerHTML = clockIcon;
        icon.style.color = 'var(--text-dim)';
        const text = el('span', 'mono', query);
        text.style.fontSize = '12px';
        row.append(icon, text);
        row.addEventListener('click', () => {
          input.value = query;
          run();
        });
        return row;
      })
    );
    // Rendered after every search, so only animate when the user just acted.
    if (animate) stagger(recentEl);
  }

  function remember(query) {
    recent = [query, ...recent.filter((q) => q !== query)].slice(0, 5);
    persist(KEYS.SEARCH, { recent });
  }

  async function run() {
    const query = input.value.trim();
    renderRecent();
    if (!query) {
      results.replaceChildren(elSpan('empty-note', 'Type to search across the project'));
      return;
    }
    if (!isIpcAvailable() || !getRootPath()) {
      results.replaceChildren(elSpan('empty-note', 'Search needs the Tauri desktop runtime'));
      return;
    }
    results.replaceChildren(elSpan('empty-note', 'Searching…'));
    let hits;
    let truncated = false;
    try {
      const found = await searchFiles(scope ?? getRootPath(), {
        query,
        caseSensitive: opts.case,
        wholeWord: opts.word,
        useRegex: opts.regex,
        limit: 200,
      });
      hits = found.hits;
      truncated = found.truncated;
    } catch (err) {
      results.replaceChildren(elSpan('empty-note', `Search failed: ${err}`));
      return;
    }
    remember(query);
    renderRecent();

    if (hits.length === 0) {
      results.replaceChildren(elSpan('empty-note', 'No results'));
      return;
    }

    // Group per file and show the busiest files first: a hit is only as useful
    // as the company it keeps, and walk order is filesystem-dependent.
    const byFile = new Map();
    for (const hit of hits) {
      if (!byFile.has(hit.path)) byFile.set(hit.path, []);
      byFile.get(hit.path).push(hit);
    }
    const grouped = Array.from(byFile.entries()).sort(
      (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])
    );
    const summary = elSpan(
      'lbl list-label',
      `${hits.length} match${hits.length === 1 ? '' : 'es'} in ${byFile.size} file${
        byFile.size === 1 ? '' : 's'
      }`
    );
    const truncNote = truncated
      ? elSpan(
          'lbl list-label trunc-note',
          `Showing the first ${hits.length} matches — narrow the query or the folder`
        )
      : null;
    results.replaceChildren(
      ...(truncNote ? [summary, truncNote] : [summary]),
      ...grouped.flatMap(([path, fileHits]) => {
        const parts = path.split(/[\\/]/);
        const fileRow = el('button', 'row');
        fileRow.type = 'button';
        fileRow.style.paddingLeft = '6px';
        const fileEl = el('span', 'result-file', parts.at(-1));
        const dirEl = el('span', 'result-dir', parts.slice(0, -1).join('/'));
        fileRow.append(fileEl, dirEl);
        fileRow.title = path;
        fileRow.addEventListener('click', () => {
          onReveal({ path, line: fileHits[0].line, column: fileHits[0].column });
        });

        const lineRows = fileHits.map((hit) => {
          const row = el('button', 'row');
          row.type = 'button';
          row.style.paddingLeft = '22px';
          row.style.height = '22px';
          const lineNo = el('span', 'lbl mono', String(hit.line));
          lineNo.style.fontSize = '11px';
          lineNo.style.minWidth = '28px';
          const text = el('span', 'result-line mono');
          text.innerHTML = highlight(hit.text, query, {
            caseSensitive: opts.case,
            wholeWord: opts.word,
            useRegex: opts.regex,
          });
          row.append(lineNo, text);
          row.addEventListener('click', () => {
            onReveal({ path, line: hit.line, column: hit.column });
          });
          return row;
        });
        return [fileRow, ...lineRows];
      })
    );
    stagger(results);
  }

  function resetResults() {
    results.replaceChildren();
  }

  /** Put the caret in the query box (the header search button lands here). */
  function focus() {
    input.focus();
    input.select();
  }

  function bind() {
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') run();
    });
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(run, 450);
    });
    for (const [key, chip] of Object.entries(chips)) {
      chip.addEventListener('click', () => {
        opts[key] = !opts[key];
        persist(KEYS.SEARCH, { ...opts, recent });
        renderChips();
        run();
      });
    }
    clearBtn.addEventListener('click', () => {
      input.value = '';
      scope = null;
      renderScope();
      results.replaceChildren();
      renderRecent({ animate: true });
      input.focus();
    });
  }

  return {
    load,
    bind,
    renderChips,
    renderRecent,
    renderScope,
    searchIn,
    run,
    resetResults,
    focus,
    get scope() {
      return scope;
    },
    get opts() {
      return opts;
    },
    get recent() {
      return recent;
    },
  };
}
