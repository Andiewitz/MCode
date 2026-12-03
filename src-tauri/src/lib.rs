//! MCode application shell.
//!
//! The Rust core owns the native process: windows, filesystem access,
//! processes, and any feature crates wired in from `features/`.
//! The client (`client/`) talks to this code through Tauri IPC (`invoke`).

use file_explorer::{DirEntry, WalkEntry};
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::thread;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

struct TermSession {
    writer: Box<dyn Write + Send>,
    master: Box<dyn portable_pty::MasterPty + Send>,
    child: Box<dyn portable_pty::Child + Send>,
}

#[derive(Default)]
struct TerminalState {
    sessions: Mutex<HashMap<u32, TermSession>>,
    next_id: AtomicU32,
}

#[derive(Serialize, Clone)]
struct TermExit {
    id: u32,
    code: Option<i32>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(TerminalState::default())
        .invoke_handler(tauri::generate_handler![
            fs_default_root,
            fs_list_dir,
            fs_walk,
            fs_read_text_file,
            fs_write_text_file,
            fs_create_file,
            fs_create_dir,
            fs_rename,
            fs_delete,
            open_url,
            fs_search,
            app_version,
            git_status,
            git_commit,
            git_stage,
            git_unstage,
            git_diff,
            terminal_create,
            terminal_write,
            terminal_resize,
            terminal_kill,
            window_minimize,
            window_toggle_maximize,
            window_close,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the MCode application");
}

/// Default tree root: the directory the IDE was launched from.
#[tauri::command]
fn fs_default_root() -> Result<String, String> {
    std::env::current_dir()
        .map(|path| path.to_string_lossy().into_owned())
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn fs_list_dir(path: String) -> Result<Vec<DirEntry>, String> {
    file_explorer::list_dir(&path).map_err(|err| err.to_string())
}

/// Flat project file list for quick-open, following the project's .gitignore.
#[tauri::command]
fn fs_walk(root: String, max: Option<usize>) -> Result<Vec<WalkEntry>, String> {
    let max = max
        .unwrap_or(file_explorer::MAX_WALK_FILES)
        .clamp(1, 50_000);
    Ok(file_explorer::walk_files(&root, max)
        .into_iter()
        .map(|path| WalkEntry {
            name: path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default(),
            path: path.to_string_lossy().into_owned(),
        })
        .collect())
}

#[tauri::command]
fn fs_read_text_file(path: String) -> Result<String, String> {
    file_explorer::read_text_file(&path).map_err(|err| err.to_string())
}

#[tauri::command]
fn fs_write_text_file(path: String, contents: String) -> Result<(), String> {
    file_explorer::write_text_file(&path, &contents).map_err(|err| err.to_string())
}

#[tauri::command]
fn fs_create_file(path: String) -> Result<(), String> {
    file_explorer::create_file(&path).map_err(|err| err.to_string())
}

#[tauri::command]
fn fs_create_dir(path: String) -> Result<(), String> {
    file_explorer::create_dir(&path).map_err(|err| err.to_string())
}

#[tauri::command]
fn fs_rename(from: String, to: String) -> Result<(), String> {
    file_explorer::rename_path(&from, &to).map_err(|err| err.to_string())
}

/// Window controls for the custom title bar.
#[tauri::command]
fn window_minimize(window: WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|err| err.to_string())
}

#[tauri::command]
fn window_toggle_maximize(window: WebviewWindow) -> Result<(), String> {
    let result = if window.is_maximized().unwrap_or(false) {
        window.unmaximize()
    } else {
        window.maximize()
    };
    result.map_err(|err| err.to_string())
}

#[tauri::command]
fn window_close(window: WebviewWindow) -> Result<(), String> {
    window.close().map_err(|err| err.to_string())
}

#[tauri::command]
fn fs_delete(path: String) -> Result<(), String> {
    file_explorer::delete_to_trash(&path).map_err(|err| err.to_string())
}

/// Expose the running version to the client status bar.
#[tauri::command]
fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
#[tauri::command]
fn fs_search(
    root: String,
    query: String,
    case_sensitive: Option<bool>,
    whole_word: Option<bool>,
    use_regex: Option<bool>,
    limit: Option<usize>,
) -> Result<file_explorer::SearchResults, String> {
    file_explorer::search_dir_capped(
        &root,
        &query,
        case_sensitive.unwrap_or(false),
        whole_word.unwrap_or(false),
        use_regex.unwrap_or(false),
        limit.unwrap_or(200),
    )
}

/// `git status --porcelain=v1 -b`, parsed into branch + remote + change rows.
#[tauri::command]
fn git_status(root: Option<String>) -> Result<git_panel::GitStatus, String> {
    git_panel::status(root.as_deref()).map_err(|err| err.to_string())
}

/// Commit the index, or everything when nothing is staged.
#[tauri::command]
fn git_commit(root: Option<String>, message: String) -> Result<String, String> {
    git_panel::commit(root.as_deref(), &message).map_err(|err| err.to_string())
}

#[tauri::command]
fn git_stage(root: Option<String>, paths: Vec<String>) -> Result<(), String> {
    git_panel::stage(root.as_deref(), &paths).map_err(|err| err.to_string())
}

#[tauri::command]
fn git_unstage(root: Option<String>, paths: Vec<String>) -> Result<(), String> {
    git_panel::unstage(root.as_deref(), &paths).map_err(|err| err.to_string())
}

/// Unified diff for one path, from the index or the worktree.
#[tauri::command]
fn git_diff(root: Option<String>, path: String, staged: Option<bool>) -> Result<String, String> {
    git_panel::diff(root.as_deref(), &path, staged.unwrap_or(false)).map_err(|err| err.to_string())
}

#[tauri::command]
fn terminal_create(
    app: AppHandle,
    state: State<'_, TerminalState>,
    cwd: Option<String>,
    cols: Option<u16>,
    rows: Option<u16>,
) -> Result<u32, String> {
    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows: rows.unwrap_or(24),
            cols: cols.unwrap_or(80),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())?;

    #[cfg(unix)]
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string());
    #[cfg(windows)]
    let shell = std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".to_string());
    let mut cmd = CommandBuilder::new(shell);
    if let Some(dir) = cwd {
        if !dir.is_empty() {
            cmd.cwd(dir);
        }
    } else if let Ok(dir) = std::env::current_dir() {
        cmd.cwd(dir);
    }

