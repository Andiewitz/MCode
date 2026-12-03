//! file-explorer — directory listing, text file IO, and text search
//! for MCode's explorer and search panels.
//!
//! Bare `std::fs` wrappers with the guards an IDE needs: sizes caps,
//! non-UTF-8 rejection, and directories-sorted-first listings. Used as
//! tauri commands by `src-tauri`.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// Upper bound for files the client is allowed to open (webview-friendly).
pub const MAX_TEXT_FILE_BYTES: u64 = 5 * 1024 * 1024;

/// One row in the explorer tree.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    /// Matched by the project's git ignore rules (`.gitignore`,
    /// `.git/info/exclude`, `core.excludesFile`). Always false outside a
    /// repository, where there are no rules to read.
    pub ignored: bool,
}

#[derive(Debug)]
pub enum FsError {
    Io(std::io::Error),
    NotUtf8(String),
    TooLarge { path: String, size: u64 },
}

impl fmt::Display for FsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(err) => write!(f, "filesystem error: {err}"),
            Self::NotUtf8(path) => write!(f, "not UTF-8 text: {path}"),
            Self::TooLarge { path, size } => write!(
                f,
                "file too large to open ({size} bytes > {MAX_TEXT_FILE_BYTES}): {path}"
            ),
        }
    }
}

impl std::error::Error for FsError {}

impl From<std::io::Error> for FsError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err)
    }
}

