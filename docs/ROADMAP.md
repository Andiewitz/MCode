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
- [x] Tab/session persistence between app restarts (per project — landed in 0.4)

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
- [x] `tauri build` bundling — the release workflow builds `.deb` and
      `.AppImage` on every `v*` tag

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
- [x] File tree follows the same ignore rules (dimmed ignored rows + toggle)
- [x] Explorer file operations: inline create/rename, delete to the OS trash,
      right-click menu (`fs_create_*`, `fs_rename`, `fs_delete`)
- [x] Per-project session restore: open tabs and the active file come back on
      launch and project switch; tabs no longer leak across projects
- [x] Git panel: stage/unstage per file, unified diff in a read-only tab, and a
      commit that uses the index instead of always staging everything
- [x] Search: reports when the result cap hid matches, and "Search in Folder"
      scopes a query to one directory from the explorer
- [x] Git panel (`git-panel` crate: `git_status` / `git_commit` over the
      git CLI; branch chip, remote chip, change list with status colors,
      commit from the side panel)
- [x] Problems panel (Monaco markers, click to jump)
- [x] Command palette (`Ctrl+P` files, `Ctrl+Shift+P` commands)
- [x] Header search button opens the search panel and focuses the input

## 0.5 — next

Not started. Ordered by how much each closes the gap to a real IDE.

Out of scope, not merely pending: macOS and Windows support. Moirai stays a
Linux `x86_64` application against WebKitGTK 4.1 — see the `Platform` section
of the README for the exact versions.

- [ ] LSP bridge (JSON-RPC over stdio): diagnostics, completion, hover,
      definition; start with TypeScript/JavaScript
- [ ] Filesystem watcher (`notify` + debounce) so the tree, index and git panel
      update without a focus change or the refresh button
- [ ] Streaming search with cancellation, then replace-in-files
- [ ] Strict CSP in `tauri.conf.json` (currently `null`) and path scoping for
      every `fs_*` command
- [ ] Cursor/scroll restoration on top of the tab session
- [ ] Move the PTY code out of `src-tauri` into `features/terminal`
