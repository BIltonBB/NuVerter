// NuVerter — Copyright (C) 2026 BiltonB
// Licensed under the GNU GPL v3 or later. See LICENSE and THIRD-PARTY.md.

use std::fs;
use std::path::PathBuf;
use tauri::Manager;
#[cfg(desktop)]
use tauri_plugin_updater::UpdaterExt;

fn config_path(app: &tauri::AppHandle) -> PathBuf {
    app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from(".")).join("nuverter-config.json")
}

fn read_config(app: &tauri::AppHandle) -> serde_json::Value {
    let p = config_path(app);
    fs::read_to_string(p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({}))
}

fn write_config(app: &tauri::AppHandle, cfg: &serde_json::Value) {
    let p = config_path(app);
    if let Some(parent) = p.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(p, serde_json::to_string_pretty(cfg).unwrap_or_default());
}

fn storage_root(app: &tauri::AppHandle) -> PathBuf {
    let cfg = read_config(app);
    if let Some(s) = cfg.get("storageRoot").and_then(|v| v.as_str()) {
        let p = PathBuf::from(s);
        if p.exists() {
            return p;
        }
    }
    app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from("."))
}

fn ensure_dir(p: &PathBuf) -> PathBuf {
    if !p.exists() {
        let _ = fs::create_dir_all(p);
    }
    p.clone()
}

#[tauri::command]
fn get_user_data_path(app: tauri::AppHandle) -> String {
    app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from(".")).to_string_lossy().to_string()
}

#[tauri::command]
fn get_storage_root(app: tauri::AppHandle) -> String {
    storage_root(&app).to_string_lossy().to_string()
}

#[tauri::command]
fn set_storage_root(app: tauri::AppHandle, dir: Option<String>) -> bool {
    let mut cfg = read_config(&app);
    match dir {
        Some(d) if !d.is_empty() => {
            let p = PathBuf::from(&d);
            if fs::create_dir_all(&p).is_ok() {
                cfg["storageRoot"] = serde_json::json!(d);
                write_config(&app, &cfg);
                return true;
            }
            false
        }
        _ => {
            if let Some(obj) = cfg.as_object_mut() {
                obj.remove("storageRoot");
            }
            write_config(&app, &cfg);
            true
        }
    }
}

#[cfg(desktop)]
#[tauri::command]
fn select_storage_dir(app: tauri::AppHandle) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    let folder = app.dialog().file().blocking_pick_folder();
    if let Some(fp) = folder {
        let s = fp.to_string();
        let mut cfg = read_config(&app);
        let p = PathBuf::from(&s);
        if fs::create_dir_all(&p).is_ok() {
            cfg["storageRoot"] = serde_json::json!(s);
            write_config(&app, &cfg);
            return Some(s);
        }
    }
    None
}

#[cfg(mobile)]
#[tauri::command]
fn select_storage_dir(_app: tauri::AppHandle) -> Option<String> {
    // Folder pickers are desktop-only in the dialog plugin; mobile storage is app-private.
    None
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg(desktop)]
#[tauri::command]
fn uninstall_app(app: tauri::AppHandle) {
    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                for name in ["Uninstall NuVerter.exe", "uninstall.exe", "Uninstall.exe", "unins000.exe"] {
                    let unins = dir.join(name);
                    if unins.exists() {
                        let _ = Command::new(&unins).spawn();
                        app.exit(0);
                        return;
                    }
                }
            }
        }
        let _ = Command::new("cmd").args(["/c", "start", "appwiz.cpl"]).spawn();
    }
    app.exit(0);
}

#[cfg(mobile)]
#[tauri::command]
fn uninstall_app(app: tauri::AppHandle) {
    // Mobile apps are removed from the system settings; nothing to launch here.
    let _ = app;
}

#[tauri::command]
fn get_models_path(app: tauri::AppHandle) -> String {
    let p = ensure_dir(&storage_root(&app).join("models"));
    p.to_string_lossy().to_string()
}

