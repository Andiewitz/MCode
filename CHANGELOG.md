# Changelog

All notable changes to Moirai are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- The wordmark is white in every dark shell theme instead of following the
  accent; the daylight theme keeps a dark mark so it stays readable.
- Popovers, the command palette and the settings sheet paint a flat surface
  instead of layering a backdrop blur: they are already near-opaque, and the
  blur was what made opening a menu flash.

### Fixed

- The build watches `client/` now, so editing the frontend rebuilds the UI it
  embeds instead of leaving an old one inside an already-built binary.
- A popover reopened during its close is hidden before its rows are rebuilt,
  so no frame of the previous content is painted at the old place.

## [0.2.1] — 2026-12-05

Small release: the terminal stopped following the shell theme.

### Changed

- The terminal ignores the shell theme entirely: the island that holds it is
  one charcoal surface from header to screen, with pill tabs in the editor's
  style, so shell output and ANSI colours no longer shift between themes.
  The right-docked terminal gets the same surface.

## [0.2.0] — 2026-12-03

The release that made the project model trustworthy: one ignore-aware file
walk now feeds every listing feature, and the explorer caught up with it.

### Added

- **Quick-open** (`Ctrl+P`) over a flat project index, with fuzzy ranking that
  favours a basename match and only spends path segments when the query
  contains `/`.
- **Command palette** (`Ctrl+Shift+P`) over the app's own command list.
- **Git-backed project walk** (`fs_walk`): tracked plus untracked files minus
  every ignore rule, via `git ls-files --cached --others --exclude-standard`.
  Outside a repository it falls back to a depth-first walk with a small
  build/dependency skip-list.
- **`fs_walk` IPC command** and a shared `WalkEntry` type, so quick-open and
  search can never disagree about what a project contains.
- **File operations** over IPC: create file, create folder, rename, and delete
  to the OS trash.
- **Header search button** that opens the search panel and focuses its input.
- Five shell themes (dark, paper, ember, graphite, midnight), an accent picker,
  and the "Match shell" / "Prettier" editor theme families.
- Window-focus git refresh, so status catches up after work done elsewhere.

### Changed

- **Search-in-files** now walks the same git-backed file list instead of a
  hardcoded directory skip-list, so generated output and gitignored folders
  stop appearing in results.
- `client/src/file-index.js` became a thin wrapper over `fs_walk` with a
  five-second staleness window, replacing a ~100-line concurrent JS walker.
- Search results are ordered by git's file order; the panel still groups per
  file and sorts by busiest.

### Fixed

- Search returned matches from `target/`, `node_modules/` and other generated
  directories.
- The header search button was wired to a stale bundle and did not focus the
  query input.

## [0.1.0] — 2026-09-14

First working shell.

### Added

- Tauri v2 app with a single Rust process, no Node runtime and no bundler.
- Feature-crate layout: `editor-core`, `file-explorer`, `git-panel`.
- Lazy file tree over IPC (directories first, case-insensitive ordering).
- Monaco editor with tabs, dirty markers, save (`Ctrl+S`), and problems panel.
- Multi-instance terminal over real PTYs, with process-group cleanup.
- Search panel (substring / whole word / regex) and git panel
  (status, remote, commit).
- Island layout, resizable panels, and persisted theme/layout settings.

[0.2.1]: https://github.com/Andiewitz/MCode/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/Andiewitz/MCode/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Andiewitz/MCode/releases/tag/v0.1.0