/// List the immediate children of `path`, directories first, then
/// case-insensitive by name. Unreadable child entries are skipped so one
/// broken symlink can't hide the rest of a directory.
pub fn list_dir(path: &str) -> Result<Vec<DirEntry>, FsError> {
    let mut entries = Vec::new();
    for item in fs::read_dir(path)? {
        let Ok(item) = item else {
            continue;
        };
        let Ok(meta) = item
            .metadata()
            .or_else(|_| fs::symlink_metadata(item.path()))
        else {
            continue;
        };
        entries.push(DirEntry {
            name: item.file_name().to_string_lossy().into_owned(),
            path: item.path().to_string_lossy().into_owned(),
            is_dir: meta.is_dir(),
            size: meta.len(),
            ignored: false,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    mark_ignored(path, &mut entries);
    Ok(entries)
}

/// Flag the entries git would ignore, in one git call per listing.
///
/// The ignore language is subtle (negations, nested files, tracked-file
/// exceptions); rather than reimplement it, hand the whole listing to
/// `git check-ignore` and take its answer. Failures leave everything
/// unignored, which is the safe direction: a file shows up rather than
/// silently disappearing from the explorer.
fn mark_ignored(dir: &str, entries: &mut [DirEntry]) {
    if entries.is_empty() {
        return;
    }
    let Some(root) = git_root(dir) else { return };
    let paths: Vec<&str> = entries.iter().map(|entry| entry.path.as_str()).collect();
    let Some(ignored) = check_ignore(&root, &paths) else {
        return;
    };
    let ignored: HashSet<String> = ignored.into_iter().collect();
    for entry in entries.iter_mut() {
        entry.ignored = ignored.contains(&entry.path);
    }
}

/// Repository root above `dir`, or None when `dir` is not inside a repo.
fn git_root(dir: &str) -> Option<String> {
    let output = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(["rev-parse", "--show-toplevel"])
        .stdin(Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let root = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if root.is_empty() {
        None
    } else {
        Some(root)
    }
}

/// Absolute paths among `paths` that `git check-ignore` reports as ignored.
fn check_ignore(root: &str, paths: &[&str]) -> Option<Vec<String>> {
    use std::io::Write as _;

    let mut child = Command::new("git")
        .arg("-C")
        .arg(root)
        .args(["check-ignore", "-z", "--stdin"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    {
        let stdin = child.stdin.as_mut()?;
        for path in paths {
            stdin.write_all(path.as_bytes()).ok()?;
            stdin.write_all(&[0]).ok()?;
        }
    }
    let output = child.wait_with_output().ok()?;
    // Exit code 1 means "nothing matched", which is a normal answer, not an
    // error — only stderr/failed spawn would be one.
    Some(
        output
            .stdout
            .split(|byte| *byte == 0)
            .filter(|raw| !raw.is_empty())
            .map(|raw| String::from_utf8_lossy(raw).into_owned())
            .collect(),
    )
}

/// Read a text file, rejecting non-UTF-8 and oversized content.
pub fn read_text_file(path: &str) -> Result<String, FsError> {
    let path = Path::new(path);
    let size = fs::metadata(path)?.len();
    if size > MAX_TEXT_FILE_BYTES {
        return Err(FsError::TooLarge {
            path: path.to_string_lossy().into_owned(),
            size,
        });
    }
    let bytes = fs::read(path)?;
    String::from_utf8(bytes).map_err(|_| FsError::NotUtf8(path.to_string_lossy().into_owned()))
}

/// Overwrite `path` with `contents` (existing file only — no mkdirs).
pub fn write_text_file(path: &str, contents: &str) -> Result<(), FsError> {
    fs::write(path, contents)?;
    Ok(())
}

/// One search match: absolute path, 1-based line/column, and the line text.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub path: String,
    pub line: u32,
    pub column: u32,
    pub text: String,
}

/// Upper bound per file searched (keeps the walk responsive).
pub const MAX_SEARCH_FILE_BYTES: u64 = 1024 * 1024;
/// Upper bound on files visited per search.
pub const MAX_SEARCH_FILES: usize = 20_000;
/// Directories that never contain source worth searching.
const SKIP_DIRS: &[&str] = &[
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    "target",
    "dist",
    "build",
    "out",
    "vendor",
    ".venv",
    "venv",
    "__pycache__",
    ".next",
    ".cache",
];
const MAX_LINE_CHARS: usize = 400;

/// Compile the query into a matcher honoring the search panel options.
/// Literal matching folds ASCII case (offsets stay stable); regex uses
/// the `regex` crate with the same flag, plus `whole_word` wrapping.
fn compile_matcher(
    query: &str,
    case_sensitive: bool,
    whole_word: bool,
    use_regex: bool,
) -> Result<Matcher, String> {
    if query.is_empty() {
        return Err("empty search query".to_string());
    }
    if use_regex {
        let pattern = if whole_word {
            format!(r"\b(?:{query})\b")
        } else {
            query.to_string()
        };
        let re = regex::RegexBuilder::new(&pattern)
            .case_insensitive(!case_sensitive)
            .size_limit(10 * (1 << 20))
            .build()
            .map_err(|err| format!("bad regex: {err}"))?;
        Ok(Matcher::Regex(re))
    } else if whole_word {
        let needle = if case_sensitive {
            query.to_string()
        } else {
            query.to_ascii_lowercase()
        };
        Ok(Matcher::LiteralWord {
            needle,
            case_sensitive,
        })
    } else {
        let needle = if case_sensitive {
            query.to_string()
        } else {
            query.to_ascii_lowercase()
        };
        Ok(Matcher::Literal {
            needle,
            case_sensitive,
        })
    }
}

enum Matcher {
    Literal {
        needle: String,
        case_sensitive: bool,
    },
    LiteralWord {
        needle: String,
        case_sensitive: bool,
    },
    Regex(regex::Regex),
}

fn is_word_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

impl Matcher {
    /// First match in `line`; returns the 1-based character column.
    fn find(&self, line: &str) -> Option<u32> {
        match self {
            Matcher::Literal {
                needle,
                case_sensitive,
            } => {
                let byte_index = if *case_sensitive {
                    line.find(needle)
                } else {
                    find_ascii_ci(line.as_bytes(), needle.as_bytes())
                }?;
                Some(char_column(line, byte_index))
            }
            Matcher::LiteralWord {
                needle,
                case_sensitive,
            } => {
                let bytes = line.as_bytes();
                let mut from = 0;
                while let Some(rel) = if *case_sensitive {
                    bytes[from..]
                        .windows(needle.len())
                        .position(|w| w == needle.as_bytes())
                } else {
                    find_ascii_ci(&bytes[from..], needle.as_bytes())
                } {
                    let start = from + rel;
                    let end = start + needle.len();
                    let before = start.checked_sub(1).map(|i| bytes[i]).unwrap_or(b' ');
                    let after = bytes.get(end).copied().unwrap_or(b' ');
                    if !is_word_byte(before) && !is_word_byte(after) {
                        return Some(char_column(line, start));
                    }
                    from = start + 1;
                    if from >= bytes.len() {
                        break;
                    }
                }
                None
            }
            Matcher::Regex(re) => {
                let m = re.find(line)?;
                Some(line[..m.start()].chars().count() as u32 + 1)
            }
        }
    }
}

/// ASCII-case-insensitive substring search that preserves byte offsets.
fn find_ascii_ci(hay: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > hay.len() {
        return None;
    }
    'outer: for start in 0..=(hay.len() - needle.len()) {
        for (i, expected) in needle.iter().enumerate() {
            if !hay[start + i].eq_ignore_ascii_case(expected) {
                continue 'outer;
            }
        }
        return Some(start);
    }
    None
}

/// 1-based column for a byte offset, counting chars (Monaco-style columns).
fn char_column(line: &str, byte_index: usize) -> u32 {
    line.get(..byte_index)
        .map(|s| s.chars().count() as u32)
        .unwrap_or(1)
        + 1
}

/// One file surfaced by `walk_files` (quick-open's flat index).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalkEntry {
    pub name: String,
    pub path: String,
}

/// Upper bound on files one walk returns (quick-open index size).
pub const MAX_WALK_FILES: usize = 6_000;

/// Every file under `root` the project's ignores allow, capped at `max`.
///
/// The project's own `.gitignore` decides what is generated output and what is
/// source, so ask git: its file list is tracked + untracked minus every ignore
/// rule (including `.git/info/exclude`). Outside a git repo there is no
/// ignore list to follow, so fall back to a walk that skips the well-known
/// build and dependency directories.
pub fn walk_files(root: &str, max: usize) -> Vec<PathBuf> {
    git_files(root, max).unwrap_or_else(|| fs_walk_files(root, max))
}

/// `git ls-files` view of `root`: None when `root` is not a usable repo.
fn git_files(root: &str, max: usize) -> Option<Vec<PathBuf>> {
    let output = Command::new("git")
        .arg("-C")
        .arg(root)
        .args([
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
        ])
        .stdin(Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }

    let base = PathBuf::from(root);
    let mut files = Vec::new();
    for raw in output.stdout.split(|byte| *byte == 0) {
        if raw.is_empty() {
            continue;
        }
        // `--cached` still lists paths deleted from the worktree; keep files.
        let path = base.join(String::from_utf8_lossy(raw).as_ref());
        if !path.is_file() {
            continue;
        }
        files.push(path);
        if files.len() >= max {
            break;
        }
    }
    Some(files)
}

fn is_skipped_dir(name: &str) -> bool {
    name.starts_with('.') || SKIP_DIRS.iter().any(|skip| name.eq_ignore_ascii_case(skip))
}

/// Depth-first walk with the build/cache skip-list, used without git.
fn fs_walk_files(root: &str, max: usize) -> Vec<PathBuf> {
    let mut files = Vec::new();
    let mut stack = vec![PathBuf::from(root)];
    while let Some(dir) = stack.pop() {
        let Ok(items) = fs::read_dir(&dir) else {
            continue;
        };
        for item in items.flatten() {
            let Ok(meta) = item.metadata() else { continue };
            if meta.is_dir() {
                let name = item.file_name();
                if is_skipped_dir(&name.to_string_lossy()) {
                    continue;
                }
                stack.push(item.path());
                continue;
            }
            if !meta.is_file() {
                continue;
            }
            files.push(item.path());
            if files.len() >= max {
                return files;
            }
        }
    }
    files
}

/// Search results plus whether the cap cut them short.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResults {
    pub hits: Vec<SearchHit>,
    /// True when more matches existed than the limit allowed: the panel says so
    /// instead of silently dropping them.
    pub truncated: bool,
}

/// Search files under `root` for `query`, respecting the panel options and
/// the project's ignores; one hit per matching line, up to `limit` hits total.
pub fn search_dir(
    root: &str,
    query: &str,
    case_sensitive: bool,
    whole_word: bool,
    use_regex: bool,
    limit: usize,
) -> Result<Vec<SearchHit>, String> {
    Ok(search_dir_capped(root, query, case_sensitive, whole_word, use_regex, limit)?.hits)
}

/// Same search, but reports whether the limit hid matches.
pub fn search_dir_capped(
    root: &str,
    query: &str,
    case_sensitive: bool,
    whole_word: bool,
    use_regex: bool,
    limit: usize,
) -> Result<SearchResults, String> {
    let matcher = compile_matcher(query, case_sensitive, whole_word, use_regex)?;
    let limit = limit.clamp(1, 500);
    let mut hits = Vec::new();

    for path in walk_files(root, MAX_SEARCH_FILES) {
        // Collect one past the cap: an extra hit is how we know it truncated.
        if hits.len() > limit {
            break;
        }
        match fs::metadata(&path) {
            Ok(meta) if meta.is_file() && meta.len() <= MAX_SEARCH_FILE_BYTES => {}
            _ => continue,
        }
        search_file(&path, &matcher, &mut hits, limit + 1);
    }

    let truncated = hits.len() > limit;
    hits.truncate(limit);
    Ok(SearchResults { hits, truncated })
}

fn search_file(path: &Path, matcher: &Matcher, hits: &mut Vec<SearchHit>, limit: usize) {
    let Ok(bytes) = fs::read(path) else { return };
    // Binary guard: NUL early in the file means "not ours".
    if bytes[..bytes.len().min(8192)].contains(&0) {
        return;
    }
    let Ok(text) = String::from_utf8(bytes) else {
        return;
    };
    let path_str = path.to_string_lossy().into_owned();
    for (index, line) in text.lines().enumerate() {
        if hits.len() >= limit {
            return;
        }
        let clean = line.strip_suffix('\r').unwrap_or(line);
        if let Some(column) = matcher.find(clean) {
            let truncated: String = if clean.chars().count() > MAX_LINE_CHARS {
                clean.chars().take(MAX_LINE_CHARS).collect()
            } else {
                clean.to_string()
            };
            hits.push(SearchHit {
                path: path_str.clone(),
                line: index as u32 + 1,
                column,
                text: truncated,
            });
        }
    }
}

/// Create an empty file at `path` (fails if it already exists).
pub fn create_file(path: &str) -> Result<(), FsError> {
    use std::fs::OpenOptions;
    OpenOptions::new().write(true).create_new(true).open(path)?;
    Ok(())
}

/// Create a directory at `path` (fails if it already exists).
pub fn create_dir(path: &str) -> Result<(), FsError> {
    fs::create_dir(path)?;
    Ok(())
}

/// Rename or move `from` to `to`.
pub fn rename_path(from: &str, to: &str) -> Result<(), FsError> {
    fs::rename(from, to)?;
    Ok(())
}

/// Move `path` to the system trash/recycling bin (not a permanent delete).
pub fn delete_to_trash(path: &str) -> Result<(), FsError> {
    trash::delete(path).map_err(|err| FsError::Io(std::io::Error::other(err.to_string())))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Temp dir that cleans itself up; unique per test name + pid.
    struct TempDir(std::path::PathBuf);

    impl TempDir {
        fn new(label: &str) -> Self {
            let dir = std::env::temp_dir().join(format!(
                "mcode-file-explorer-{}-{label}",
                std::process::id()
            ));
            fs::create_dir_all(&dir).expect("create temp dir");
            Self(dir)
        }

        fn path(&self) -> &str {
            self.0.to_str().expect("temp dir path is valid UTF-8")
        }

        fn join(&self, name: &str) -> String {
            self.0.join(name).to_str().unwrap().to_owned()
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn lists_directories_first_then_files_case_insensitive() {
        let dir = TempDir::new("order");
        fs::write(dir.join("beta.txt"), "b").unwrap();
        fs::create_dir(dir.0.join("first")).unwrap();
        fs::write(dir.join("Zeta.txt"), "z").unwrap();
        fs::create_dir(dir.0.join("Alpha")).unwrap();

        let listing = list_dir(dir.path()).unwrap();
        let names: Vec<&str> = listing.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(
            names,
            ["Alpha", "first", "beta.txt", "Zeta.txt"],
            "dirs first, then case-insensitive file sort"
        );
        assert!(listing[0].is_dir && listing[1].is_dir);
        assert!(!listing[2].is_dir);
    }

    #[test]
    fn roundtrips_written_text() {
        let dir = TempDir::new("roundtrip");
        let file = dir.join("note.txt");
        write_text_file(&file, "hello\nworld").unwrap();
        assert_eq!(read_text_file(&file).unwrap(), "hello\nworld");
    }

    #[test]
    fn rejects_non_utf8_files() {
        let dir = TempDir::new("nonutf8");
        let file = dir.join("blob.bin");
        fs::write(&file, [0x68, 0x69, 0xff, 0x6f]).unwrap();
        let err = read_text_file(&file).unwrap_err();
        assert!(matches!(err, FsError::NotUtf8(_)));
    }

    #[test]
    fn rejects_oversized_files() {
        let dir = TempDir::new("oversize");
        let file = dir.join("big.txt");
        fs::write(&file, vec![b'a'; (MAX_TEXT_FILE_BYTES + 1) as usize]).unwrap();
        let err = read_text_file(&file).unwrap_err();
        assert!(matches!(err, FsError::TooLarge { .. }));
    }

    #[test]
    fn errors_on_missing_paths() {
        let dir = TempDir::new("missing");
        assert!(read_text_file(&dir.join("nope.txt")).is_err());
        assert!(list_dir(&dir.join("nope-dir")).is_err());
    }

    fn hits(
        dir: &TempDir,
        query: &str,
        case_sensitive: bool,
        whole_word: bool,
        use_regex: bool,
    ) -> Vec<SearchHit> {
        search_dir(
            dir.path(),
            query,
            case_sensitive,
            whole_word,
            use_regex,
            100,
        )
        .unwrap()
    }

    #[test]
    fn finds_substring_with_columns() {
        let dir = TempDir::new("search");
        fs::write(dir.join("code.rs"), "fn main() {}\nlet alpha = 1;\n").unwrap();
        let found = hits(&dir, "alpha", false, false, false);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].line, 2);
        assert_eq!(found[0].column, 5); // 1-based char column of "alpha"
        assert!(found[0].path.ends_with("code.rs"));
    }

    #[test]
    fn case_option_changes_results() {
        let dir = TempDir::new("case");
        fs::write(dir.join("t.txt"), "Alpha\nalpha\n").unwrap();
        assert_eq!(hits(&dir, "alpha", true, false, false).len(), 1);
        assert_eq!(hits(&dir, "alpha", false, false, false).len(), 2);
    }

    #[test]
    fn whole_word_respects_boundaries() {
        let dir = TempDir::new("word");
        fs::write(dir.join("t.txt"), "main\nmainly\n_main\n").unwrap();
        let found = hits(&dir, "main", true, true, false);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].line, 1);
    }

    #[test]
    fn regex_mode_matches_patterns() {
        let dir = TempDir::new("regex");
        fs::write(dir.join("t.txt"), "foo123\nbar\n").unwrap();
        let found = hits(&dir, r"foo\d+", true, false, true);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].line, 1);
    }

    #[test]
    fn skips_ignored_and_hidden_dirs_and_binaries() {
        let dir = TempDir::new("skip");
        fs::create_dir_all(dir.0.join(".git")).unwrap();
        fs::create_dir_all(dir.0.join("target")).unwrap();
        fs::write(dir.0.join(".git").join("needle.txt"), "needle\n").unwrap();
        fs::write(dir.0.join("target").join("needle.txt"), "needle\n").unwrap();
        fs::write(dir.join("blob.bin"), [0x00, b'n', b'e']).unwrap();
        fs::write(dir.join("ok.txt"), "needle\n").unwrap();

        let found = hits(&dir, "needle", false, false, false);
        assert_eq!(found.len(), 1, "only ok.txt is searched");
        assert!(found[0].path.ends_with("ok.txt"));
    }

    fn git_available() -> bool {
        Command::new("git")
            .arg("--version")
            .output()
            .map(|out| out.status.success())
            .unwrap_or(false)
    }

    fn init_repo(dir: &TempDir) {
        Command::new("git")
            .arg("-C")
            .arg(dir.path())
            .args(["init", "-q"])
            .status()
            .expect("git init");
    }

    #[test]
    fn walk_skips_gitignored_output() {
        if !git_available() {
            return;
        }
        let dir = TempDir::new("walkignore");
        init_repo(&dir);
        fs::write(dir.join(".gitignore"), "generated/\n*.log\n").unwrap();
        fs::create_dir_all(dir.0.join("generated")).unwrap();
        fs::write(dir.0.join("generated").join("out.rs"), "x").unwrap();
        fs::create_dir_all(dir.0.join("src")).unwrap();
        fs::write(dir.0.join("src").join("main.rs"), "x").unwrap();
        fs::write(dir.join("debug.log"), "x").unwrap();

        let rel: Vec<String> = walk_files(dir.path(), 100)
            .iter()
            .map(|path| {
                path.strip_prefix(&dir.0)
                    .unwrap()
                    .to_string_lossy()
                    .into_owned()
            })
            .collect();
        assert!(rel.contains(&"src/main.rs".to_string()), "{rel:?}");
        assert!(
            !rel.iter().any(|path| path.starts_with("generated")),
            "{rel:?}"
        );
        assert!(!rel.iter().any(|path| path.ends_with(".log")), "{rel:?}");
    }

    #[test]
    fn search_skips_gitignored_files() {
        if !git_available() {
            return;
        }
        let dir = TempDir::new("searchignore");
        init_repo(&dir);
        fs::write(dir.join(".gitignore"), "generated/\n").unwrap();
        fs::create_dir_all(dir.0.join("generated")).unwrap();
        fs::write(dir.0.join("generated").join("copy.txt"), "needle\n").unwrap();
        fs::write(dir.join("real.txt"), "needle\n").unwrap();

        let found = hits(&dir, "needle", false, false, false);
        assert_eq!(found.len(), 1, "only the non-ignored file is searched");
        assert!(found[0].path.ends_with("real.txt"));
    }

    #[test]
    fn respects_limit() {
        let dir = TempDir::new("limit");
        fs::write(dir.join("t.txt"), "hit\nhit\nhit\n").unwrap();
        let found = search_dir(dir.path(), "hit", false, false, false, 2).unwrap();
        assert_eq!(found.len(), 2);
    }

    #[test]
    fn reports_when_the_limit_hid_matches() {
        let dir = TempDir::new("truncate");
        fs::write(dir.join("t.txt"), "hit\nhit\nhit\n").unwrap();

        let capped = search_dir_capped(dir.path(), "hit", false, false, false, 2).unwrap();
        assert_eq!(capped.hits.len(), 2);
        assert!(capped.truncated, "more matches existed than the limit");

        let whole = search_dir_capped(dir.path(), "hit", false, false, false, 3).unwrap();
        assert_eq!(whole.hits.len(), 3);
        assert!(!whole.truncated);
    }

    #[test]
    fn empty_query_and_bad_regex_error_out() {
        let dir = TempDir::new("badquery");
        assert!(search_dir(dir.path(), "", false, false, false, 10).is_err());
        assert!(search_dir(dir.path(), "([", false, false, true, 10).is_err());
    }

    #[test]
    fn list_dir_marks_gitignored_entries() {
        if !git_available() {
            return;
        }
        let dir = TempDir::new("listignore");
        init_repo(&dir);
        fs::write(dir.join(".gitignore"), "generated/\n*.log\n").unwrap();
        fs::create_dir_all(dir.0.join("generated")).unwrap();
        fs::write(dir.join("debug.log"), "x").unwrap();
        fs::write(dir.join("main.rs"), "x").unwrap();

        let listing = list_dir(dir.path()).unwrap();
        let ignored = |name: &str| {
            listing
                .iter()
                .find(|entry| entry.name == name)
                .map(|entry| entry.ignored)
        };
        assert_eq!(ignored("generated"), Some(true), "ignored directory");
        assert_eq!(ignored("debug.log"), Some(true), "ignored file pattern");
        assert_eq!(ignored("main.rs"), Some(false), "source file stays visible");
        assert_eq!(
            ignored(".gitignore"),
            Some(false),
            "the ignore file itself is not ignored"
        );
    }

    #[test]
    fn list_dir_outside_a_repo_ignores_nothing() {
        let dir = TempDir::new("noignore");
        // A temp dir inside a repository would inherit its rules and make the
        // assertion meaningless, so skip in that unusual setup.
        if git_root(dir.path()).is_some() {
            return;
        }
        fs::create_dir_all(dir.0.join("target")).unwrap();
        let listing = list_dir(dir.path()).unwrap();
        assert!(listing.iter().all(|entry| !entry.ignored));
    }
}