#[tauri::command]
fn write_file(app: tauri::AppHandle, name: String, data: Vec<u8>) -> Result<String, String> {
    let dir = ensure_dir(&storage_root(&app).join("files"));
    let path = dir.join(name);
    fs::write(&path, data).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn read_file(app: tauri::AppHandle, name: String) -> Option<Vec<u8>> {
    let path = storage_root(&app).join("files").join(name);
    fs::read(path).ok()
}

#[tauri::command]
fn list_files(app: tauri::AppHandle) -> Vec<String> {
    let dir = ensure_dir(&storage_root(&app).join("files"));
    fs::read_dir(dir)
        .ok()
        .map(|rd| rd.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().to_string()).collect())
        .unwrap_or_default()
}

#[cfg(desktop)]
#[tauri::command]
async fn check_update(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    match updater.check().await {
        Ok(Some(update)) => Ok(Some(update.version.clone())),
        Ok(None) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(mobile)]
#[tauri::command]
async fn check_update(_app: tauri::AppHandle) -> Result<Option<String>, String> {
    // The desktop updater plugin is not available on mobile. The web layer
    // falls back to the GitHub releases API and opens the APK download.
    Err("in-app updates are desktop only".to_string())
}

// Writes a download into the file the user picked with the system save dialog.
// The dialog returns a content:// URI on Android, which only the fs plugin's
// Android bridge can turn into a file descriptor, so the bytes arrive as the
// raw IPC body and the target URI rides along as a percent-encoded header.
#[cfg(mobile)]
#[tauri::command]
fn save_to_uri(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use std::io::Write;
    use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

    let uri = request
        .headers()
        .get("x-target-uri")
        .and_then(|v| v.to_str().ok())
        .map(percent_decode)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "missing target uri".to_string())?;

    // Android has no raw IPC body: the webview JSON-serializes the bytes into a
    // number array. Desktop (and the channel API) send ArrayBuffer instead. Take both.
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(data) => data.clone(),
        tauri::ipc::InvokeBody::Json(serde_json::Value::Array(data)) => data
            .iter()
            .map(|v| {
                v.as_u64()
                    .and_then(|v| u8::try_from(v).ok())
                    .ok_or_else(|| "invalid byte in the file data".to_string())
            })
            .collect::<Result<Vec<u8>, String>>()?,
        _ => return Err("unexpected file data".to_string()),
    };

    let target = tauri::Url::parse(&uri).map_err(|e| format!("invalid target uri: {e}"))?;
    let mut opts = OpenOptions::new();
    opts.read(false).write(true).truncate(true);
    let mut file = app
        .fs()
        .open(FilePath::Url(target), opts)
        .map_err(|e| format!("could not open the chosen file: {e}"))?;
    file.write_all(&bytes).map_err(|e| format!("could not write the file: {e}"))?;
    file.flush().map_err(|e| format!("could not flush the file: {e}"))?;
    Ok(())
}

