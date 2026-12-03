# Roadmap

Ordered, intentionally small steps — the IDE earns each feature.

## 0.1 — scaffold (done)

- [x] Tauri v2 app shell, workspace layout, IPC sanity commands
- [x] Feature-crate pattern (`features/editor-core`)

## 0.2 — usable editor (done)

- [x] File explorer: lazy directory listing over IPC, dirs first, case-insensitive
- [x] Tabs: open/close/switch, in-memory buffers, dirty markers
- [x] Editing surface: Monaco (vendored, no build step)
- [x] Save / Ctrl-S over IPC, dirty-state indicator in tab + status bar
- [ ] Tab/session persistence between app restarts

## 0.3 — polish

- [x] Syntax highlighting (Monaco token rules + semantic TS/JSON workers)
- [x] Status bar: breadcrumbs, cursor pos, indent, EOL, language
- [x] "Islands" UI shell from the design reference (window header, left
      rail, floating side/editor/bottom islands, five themes (dark, light,
      charcoal, midnight, warm), accent picker, editor themes (Match shell,
      Prettier) — reference: `redesign-islands/Main.dc.html`
- [x] Grouped Settings popover (Themes / Editor) with editor font size and
      word wrap, persisted in `mcode.editor`
- [ ] Settings file, keybindings map
- [x] Window icons (`assets/icon.png` → `scripts/generate-icons.py`)
- [ ] `tauri build` bundling

Header wordmark pass across all four themes is documented in `docs/screenshots/`.

## 0.4 — power features

- [x] Terminal panel (dockable: bottom island or resizable right sidebar,
      sessions survive docking; PTY over IPC, run presets, multiple
      terminal instances with tabs, shells restart in the project root on
      project switch)
- [x] Search across files (`fs_search` IPC: substring / whole-word / regex)
- [x] Ignore-aware indexing: quick-open (`fs_walk`) and search (`fs_search`)
      share one walk that asks `git ls-files --cached --others
      --exclude-standard`, so `.gitignore` and `.git/info/exclude` decide what
      is indexed and generated output stops showing up; outside a git repo it
      falls back to a depth-first walk with a small build/dependency skip-list
- [ ] File tree follows the same ignore rules (dimmed ignored rows + toggle)
- [x] Git panel (`git-panel` crate: `git_status` / `git_commit` over the
      git CLI; branch chip, remote chip, change list with status colors,
      commit from the side panel)
- [x] Problems panel (Monaco markers, click to jump)
- [x] Command palette (`Ctrl+P` files, `Ctrl+Shift+P` commands)
- [x] Header search button opens the search panel and focuses the input