    let child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
    drop(pair.slave);

    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;

    let id = state.next_id.fetch_add(1, Ordering::Relaxed) + 1;
    state
        .sessions
        .lock()
        .map_err(|_| "terminal state lock poisoned".to_string())?
        .insert(
            id,
            TermSession {
                writer,
                master: pair.master,
                child,
            },
        );

    let app_for_data = app.clone();
    thread::spawn(move || {
        let mut buf = [0u8; 8192];
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    let data = String::from_utf8_lossy(&buf[..n]).into_owned();
                    let _ = app_for_data.emit(&format!("terminal://data/{id}"), data);
                }
                Err(_) => break,
            }
        }
    });

    let app_for_exit = app.clone();
    let app_handle = app.clone();
    thread::spawn(move || {
        // Poll child exit via state access.
        loop {
            thread::sleep(std::time::Duration::from_millis(120));
            let state = app_handle.state::<TerminalState>();
            let mut guard = match state.sessions.lock() {
                Ok(g) => g,
                Err(_) => break,
            };
            if let Some(session) = guard.get_mut(&id) {
                match session.child.try_wait() {
                    Ok(Some(status)) => {
                        let code = status.exit_code() as i32;
                        guard.remove(&id);
                        drop(guard);
                        let _ = app_for_exit.emit(
                            "terminal://exit",
                            TermExit {
                                id,
                                code: Some(code),
                            },
                        );
                        break;
                    }
                    Ok(None) => {}
                    Err(_) => {
                        guard.remove(&id);
                        drop(guard);
                        let _ = app_for_exit.emit("terminal://exit", TermExit { id, code: None });
                        break;
                    }
                }
            } else {
                break;
            }
        }
    });

    Ok(id)
}

#[tauri::command]
fn terminal_write(state: State<'_, TerminalState>, id: u32, data: String) -> Result<(), String> {
    let mut guard = state
        .sessions
        .lock()
        .map_err(|_| "terminal state lock poisoned".to_string())?;
    let session = guard.get_mut(&id).ok_or("terminal session not found")?;
    session
        .writer
        .write_all(data.as_bytes())
        .and_then(|_| session.writer.flush())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn terminal_resize(
    state: State<'_, TerminalState>,
    id: u32,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let guard = state
        .sessions
        .lock()
        .map_err(|_| "terminal state lock poisoned".to_string())?;
    let session = guard.get(&id).ok_or("terminal session not found")?;
    session
        .master
        .resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())
}

/// Signal every process in a terminal's process group.
///
/// portable-pty spawns the shell with `setsid()`, so the child pid is also the
/// process-group id. Foreground programs (editors, TUIs, dev servers) live in
/// that group and must be signalled too — otherwise killing only the shell
/// leaves them running behind a dead PTY.
#[cfg(unix)]
fn signal_group(pid: u32, signal: libc::c_int) {
    if pid > 0 {
        unsafe {
            libc::kill(-(pid as libc::pid_t), signal);
        }
    }
}

fn terminate_session(session: &mut TermSession) {
    #[cfg(unix)]
    if let Some(pid) = session.child.process_id() {
        // Ask the whole group to exit, then force-kill anything that ignores
        // SIGHUP (common for full-screen TUI apps). The escalation runs on a
        // detached thread so the IPC command returns immediately.
        signal_group(pid, libc::SIGHUP);
        thread::spawn(move || {
            thread::sleep(std::time::Duration::from_millis(200));
            signal_group(pid, libc::SIGKILL);
        });
    }
    #[cfg(windows)]
    if let Some(pid) = session.child.process_id() {
        // Kill the whole process tree (shell + foreground children such as dev
        // servers) so nothing is left running behind a dead PTY.
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .output();
    }
    let _ = session.child.kill();
}

#[tauri::command]
fn terminal_kill(state: State<'_, TerminalState>, id: u32) -> Result<(), String> {
    let mut guard = state
        .sessions
        .lock()
        .map_err(|_| "terminal state lock poisoned".to_string())?;
    if let Some(mut session) = guard.remove(&id) {
        terminate_session(&mut session);
    }
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::process::CommandExt;
    use std::process::Command;
    use std::time::Duration;

    #[test]
    fn signal_group_kills_foreground_children() {
        let dir = std::env::temp_dir().join(format!("mcode-kill-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let marker = dir.join("survived");

        let mut cmd = Command::new("sh");
        cmd.arg("-c")
            .arg(format!("(sleep 1; touch '{}') & wait", marker.display()));
        unsafe {
            cmd.pre_exec(|| {
                libc::setsid();
                Ok(())
            });
        }
        let mut child = cmd.spawn().unwrap();
        let pid = child.id();
        thread::sleep(Duration::from_millis(250));

        signal_group(pid, libc::SIGHUP);
        signal_group(pid, libc::SIGKILL);
        let _ = child.wait();

        thread::sleep(Duration::from_millis(1200));
        assert!(
            !marker.exists(),
            "foreground child survived the process-group kill"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn signal_group_ignores_zero_pid() {
        signal_group(0, libc::SIGKILL);
    }
}