#[cfg(mobile)]
fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(hi), Some(lo)) = (hi, lo) {
                out.push((hi * 16 + lo) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(desktop)]
#[tauri::command]
fn save_to_uri(_app: tauri::AppHandle, _request: tauri::ipc::Request<'_>) -> Result<(), String> {
    Err("native save is mobile only".to_string())
}

#[tauri::command]
fn open_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    // Rust-side opener calls bypass the capability scope, so enforce the
    // allowlist here: only https links (all callers link to GitHub releases).
    let parsed = tauri::Url::parse(&url).map_err(|e| e.to_string())?;
    if parsed.scheme() != "https" {
        return Err("only https links can be opened".to_string());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[cfg(desktop)]
#[tauri::command]
async fn install_update(app: tauri::AppHandle, url: Option<String>, version: Option<String>) -> Result<(), String> {
    let log = app.path().app_data_dir().unwrap_or_else(|_| std::path::PathBuf::from(".")).join("install-error.log");
    let (invoke_result, open_url) = (
        async {
            let updater = app.updater().map_err(|e| e.to_string())?;
            let update = updater
                .check()
                .await
                .map_err(|e| e.to_string())?
                .ok_or_else(|| "no update available".to_string())?;
            // Install exactly the version the user confirmed in the prompt, not
            // whatever the manifest serves at install time.
            if let Some(expected) = &version {
                if &update.version != expected {
                    return Err(format!("update version mismatch: expected {expected}, got {}", update.version));
                }
            }
            update
                .download_and_install(|_, _| {}, || {})
                .await
                .map_err(|e| e.to_string())?;
            Ok::<(), String>(())
        }
        .await,
        url,
    );

    match invoke_result {
        Ok(()) => {
            let _ = std::fs::write(&log, "success, restarting".to_string());
            app.restart();
        }
        Err(e) => {
            let _ = std::fs::write(&log, format!("install err: {}", e));
            // Native updater failed (stale manifest, missing asset, signature, ...).
            // Always fall back to opening the release page so the Update button does something.
            if let Some(target) = open_url {
                use tauri_plugin_opener::OpenerExt;
                if app.opener().open_url(target, None::<&str>).is_ok() {
                    return Ok(());
                }
            }
            Err(e)
        }
    }
}

#[cfg(target_os = "android")]
#[tauri::command]
async fn install_update(app: tauri::AppHandle, url: Option<String>) -> Result<String, String> {
    // Android never installs silently: download the APK into the app cache and
    // let the web layer hand the path to the system installer.
    let url = url.ok_or_else(|| "missing APK download url".to_string())?;
    // Trust boundary: only ever download an APK from an https GitHub link.
    let parsed = tauri::Url::parse(&url).map_err(|e| format!("invalid update url: {e}"))?;
    if parsed.scheme() != "https" || parsed.host_str() != Some("github.com") {
        return Err("update url is not a GitHub HTTPS link".to_string());
    }
    if !parsed.path().to_lowercase().ends_with(".apk") {
        return Err("update url is not an APK".to_string());
    }
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("NuVerter-update.apk");
    // Download beside the final path and rename only after validation, so a
    // failed or partial transfer can never be handed to the installer.
    let part = dir.join("NuVerter-update.apk.part");
    let target = part.clone();
    let written = match tauri::async_runtime::spawn_blocking(move || -> Result<u64, String> {
        use std::io::Write;
        // Overall deadline plus per-read stall detection (timeout_read alone
        // would let a trickling server hang forever).
        let agent = ureq::AgentBuilder::new()
            .timeout(std::time::Duration::from_secs(600))
            .timeout_connect(std::time::Duration::from_secs(30))
            .timeout_read(std::time::Duration::from_secs(60))
            .build();
        let response = agent
            .get(&url)
            .set("User-Agent", "NuVerter")
            .set("Accept", "application/octet-stream")
            .call()
            .map_err(|e| e.to_string())?;
        let mut reader = response.into_reader();
        let mut file = fs::File::create(&target).map_err(|e| e.to_string())?;
        let written = std::io::copy(&mut reader, &mut file).map_err(|e| e.to_string())?;
        file.flush().map_err(|e| e.to_string())?;
        Ok(written)
    })
    .await
    {
        Ok(Ok(w)) => w,
        Ok(Err(e)) => {
            let _ = fs::remove_file(&part);
            return Err(e);
        }
        Err(e) => {
            let _ = fs::remove_file(&part);
            return Err(e.to_string());
        }
    };
    if written == 0 {
        let _ = fs::remove_file(&part);
        return Err("the APK download was empty".to_string());
    }
    // An APK is a zip archive. Require the local-file-header magic AND an
    // end-of-central-directory record landing exactly on EOF, which rejects
    // HTML error pages and truncated downloads before the installer sees them.
    {
        use std::io::{Read, Seek, SeekFrom};
        let valid = (|| -> Option<bool> {
            let mut f = fs::File::open(&part).ok()?;
            let len = f.metadata().ok()?.len();
            if len < 22 {
                return Some(false);
            }
            let mut head = [0u8; 4];
            f.read_exact(&mut head).ok()?;
            if head != [0x50, 0x4b, 0x03, 0x04] {
                return Some(false);
            }
            let tail_len = len.min(65_557);
            f.seek(SeekFrom::End(-(tail_len as i64))).ok()?;
            let mut tail = vec![0u8; tail_len as usize];
            f.read_exact(&mut tail).ok()?;
            let sig = [0x50u8, 0x4b, 0x05, 0x06];
            for i in (0..tail.len().saturating_sub(21)).rev() {
                if tail[i..i + 4] == sig {
                    let comment_len = u16::from_le_bytes([tail[i + 20], tail[i + 21]]) as u64;
                    if (len - tail_len) + i as u64 + 22 + comment_len == len {
                        return Some(true);
                    }
                }
            }
            Some(false)
        })()
        .unwrap_or(false);
        if !valid {
            let _ = fs::remove_file(&part);
            return Err("the APK download was corrupt".to_string());
        }
    }
    fs::rename(&part, &path).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(all(mobile, not(target_os = "android")))]
#[tauri::command]
async fn install_update(_app: tauri::AppHandle, _url: Option<String>) -> Result<String, String> {
    Err("in-app updates are desktop and Android only".to_string())
}

// Tauri stages each downloaded updater payload in %TEMP%\NuVerter-<ver>-updater-*.
// The installer never removes that folder, so it piles up (~32 MB per update).
// Sweep it on startup; harmless if a file is locked (best effort).
#[cfg(desktop)]
fn cleanup_stale_updates() {
    let temp = std::env::temp_dir();
    if let Ok(entries) = fs::read_dir(&temp) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("NuVerter-") && name.contains("-updater-") {
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }
}

/* ---------- link downloads (desktop) ----------
   The browser cannot pull media from YouTube and friends: those hosts send no
   CORS headers and the web build has no server to proxy through. The desktop
   app shells out to yt-dlp instead, keeping the download on the user's machine.
   The binary lives in the app data dir and is fetched once on first use. */

#[cfg(desktop)]
fn ydl_exe_name() -> &'static str {
    if cfg!(windows) { "yt-dlp.exe" } else { "yt-dlp" }
}

#[cfg(desktop)]
fn ydl_local_path(app: &tauri::AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("bin")
        .join(ydl_exe_name())
}

#[cfg(desktop)]
fn ydl_on_path() -> Option<PathBuf> {
    match std::process::Command::new(ydl_exe_name()).arg("--version").output() {
        Ok(out) if out.status.success() => Some(PathBuf::from(ydl_exe_name())),
        _ => None,
    }
}

// First a managed copy, then a binary shipped next to the app, then the PATH.
#[cfg(desktop)]
fn ydl_resolve(app: &tauri::AppHandle) -> Option<PathBuf> {
    let local = ydl_local_path(app);
    if local.exists() {
        return Some(local);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let bundled = dir.join(ydl_exe_name());
            if bundled.exists() {
                return Some(bundled);
            }
        }
    }
    ydl_on_path()
}

