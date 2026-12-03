//! git-panel — git status, remote lookup, and commit for MCode's Git panel.
//!
//! Wraps the `git` CLI instead of linking libgit2: branch, origin URL,
//! porcelain change list, and stage-all + commit. Used as Tauri commands
//! by `src-tauri`.

use serde::{Deserialize, Serialize};
use std::fmt;
use std::process::Command;

/// One row in the Git panel's change list.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitChange {
    /// Single-letter porcelain code (`?`, `M`, `A`, `D`, …). Renames and
    /// copies are folded into `M`.
    pub code: String,
    /// Path relative to the repository root.
    pub path: String,
    /// True when the change is already in the index (staged), so the panel can
    /// show it as checked and offer "unstage" instead of "stage".
    pub staged: bool,
}

/// Branch, remote, and working-tree changes for a repository.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitStatus {
    pub branch: String,
    /// URL of `origin`, or of the first configured remote.
    pub remote: Option<String>,
    pub changes: Vec<GitChange>,
}

#[derive(Debug)]
pub enum GitError {
    Io(std::io::Error),
    Command { args: String, stderr: String },
    EmptyMessage,
}

impl fmt::Display for GitError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(err) => write!(f, "git unavailable: {err}"),
            Self::Command { args, stderr } => {
                if stderr.is_empty() {
                    write!(f, "git {args} failed")
                } else {
                    write!(f, "{stderr}")
                }
            }
            Self::EmptyMessage => write!(f, "commit message is empty"),
        }
    }
}

impl std::error::Error for GitError {}

impl From<std::io::Error> for GitError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err)
    }
}

/// Use `root` when provided, else the process working directory.
pub fn resolve_root(root: Option<&str>) -> Result<String, GitError> {
    if let Some(root) = root.map(str::trim).filter(|root| !root.is_empty()) {
        return Ok(root.to_string());
    }
    std::env::current_dir()
        .map(|path| path.to_string_lossy().into_owned())
        .map_err(GitError::Io)
}

