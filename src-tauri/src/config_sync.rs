//! 配置文件的跨进程锁、原子写，以及桌面端把 CLI 与 Skill 装到用户目录。
//!
//! 锁目录协议与 `src/lib/config-lock-protocol.ts`、`src/cli/lock.ts` 相同：
//! `{app_config}/config.json.lock/owner` 内容为
//! `v1\npid=<pid>\ntoken=<token>\nat=<unix_ms>\n`。
//! 持有者 pid 还活着时不抢锁。pid 消失，或锁目录超过 2 秒仍没有 owner，可以清掉再抢。

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter, Manager};

pub const CONFIG_DISK_EVENT: &str = "config-disk-changed";
const LOCK_DIR_NAME: &str = "config.json.lock";
const SKILL: &str = include_str!("../../skills/schedulemini/SKILL.md");

const WRITABLE: &[&str] = &[
    "config.json",
    "widget-snapshot.json",
    "mark-widget-snapshot.json",
];

pub struct ConfigLockState {
    token: std::sync::Mutex<Option<String>>,
}

impl Default for ConfigLockState {
    fn default() -> Self {
        Self {
            token: std::sync::Mutex::new(None),
        }
    }
}

struct LockOwner {
    pid: u32,
    token: String,
}

pub fn format_lock_owner(pid: u32, token: &str, at: u128) -> String {
    format!("v1\npid={pid}\ntoken={token}\nat={at}\n")
}

fn parse_lock_owner(text: &str) -> Option<LockOwner> {
    let mut pid = None;
    let mut token = None;
    let mut at = None;
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line == "v1" {
            continue;
        }
        let (key, value) = line.split_once('=')?;
        match key {
            "pid" => pid = value.parse::<u32>().ok(),
            "token" => token = Some(value.to_string()),
            "at" => at = value.parse::<u128>().ok(),
            _ => return None,
        }
    }
    let token = token?;
    if token.is_empty() || at.is_none() {
        return None;
    }
    Some(LockOwner {
        pid: pid?,
        token,
    })
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn new_token() -> String {
    format!("{}-{}", std::process::id(), now_ms())
}

pub fn pid_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    #[cfg(unix)]
    {
        let rc = unsafe { libc::kill(pid as i32, 0) };
        if rc == 0 {
            return true;
        }
        return std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM);
    }
    #[cfg(windows)]
    {
        unsafe {
            const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
            const ERROR_ACCESS_DENIED: u32 = 5;
            #[link(name = "kernel32")]
            extern "system" {
                fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut core::ffi::c_void;
                fn CloseHandle(handle: *mut core::ffi::c_void) -> i32;
                fn GetLastError() -> u32;
            }
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return GetLastError() == ERROR_ACCESS_DENIED;
            }
            CloseHandle(handle);
            true
        }
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = pid;
        false
    }
}

fn lock_dir(config_dir: &Path) -> PathBuf {
    config_dir.join(LOCK_DIR_NAME)
}

fn read_owner(dir: &Path) -> Option<LockOwner> {
    let text = fs::read_to_string(dir.join("owner")).ok()?;
    parse_lock_owner(&text)
}

fn lock_is_stale(dir: &Path) -> bool {
    let Some(owner) = read_owner(dir) else {
        let Ok(meta) = fs::metadata(dir) else {
            return true;
        };
        let Ok(modified) = meta.modified() else {
            return true;
        };
        return modified
            .elapsed()
            .map(|age| age > Duration::from_secs(2))
            .unwrap_or(true);
    };
    !pid_alive(owner.pid)
}

pub fn acquire_dir_lock(
    config_dir: &Path,
    state: &std::sync::Mutex<Option<String>>,
    timeout: Duration,
) -> Result<(), String> {
    fs::create_dir_all(config_dir).map_err(|e| e.to_string())?;
    let dir = lock_dir(config_dir);
    let token = new_token();
    let deadline = Instant::now() + timeout;
    loop {
        match fs::create_dir(&dir) {
            Ok(()) => {
                fs::write(
                    dir.join("owner"),
                    format_lock_owner(std::process::id(), &token, now_ms()),
                )
                .map_err(|e| e.to_string())?;
                let mut guard = state.lock().map_err(|_| "锁状态不可用".to_string())?;
                *guard = Some(token);
                return Ok(());
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error.to_string()),
        }
        if lock_is_stale(&dir) {
            let _ = fs::remove_dir_all(&dir);
            continue;
        }
        if Instant::now() >= deadline {
            return Err("配置文件正被占用".into());
        }
        std::thread::sleep(Duration::from_millis(40));
    }
}

pub fn release_dir_lock(config_dir: &Path, state: &std::sync::Mutex<Option<String>>) -> Result<(), String> {
    let mut guard = state.lock().map_err(|_| "锁状态不可用".to_string())?;
    let Some(token) = guard.clone() else {
        return Ok(());
    };
    let dir = lock_dir(config_dir);
    if read_owner(&dir).is_some_and(|owner| owner.token == token) {
        let _ = fs::remove_dir_all(&dir);
        *guard = None;
    }
    Ok(())
}