#[cfg(desktop)]
// Audio is kept in its original container: converting to mp3 would require a
// native ffmpeg, and the app decodes everything with ffmpeg.wasm instead.
#[cfg(desktop)]
fn ydl_format(quality: &str, audio_only: bool) -> String {
    if audio_only {
        return "bestaudio[ext=m4a]/bestaudio/best".to_string();
    }
    match quality {
        "1080" => "bv*[height<=1080]+ba/b[height<=1080]/b".to_string(),
        "720" => "bv*[height<=720]+ba/b[height<=720]/b".to_string(),
        "480" => "bv*[height<=480]+ba/b[height<=480]/b".to_string(),
        _ => "bv*+ba/b".to_string(),
    }
}

#[cfg(desktop)]
fn mime_for_ext(ext: &str) -> &'static str {
    match ext {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mov" => "video/quicktime",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "opus" | "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        "flac" => "audio/flac",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => "application/octet-stream",
    }
}

#[cfg(desktop)]
#[derive(serde::Serialize)]
struct YdlFile {
    name: String,
    mime: String,
    size: u64,
}

#[cfg(desktop)]
fn ydl_install_blocking(app: &tauri::AppHandle) -> Result<String, String> {
    let target = ydl_local_path(app);
    if target.exists() {
        return Ok(target.to_string_lossy().to_string());
    }
    if let Some(dir) = target.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("could not create {}: {e}", dir.display()))?;
    }
    let url = if cfg!(windows) {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
    } else {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp"
    };
    use std::io::Write;
    let resp = ureq::get(url).call().map_err(|e| format!("yt-dlp download failed: {e}"))?;
    let mut reader = resp.into_reader();
    let part = target.with_extension("part");
    let mut out = fs::File::create(&part).map_err(|e| format!("could not write yt-dlp: {e}"))?;
    std::io::copy(&mut reader, &mut out).map_err(|e| format!("yt-dlp download was interrupted: {e}"))?;
    let _ = out.flush();
    drop(out);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&part, fs::Permissions::from_mode(0o755));
    }
    fs::rename(&part, &target).map_err(|e| format!("could not finish installing yt-dlp: {e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[cfg(desktop)]
fn ydl_fetch_blocking(
    app: &tauri::AppHandle,
    url: &str,
    quality: &str,
    audio_only: bool,
) -> Result<YdlFile, String> {
    let bin = ydl_resolve(app).ok_or_else(|| "NO_YTDLP: yt-dlp is not installed".to_string())?;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("fetch");
    fs::create_dir_all(&dir).map_err(|e| format!("could not create the download folder: {e}"))?;
    let template = dir.join("%(title).100B [%(id)s].%(ext)s");
    let mut cmd = std::process::Command::new(&bin);
    cmd.arg("--no-playlist")
        .arg("--no-progress")
        .arg("--no-warnings")
        .arg("--no-mtime")
        .arg("--restrict-filenames")
        .arg("-f")
        .arg(ydl_format(quality, audio_only))
        .arg("-o")
        .arg(&template)
        .arg("--print")
        .arg("after_move:filepath");
    cmd.arg("--").arg(url);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().map_err(|e| format!("could not run yt-dlp: {e}"))?;
    if !out.status.success() {
        let detail = String::from_utf8_lossy(&out.stderr)
            .lines()
            .filter(|l| l.starts_with("ERROR"))
            .take(2)
            .collect::<Vec<_>>()
            .join(" · ");
        return Err(if detail.is_empty() {
            "yt-dlp could not download that link.".to_string()
        } else {
            detail
        });
    }
    let path = String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
        .last()
        .ok_or_else(|| "yt-dlp finished but reported no file.".to_string())?;
    let path = PathBuf::from(path);
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .ok_or_else(|| "yt-dlp produced an unnamed file.".to_string())?;
    let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    Ok(YdlFile { name, mime: mime_for_ext(&ext).to_string(), size })
}

#[cfg(desktop)]
#[tauri::command]
async fn ydl_install(app: tauri::AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ydl_install_blocking(&app))
        .await
        .map_err(|e| format!("install task failed: {e}"))?
}

#[cfg(desktop)]
#[tauri::command]
async fn ydl_fetch(
    app: tauri::AppHandle,
    url: String,
    quality: String,
    audio_only: bool,
) -> Result<YdlFile, String> {
    tauri::async_runtime::spawn_blocking(move || ydl_fetch_blocking(&app, &url, &quality, audio_only))
        .await
        .map_err(|e| format!("download task failed: {e}"))?
}

// Hands the finished download back as raw bytes; the web layer wraps it in a File.
#[cfg(desktop)]
#[tauri::command]
fn ydl_read(app: tauri::AppHandle, name: String) -> Result<tauri::ipc::Response, String> {
    let safe = PathBuf::from(&name);
    if safe.components().count() != 1 {
        return Err("that file name is not allowed".to_string());
    }
    let path = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("fetch")
        .join(safe);
    let bytes = fs::read(&path).map_err(|e| format!("could not read the download: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(mobile)]
#[tauri::command]
async fn ydl_install(_app: tauri::AppHandle) -> Result<String, String> {
    Err("link downloads are desktop only".to_string())
}

#[cfg(mobile)]
#[tauri::command]
async fn ydl_fetch(
    _app: tauri::AppHandle,
    _url: String,
    _quality: String,
    _audio_only: bool,
) -> Result<serde_json::Value, String> {
    Err("link downloads are desktop only".to_string())
}

#[cfg(mobile)]
#[tauri::command]
fn ydl_read(_app: tauri::AppHandle, _name: String) -> Result<String, String> {
    Err("link downloads are desktop only".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    cleanup_stale_updates();

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init());
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_fs::init());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_android_installer::init());
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .setup(|_app| {
            #[cfg(target_os = "windows")]
            if let Some(window) = _app.get_webview_window("main") {
                let _ = window_vibrancy::apply_mica(&window, None);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_user_data_path,
            get_app_version,
            uninstall_app,
            get_storage_root,
            set_storage_root,
            select_storage_dir,
            get_models_path,
            write_file,
            read_file,
            list_files,
            check_update,
            install_update,
            open_url,
            save_to_uri,
            ydl_install,
            ydl_fetch,
            ydl_read
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

