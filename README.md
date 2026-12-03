<div align="center">

# Moirai

**A small, fast IDE written in Rust.** One native process, a static webview, no
Electron, no Node runtime, no frontend build step.

[![CI](https://github.com/Andiewitz/MCode/actions/workflows/ci.yml/badge.svg)](https://github.com/Andiewitz/MCode/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Rust](https://img.shields.io/badge/rust-1.96%2B-orange.svg)

[Features](#features) · [How the index works](#how-the-index-works) · [Install](#install) · [Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) · [Changelog](CHANGELOG.md)

</div>

![Moirai with a project open in the dark theme](docs/screenshots/app-dark.png)

Moirai is a desktop IDE built on Tauri v2: an operating-system webview in front
of a single Rust process that owns the filesystem, git, and terminals. Monaco
and xterm.js are vendored, so it runs offline. The whole project model —
quick-open, search, and the explorer — is driven by one ignore-aware file walk
that asks git what belongs to the project, instead of guessing at directory
names.

It is an alpha (v0.2.0), Linux-first, and roughly 1,500 lines of Rust behind
5,000 lines of vanilla JavaScript. That smallness is the point: it is a place
to try IDE ideas without shipping a browser with them.

## Features

| | |
| --- | --- |
| **Editor** | Monaco with a per-file model, pill tabs, dirty markers, gutter marks against the last save, `Ctrl+S`, and jump-to-location from search or problems |
| **Project model** | Lazy file tree, plus a flat index shared by quick-open and search; gitignored entries are dimmed and can be hidden |
| **File operations** | Right-click menu: new file/folder, rename (`F2`), copy path, open in terminal, and delete to the OS trash |
| **Quick-open** | `Ctrl+P` over the git-backed index, fuzzy ranking that prefers basename hits and only matches path segments when the query contains `/` |
| **Search in files** | Substring, whole word, or regex; grouped per file, busiest first, with match highlighting, recent queries, folder scoping, and an explicit notice when the result cap hid matches |
| **Git** | Branch/remote chips, change list with per-file stage/unstage, unified diffs in read-only tabs, and commit — over the `git` CLI, no libgit2 |
| **Sessions** | Each project remembers its open tabs and active file; switching projects saves one workspace and restores the other |
| **Terminal** | Real PTYs via `portable-pty`, multiple sessions, dockable bottom or right; process-group cleanup so no orphan shells survive |
| **Problems** | Monaco markers aggregated, sorted by severity, click to jump |
| **Palette** | `Ctrl+Shift+P` runs the app's own commands |
| **Theming** | Four shell palettes and editor themes that either match the shell or follow Prettier's colours |

| Search | Git |
| --- | --- |
| ![Search results grouped per file](docs/screenshots/search.png) | ![Git panel with the change list](docs/screenshots/git.png) |

![Quick-open palette over the project index](docs/screenshots/palette.png)

![Four shell themes: dark, paper, ember, graphite](docs/screenshots/themes.png)

## How the index works

Quick-open and search need the same answer to a deceptively hard question:
*which files are this project?* Most small editors hardcode a skip list
(`node_modules`, `target`, `dist`, …) and get it wrong the moment a project
generates output somewhere else.

Moirai asks git instead:

```sh
git -C <root> ls-files -z --cached --others --exclude-standard
#   --cached            tracked files, kept even if a rule would ignore them
#   --others            untracked files that are not ignored
#   --exclude-standard  .gitignore + .git/info/exclude + core.excludesFile
```

That list is the project's own definition of source. Generated output, build
caches, vendored dependencies, and local `.env` files are excluded because the
project says so — and the same walk feeds both features, so "show me files" and
"search files" can never disagree.

The details that make it hold up:

- NUL-separated output, so filenames with newlines survive.
- `--cached` also lists paths deleted from the worktree; those are filtered
  with `is_file()`.
- Caps per caller: 6,000 files for the quick-open index, 20,000 per search.
- Search then applies its own guards: 1 MiB per file, binary detection (a NUL
  byte in the first 8 KiB), UTF-8 validation.
- No repository (or no `git` binary) falls back to a depth-first walk that skips
  hidden directories and a short build/dependency list, because without git
  there are no ignore rules to read.

The Rust side is a small crate with unit tests that `git init` a temporary
repository and assert that ignored files stay out of both the index and the
results.

## Install

Prebuilt Linux packages (`.deb`, `.AppImage`) are attached to each
[release](https://github.com/Andiewitz/MCode/releases). Expand **Assets** and
pick the one for your distribution.

From source:

```sh
# Debian/Ubuntu build dependencies
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libgtk-3-dev

cargo run -p mcode          # debug run, frontend embedded at compile time
```

The desktop launcher in this repo points at a local build, so after pulling
changes:

```sh
sh scripts/update-desktop-app.sh              # release build + launcher update
MCODE_PROFILE=debug sh scripts/update-desktop-app.sh   # faster, slower app
```

For installers and bundles locally, install the Tauri CLI once
(`cargo install tauri-cli --version "^2"`) and run `cargo tauri build`.

## Keyboard

| Keys | Action |
| --- | --- |
| `Ctrl+P` / `Ctrl+Shift+P` | Quick-open files / command palette |
| `Ctrl+Shift+F` | Search in files |
| `Ctrl+B` | Toggle the side panel |
| `` Ctrl+` `` | Toggle the terminal panel |
| `Ctrl+S` | Save the active buffer |
| `F2` (tree) | Rename the selected entry |
| Right-click (tree) | File operations and "Search in Folder" |
| Click a git change | Open its unified diff (double-click opens the file) |

## Project layout

| Path | What lives here |
| --- | --- |
| `client/` | Frontend UI served into the webview (vanilla JS/CSS, no bundler) |
| `features/` | IDE features as independent Rust crates: `editor-core`, `file-explorer`, `git-panel` |
| `src-tauri/` | App shell: window, IPC commands, terminal sessions |
| `dependencies/` | Why each dependency exists |
| `docs/` | [Architecture](docs/ARCHITECTURE.md), [roadmap](docs/ROADMAP.md), screenshots |
| `tests/` | Cross-cutting smoke harness |

The split that matters: `features/*` crates are pure domain logic with no Tauri
types. The Tauri commands in `src-tauri/src/lib.rs` are thin adapters over them,
and the webview only talks to those adapters.

## Tests

```sh
sh tests/run_smoke.sh      # cargo test --workspace + client unit tests + config sanity
node --test client/test/*.test.js
cargo test --workspace
```

[CI](.github/workflows/ci.yml) runs the same checks plus `cargo fmt --check`,
`cargo clippy -D warnings`, and a full app build (which also proves the embedded
frontend compiles in).

## Status and next steps

Shipped: editor, explorer, quick-open, search, git, terminal, problems, palette,
themes, the ignore-aware index, gitignored-aware tree with file operations,
per-project session restore, git stage/unstage with diffs, and scoped search.

Open, in rough order: a real LSP bridge (the difference between an editor and an
IDE), a filesystem watcher so panels update without a focus change, streaming
search with replace-in-files, a stricter CSP with path scoping, and restoring
cursor position on top of the tab session.

## License

[MIT](LICENSE) © 2026 Andiewitz