fn run_git(root: &str, args: &[&str]) -> Result<String, GitError> {
    let mut cmd = Command::new("git");
    cmd.args(args).current_dir(root);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output()?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(GitError::Command {
            args: args.join(" "),
            stderr,
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

/// URL of `origin`, or of the first configured remote when origin is absent.
pub fn remote(root: &str) -> Option<String> {
    let out = run_git(root, &["remote", "-v"]).ok()?;
    let mut fallback = None;
    for line in out.lines() {
        let mut parts = line.split_whitespace();
        let (Some(name), Some(url)) = (parts.next(), parts.next()) else {
            continue;
        };
        if name == "origin" {
            return Some(url.to_string());
        }
        fallback.get_or_insert_with(|| url.to_string());
    }
    fallback
}

/// `git status --porcelain=v1 -b`, parsed into branch + change rows.
pub fn status(root: Option<&str>) -> Result<GitStatus, GitError> {
    let root = resolve_root(root)?;
    let out = run_git(&root, &["status", "--porcelain=v1", "-b"])?;

    let mut branch = String::new();
    let mut changes = Vec::new();
    for line in out.lines() {
        if let Some(rest) = line.strip_prefix("## ") {
            let rest = rest.split("...").next().unwrap_or(rest).trim();
            // Fresh repositories report "No commits yet on <branch>".
            branch = rest
                .strip_prefix("No commits yet on ")
                .unwrap_or(rest)
                .to_string();
            continue;
        }
        let bytes = line.as_bytes();
        if bytes.len() < 4 {
            continue;
        }
        let raw = &line[..2];
        let code = match raw {
            "??" => "?".to_string(),
            _ => {
                let first = raw.chars().find(|c| !c.is_whitespace()).unwrap_or('M');
                match first {
                    'R' | 'C' => 'M',
                    other => other,
                }
                .to_string()
            }
        };
        let mut path = line[3..].to_string();
        if let Some(rename) = path.rsplit_once(" -> ") {
            path = rename.1.to_string();
        }
        // Column 1 is the index, column 2 the worktree; `?` means untracked,
        // which is never staged.
        let index = raw.as_bytes().first().copied().unwrap_or(b' ') as char;
        let staged = index != ' ' && index != '?';
        changes.push(GitChange { code, path, staged });
    }
    if branch.is_empty() {
        branch = "(no branch)".to_string();
    }
    Ok(GitStatus {
        branch,
        remote: remote(&root),
        changes,
    })
}

/// Whether the index differs from HEAD (i.e. anything is staged).
fn has_staged(root: &str) -> Result<bool, GitError> {
    let output = Command::new("git")
        .args(["diff", "--cached", "--quiet"])
        .current_dir(root)
        .output()?;
    // `--quiet` exits 1 when there are staged changes, 0 when there are none.
    Ok(!output.status.success())
}

/// Add the given repository-relative paths to the index.
pub fn stage(root: Option<&str>, paths: &[String]) -> Result<(), GitError> {
    let paths: Vec<&str> = paths
        .iter()
        .map(String::as_str)
        .filter(|path| !path.is_empty())
        .collect();
    if paths.is_empty() {
        return Ok(());
    }
    let root = resolve_root(root)?;
    let mut args = vec!["add", "--"];
    args.extend(paths);
    run_git(&root, &args)?;
    Ok(())
}

/// Remove the given paths from the index, keeping their worktree contents.
pub fn unstage(root: Option<&str>, paths: &[String]) -> Result<(), GitError> {
    let paths: Vec<&str> = paths
        .iter()
        .map(String::as_str)
        .filter(|path| !path.is_empty())
        .collect();
    if paths.is_empty() {
        return Ok(());
    }
    let root = resolve_root(root)?;
    let mut args = vec!["reset", "-q", "--"];
    args.extend(paths);
    run_git(&root, &args)?;
    Ok(())
}

/// Unified diff for one path, staged or unstaged.
///
/// Untracked files have no index entry, so they are rendered as an all-added
/// diff instead of returning nothing.
pub fn diff(root: Option<&str>, path: &str, staged: bool) -> Result<String, GitError> {
    let root = resolve_root(root)?;
    let mut cmd = Command::new("git");
    cmd.arg("diff").arg("--no-color");
    if staged {
        cmd.arg("--cached");
    }
    cmd.arg("--").arg(path).current_dir(&root);

    let output = cmd.output()?;
    if !output.status.success() {
        return Err(GitError::Command {
            args: format!("diff {path}"),
            stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
        });
    }
    let text = String::from_utf8_lossy(&output.stdout).into_owned();
    if !text.trim().is_empty() {
        return Ok(text);
    }

    let untracked = status(Some(&root))
        .map(|status| {
            status
                .changes
                .iter()
                .any(|change| change.path == path && change.code == "?")
        })
        .unwrap_or(false);
    if !untracked {
        let scope = if staged { "staged " } else { "" };
        return Ok(format!("No {scope}changes for {path}\n"));
    }
    let body = std::fs::read_to_string(std::path::Path::new(&root).join(path)).unwrap_or_default();
    let mut out = format!("--- /dev/null\n+++ b/{path}\n");
    for line in body.lines() {
        out.push('+');
        out.push_str(line);
        out.push('\n');
    }
    Ok(out)
}

/// Commit what is staged; falls back to staging everything when the index is
/// empty, so the panel's single button always does something sensible.
pub fn commit(root: Option<&str>, message: &str) -> Result<String, GitError> {
    let message = message.trim();
    if message.is_empty() {
        return Err(GitError::EmptyMessage);
    }
    let root = resolve_root(root)?;
    if !has_staged(&root)? {
        run_git(&root, &["add", "-A"])?;
    }
    let out = run_git(&root, &["commit", "-m", message])?;
    Ok(out
        .lines()
        .find(|line| !line.trim().is_empty())
        .unwrap_or("committed")
        .trim()
        .to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    /// Temporary repository with a deterministic identity, cleaned on drop.
    struct TempRepo(PathBuf);

    impl TempRepo {
        fn new(label: &str) -> Self {
            let dir = std::env::temp_dir()
                .join(format!("mcode-git-panel-{}-{label}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).expect("create temp repo");
            let repo = Self(dir);
            repo.git(&["init", "-q", "-b", "main"]);
            repo.git(&["config", "user.email", "test@example.com"]);
            repo.git(&["config", "user.name", "MCode Test"]);
            repo.git(&["config", "commit.gpgsign", "false"]);
            repo
        }

        fn path(&self) -> &str {
            self.0.to_str().expect("temp repo path is valid UTF-8")
        }

        fn write(&self, name: &str, contents: &str) {
            fs::write(self.0.join(name), contents).expect("write test file");
        }

        fn git(&self, args: &[&str]) -> String {
            let out = Command::new("git")
                .args(args)
                .current_dir(&self.0)
                .output()
                .expect("run git");
            assert!(
                out.status.success(),
                "git {args:?} failed: {}",
                String::from_utf8_lossy(&out.stderr)
            );
            String::from_utf8_lossy(&out.stdout).into_owned()
        }
    }

    impl Drop for TempRepo {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn status_reports_branch_and_untracked_changes() {
        let repo = TempRepo::new("status");
        repo.write("main.rs", "fn main() {}\n");

        let status = status(Some(repo.path())).unwrap();
        assert_eq!(status.branch, "main");
        assert_eq!(status.remote, None);
        assert_eq!(status.changes.len(), 1);
        assert_eq!(status.changes[0].code, "?");
        assert_eq!(status.changes[0].path, "main.rs");
    }

    #[test]
    fn status_prefers_origin_and_falls_back_to_first_remote() {
        let repo = TempRepo::new("remote");
        repo.git(&[
            "remote",
            "add",
            "upstream",
            "https://example.com/upstream.git",
        ]);
        repo.git(&["remote", "add", "origin", "https://example.com/origin.git"]);

        let with_origin = status(Some(repo.path())).unwrap();
        assert_eq!(
            with_origin.remote.as_deref(),
            Some("https://example.com/origin.git")
        );

        repo.git(&["remote", "remove", "origin"]);
        let fallback = status(Some(repo.path())).unwrap();
        assert_eq!(
            fallback.remote.as_deref(),
            Some("https://example.com/upstream.git")
        );
    }

    #[test]
    fn status_folds_renames_into_modified_rows() {
        let repo = TempRepo::new("rename");
        repo.write("old.txt", "same\n");
        repo.git(&["add", "-A"]);
        repo.git(&["commit", "-q", "-m", "seed"]);
        repo.git(&["mv", "old.txt", "new.txt"]);

        let status = status(Some(repo.path())).unwrap();
        assert_eq!(status.changes.len(), 1);
        assert_eq!(status.changes[0].code, "M");
        assert_eq!(status.changes[0].path, "new.txt");
    }

    #[test]
    fn commit_stages_everything_and_clears_status() {
        let repo = TempRepo::new("commit");
        repo.write("note.txt", "hello\n");

        let summary = commit(Some(repo.path()), "  initial commit  ").unwrap();
        assert!(
            summary.contains("initial commit"),
            "unexpected summary: {summary}"
        );

        let status = status(Some(repo.path())).unwrap();
        assert!(status.changes.is_empty());
        let log = repo.git(&["log", "-1", "--pretty=%s"]);
        assert_eq!(log.trim(), "initial commit");
    }

    #[test]
    fn status_reports_whether_a_change_is_staged() {
        let repo = TempRepo::new("staged-flag");
        repo.write("a.txt", "a\n");
        repo.git(&["add", "a.txt"]);
        repo.write("b.txt", "b\n");

        let changes = status(Some(repo.path())).unwrap().changes;
        let staged = |path: &str| {
            changes
                .iter()
                .find(|change| change.path == path)
                .map(|change| change.staged)
        };
        assert_eq!(staged("a.txt"), Some(true));
        assert_eq!(staged("b.txt"), Some(false));
    }

    #[test]
    fn stage_and_unstage_move_a_path_in_and_out_of_the_index() {
        let repo = TempRepo::new("stage");
        repo.write("a.txt", "a\n");

        stage(Some(repo.path()), &["a.txt".to_string()]).unwrap();
        let after_stage = status(Some(repo.path())).unwrap().changes;
        assert_eq!(after_stage[0].code, "A");
        assert!(after_stage[0].staged);

        unstage(Some(repo.path()), &["a.txt".to_string()]).unwrap();
        let after_unstage = status(Some(repo.path())).unwrap().changes;
        assert_eq!(after_unstage[0].code, "?");
        assert!(!after_unstage[0].staged);
    }

    #[test]
    fn diff_shows_modified_lines_and_untracked_files() {
        let repo = TempRepo::new("diff");
        repo.write("tracked.txt", "one\n");
        repo.git(&["add", "-A"]);
        repo.git(&["commit", "-q", "-m", "seed"]);
        repo.write("tracked.txt", "one\ntwo\n");
        repo.write("fresh.txt", "hello\n");

        let modified = diff(Some(repo.path()), "tracked.txt", false).unwrap();
        assert!(modified.contains("+two"), "unexpected diff: {modified}");

        let untracked = diff(Some(repo.path()), "fresh.txt", false).unwrap();
        assert!(untracked.contains("+hello"), "unexpected diff: {untracked}");
        assert!(
            untracked.starts_with("--- /dev/null"),
            "unexpected diff: {untracked}"
        );
    }

    #[test]
    fn stage_ignores_empty_path_lists() {
        let repo = TempRepo::new("stage-empty");
        stage(Some(repo.path()), &[]).unwrap();
        unstage(Some(repo.path()), &[]).unwrap();
    }

    #[test]
    fn commit_rejects_empty_message() {
        let repo = TempRepo::new("empty-message");
        repo.write("note.txt", "hello\n");

        let err = commit(Some(repo.path()), "   ").unwrap_err();
        assert!(matches!(err, GitError::EmptyMessage));
    }

    #[test]
    fn status_errors_outside_a_repository() {
        let dir =
            std::env::temp_dir().join(format!("mcode-git-panel-{}-norepo", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let result = status(Some(dir.to_str().unwrap()));
        assert!(result.is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}