pub fn atomic_write(path: &Path, text: &str) -> Result<(), String> {
    let parent = path.parent().ok_or("没有配置目录")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("config");
    let tmp = parent.join(format!(".{file_name}.tmp-{}", std::process::id()));
    {
        let mut file = File::create(&tmp).map_err(|e| e.to_string())?;
        file.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
    }
    if let Err(error) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(error.to_string());
    }
    Ok(())
}

fn app_config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn acquire_config_lock(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = app_config_dir(&app)?;
        let state = app.state::<ConfigLockState>();
        acquire_dir_lock(&dir, &state.token, Duration::from_secs(8))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn release_config_lock(app: AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = app_config_dir(&app)?;
        let state = app.state::<ConfigLockState>();
        release_dir_lock(&dir, &state.token)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn write_app_config_file(app: AppHandle, name: String, text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !WRITABLE.contains(&name.as_str()) {
            return Err("不能写这个文件".into());
        }
        let dir = app_config_dir(&app)?;
        atomic_write(&dir.join(name), &text)
    })
    .await
    .map_err(|error| error.to_string())?
}

pub fn install_user_skills(home: &Path) -> std::io::Result<()> {
    for rel in [
        ".cursor/skills/schedulemini/SKILL.md",
        ".claude/skills/schedulemini/SKILL.md",
    ] {
        let dest = home.join(rel);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(dest, SKILL)?;
    }
    Ok(())
}

pub fn path_contains(current: &str, entry: &str) -> bool {
    current
        .split(';')
        .any(|part| path_eq(part, entry))
}

pub fn join_path_entry(current: &str, entry: &str) -> String {
    if path_contains(current, entry) {
        return current.to_string();
    }
    if current.trim().is_empty() {
        return entry.to_string();
    }
    format!("{current};{entry}")
}

pub fn remove_path_entry(current: &str, entry: &str) -> String {
    current
        .split(';')
        .filter(|part| !part.trim().is_empty() && !path_eq(part, entry))
        .collect::<Vec<_>>()
        .join(";")
}

fn path_eq(left: &str, right: &str) -> bool {
    trim_path(left).eq_ignore_ascii_case(&trim_path(right))
}

fn trim_path(value: &str) -> String {
    value
        .trim()
        .trim_end_matches(['\\', '/'])
        .to_string()
}

pub fn profile_path_line(existing: &str) -> Option<&'static str> {
    if existing.contains(".local/bin") {
        None
    } else {
        Some("\n# 念念笔记\nexport PATH=\"$HOME/.local/bin:$PATH\"\n")
    }
}

#[cfg(unix)]
pub fn link_cli(source: &Path, dest_dir: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dest_dir)?;
    let dest = dest_dir.join("schedulemini");
    let _ = fs::remove_file(&dest);
    std::os::unix::fs::symlink(source, dest)
}

fn cli_is_real(path: &Path) -> bool {
    fs::metadata(path)
        .map(|meta| meta.is_file() && meta.len() > 1_000_000)
        .unwrap_or(false)
}

#[cfg(desktop)]
pub fn start_desktop_integration(app: &AppHandle) {
    app.manage(ConfigLockState::default());
    if let Some(home) = home_dir() {
        let _ = install_user_skills(&home);
        install_cli_on_path(app, &home);
    }
    let _ = start_config_watcher(app.clone());
}

#[cfg(not(desktop))]
pub fn start_desktop_integration(app: &AppHandle) {
    app.manage(ConfigLockState::default());
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from))
}

#[cfg(desktop)]
fn install_cli_on_path(app: &AppHandle, home: &Path) {
    let Ok(resource_dir) = app.path().resource_dir() else {
        return;
    };
    #[cfg(windows)]
    let source = resource_dir.join("cli").join("schedulemini.exe");
    #[cfg(not(windows))]
    let source = resource_dir.join("cli").join("schedulemini");
    if !cli_is_real(&source) {
        return;
    }
    #[cfg(windows)]
    {
        let _ = home;
        if let Some(dir) = source.parent() {
            let _ = ensure_windows_user_path(dir);
        }
    }
    #[cfg(unix)]
    {
        let dest_dir = home.join(".local/bin");
        if link_cli(&source, &dest_dir).is_ok() {
            ensure_unix_profiles(home);
        }
    }
    #[cfg(not(any(windows, unix)))]
    {
        let _ = (home, source);
    }
}

#[cfg(unix)]
fn ensure_unix_profiles(home: &Path) {
    for name in [".zprofile", ".bashrc"] {
        let path = home.join(name);
        let existing = fs::read_to_string(&path).unwrap_or_default();
        if let Some(line) = profile_path_line(&existing) {
            let mut next = existing;
            next.push_str(line);
            let _ = fs::write(path, next);
        }
    }
}

#[cfg(windows)]
fn ensure_windows_user_path(dir: &Path) -> Result<(), String> {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
    use winreg::RegKey;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let env = hkcu
        .open_subkey_with_flags("Environment", KEY_READ | KEY_WRITE)
        .map_err(|e| e.to_string())?;
    let current: String = env.get_value("Path").unwrap_or_default();
    let entry = dir.display().to_string();
    let next = join_path_entry(&current, &entry);
    if next != current {
        env.set_value("Path", &next).map_err(|e| e.to_string())?;
        broadcast_environment();
    }
    Ok(())
}

#[cfg(windows)]
fn broadcast_environment() {
    unsafe {
        #[link(name = "user32")]
        extern "system" {
            fn SendMessageTimeoutW(
                hwnd: isize,
                msg: u32,
                wparam: usize,
                lparam: *const u16,
                flags: u32,
                timeout: u32,
                result: *mut usize,
            ) -> isize;
        }
        let wide: Vec<u16> = "Environment".encode_utf16().chain(std::iter::once(0)).collect();
        let mut result = 0usize;
        SendMessageTimeoutW(0xffff, 0x001A, 0, wide.as_ptr(), 2, 5000, &mut result);
    }
}

#[cfg(desktop)]
fn start_config_watcher(app: AppHandle) -> Result<(), String> {
    use notify::{Event, RecursiveMode, Watcher};
    use std::sync::mpsc::{self, RecvTimeoutError};

    let dir = app_config_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let (tx, rx) = mpsc::channel();
    let mut watcher = notify::recommended_watcher(move |result: Result<Event, notify::Error>| {
        let Ok(event) = result else {
            return;
        };
        let hit = event.paths.iter().any(|path| {
            path.file_name().and_then(|name| name.to_str()) == Some("config.json")
        });
        if hit {
            let _ = tx.send(());
        }
    })
    .map_err(|e| e.to_string())?;
    watcher
        .watch(&dir, RecursiveMode::NonRecursive)
        .map_err(|e| e.to_string())?;
    // 监视器要活过 setup。它不满足 Tauri 状态的 Sync 要求，留在进程里即可。
    std::mem::forget(watcher);
    let emit_app = app.clone();
    std::thread::spawn(move || loop {
        if rx.recv().is_err() {
            break;
        }
        loop {
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(()) => continue,
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
        let _ = emit_app.emit(CONFIG_DISK_EVENT, true);
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[test]
    fn lock_owner_roundtrip() {
        let text = format_lock_owner(4, "abc", 9);
        let owner = parse_lock_owner(&text).unwrap();
        assert_eq!(owner.pid, 4);
        assert_eq!(owner.token, "abc");
    }

    #[test]
    fn second_acquire_waits_then_the_lock_can_be_taken_again() {
        let dir = std::env::temp_dir().join(format!("schedulemini-lock-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let state = Mutex::new(None);
        acquire_dir_lock(&dir, &state, Duration::from_secs(1)).unwrap();
        let err = acquire_dir_lock(&dir, &state, Duration::from_millis(80)).unwrap_err();
        assert!(err.contains("占用"));
        release_dir_lock(&dir, &state).unwrap();
        acquire_dir_lock(&dir, &state, Duration::from_secs(1)).unwrap();
        release_dir_lock(&dir, &state).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn dead_lock_is_replaced() {
        let dir = std::env::temp_dir().join(format!("schedulemini-stale-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let stale = lock_dir(&dir);
        fs::create_dir_all(&stale).unwrap();
        fs::write(stale.join("owner"), format_lock_owner(2_000_000_000, "stale", 1)).unwrap();
        let state = Mutex::new(None);
        acquire_dir_lock(&dir, &state, Duration::from_secs(1)).unwrap();
        release_dir_lock(&dir, &state).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn path_entries_and_profiles() {
        assert_eq!(join_path_entry("", "C:\\App"), "C:\\App");
        assert_eq!(
            join_path_entry("C:\\Windows", "C:\\App"),
            "C:\\Windows;C:\\App"
        );
        assert_eq!(join_path_entry("C:\\App\\", "C:\\App"), "C:\\App\\");
        assert_eq!(remove_path_entry("C:\\Windows;C:\\App", "C:\\App"), "C:\\Windows");
        assert!(profile_path_line("export PATH=\"$HOME/bin:$PATH\"").is_some());
        assert!(profile_path_line("export PATH=\"$HOME/.local/bin:$PATH\"").is_none());
    }

    #[test]
    fn skills_land_in_both_user_dirs() {
        let home = std::env::temp_dir().join(format!("schedulemini-skill-{}", std::process::id()));
        let _ = fs::remove_dir_all(&home);
        install_user_skills(&home).unwrap();
        let cursor = fs::read_to_string(home.join(".cursor/skills/schedulemini/SKILL.md")).unwrap();
        let claude = fs::read_to_string(home.join(".claude/skills/schedulemini/SKILL.md")).unwrap();
        assert!(cursor.contains("schedulemini"));
        assert_eq!(cursor, claude);
        assert!(cursor.contains("Asia/Shanghai"));
        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn atomic_write_replaces_a_file() {
        let dir = std::env::temp_dir().join(format!("schedulemini-write-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let file = dir.join("config.json");
        atomic_write(&file, "{\"ok\":true}").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "{\"ok\":true}");
        let _ = fs::remove_dir_all(&dir);
    }
}
