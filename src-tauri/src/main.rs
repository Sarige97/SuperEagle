#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod embedding;
mod library_store;
mod model_keys;
mod runtime;

use base64::Engine;
use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
};
use tauri::{webview::NewWindowResponse, Manager, WebviewUrl, WebviewWindowBuilder};

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

#[link(name = "shell32")]
extern "system" {
    fn ShellExecuteW(
        window: isize,
        operation: *const u16,
        file: *const u16,
        parameters: *const u16,
        directory: *const u16,
        show: i32,
    ) -> isize;
}

#[link(name = "user32")]
extern "system" {
    fn MessageBoxW(parent: isize, text: *const u16, title: *const u16, flags: u32) -> i32;
}

fn alert(error: &str) {
    unsafe {
        MessageBoxW(0, wide(error).as_ptr(), wide("SuperEagle").as_ptr(), 0x10);
    }
}

fn reference_url(text: &str) -> Result<url::Url, String> {
    let invalid = || "请使用有效的 HTTP 或 HTTPS 网址。".to_string();
    if text.len() > 8192 || text.chars().any(|c| c.is_control() || c == '\\') {
        return Err(invalid());
    }
    let url = url::Url::parse(text).map_err(|_| invalid())?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(invalid());
    }
    Ok(url)
}

#[tauri::command]
fn open_reference(url: String) -> Result<(), String> {
    let safe = reference_url(&url)?;
    // Pass only a parsed URL to Windows. No shell command, interpolation or path access.
    let result = unsafe {
        ShellExecuteW(
            0,
            wide("open").as_ptr(),
            wide(safe.as_str()).as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1,
        )
    };
    if result <= 32 {
        return Err("Windows 未能打开默认浏览器。".into());
    }
    Ok(())
}

fn valid_filename(name: &str) -> bool {
    let base = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    let reserved = matches!(
        base.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || ["COM", "LPT"].iter().any(|prefix| {
        base.strip_prefix(prefix)
            .is_some_and(|n| n.chars().count() == 1 && "0123456789¹²³".contains(n))
    });
    !name.is_empty()
        && name.encode_utf16().count() <= 240
        && !name.ends_with(['.', ' '])
        && !reserved
        && !name.chars().any(|c| {
            c.is_control()
                || r#"\/:*?"<>|"#.contains(c)
                || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}

fn download_to(folder: &Path, filename: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    if !valid_filename(filename) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "文件名无效，请重命名后导出。",
        ));
    }
    fs::create_dir_all(folder)?;
    // Reject junctions or symlinks replacing the application-specific subdirectory.
    if fs::symlink_metadata(folder)?.file_attributes() & 0x400 != 0 {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "下载子目录不能为符号链接。",
        ));
    }
    let name = Path::new(filename);
    let stem = name.file_stem().unwrap_or_default().to_string_lossy();
    let ext = name
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    for n in 0..10000 {
        let dest = if n == 0 {
            folder.join(filename)
        } else {
            folder.join(format!("{stem} ({n}){ext}"))
        };
        let mut handle = match OpenOptions::new().write(true).create_new(true).open(&dest) {
            Ok(f) => f,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        };
        if let Err(e) = handle.write_all(bytes).and_then(|_| handle.sync_all()) {
            drop(handle);
            let _ = fs::remove_file(&dest);
            return Err(e);
        }
        return Ok(dest);
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "同名文件太多，请更换文件名。",
    ))
}

#[tauri::command]
async fn save_download(
    app: tauri::AppHandle,
    filename: String,
    content: String,
) -> Result<String, String> {
    let folder = app
        .path()
        .download_dir()
        .map_err(|_| "无法定位系统下载目录。")?
        .join("SuperEagle");
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(content)
            .map_err(|_| "文件编码无效。".to_string())?;
        download_to(&folder, &filename, &bytes)
            .map(|p| p.to_string_lossy().to_string())
            .map_err(|e| format!("无法保存文件。{e}"))
    })
    .await
    .map_err(|_| "导出任务被中断。".to_string())?
}

fn local_page(url: &url::Url) -> bool {
    matches!(
        (url.scheme(), url.host_str()),
        ("http" | "https", Some("tauri.localhost")) | ("tauri", Some("localhost"))
    ) && url.port().is_none()
}

fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            library_store::load_library,
            library_store::load_previous_library,
            library_store::save_library,
            embedding::run_embeddings,
            model_keys::model_key_status,
            model_keys::save_model_key,
            embedding::list_models,
            embedding::propose_links,
            open_reference,
            save_download,
        ])
        .setup(|app| {
            let (w, h) = app
                .primary_monitor()?
                .map(|m| {
                    let area = m.work_area().size;
                    (
                        area.width as f64 / m.scale_factor(),
                        area.height as f64 / m.scale_factor(),
                    )
                })
                .unwrap_or((1440., 900.));
            let width = (w - 42.).clamp(720., 1440.);
            let height = (h - 64.).clamp(480., 900.);
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("SuperEagle")
                .inner_size(width, height)
                .min_inner_size(width.min(960.), height.min(620.))
                .center()
                .theme(Some(tauri::Theme::Dark))
                .background_color(tauri::window::Color(40, 42, 48, 255))
                .on_navigation(local_page)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .disable_drag_drop_handler()
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
}

fn main() {
    if let Err(msg) = runtime::prepare() {
        alert(&msg);
        return;
    }
    if let Err(error) = run() {
        alert(&format!("启动失败，请检查是否完整解压程序。\n{error}"));
    }
}

#[cfg(test)]
mod shell_tests {
    use super::*;

    #[test]
    fn references_reject_local_files_and_custom_protocols() {
        for unsafe_url in [
            "file:///C:/tmp",
            "javascript:alert(1)",
            "https://someone@example.com",
            "http://evil\\path",
            "http://a.com/\n",
            "x-test://app/",
        ] {
            assert!(reference_url(unsafe_url).is_err());
        }
        assert!(reference_url("https://example.org/词条?q=1").is_ok());
        assert!(!local_page(
            &url::Url::parse("https://tauri.localhost.example").unwrap()
        ));
    }

    #[test]
    fn download_is_confined_and_does_not_overwrite() {
        for s in [
            "", "..", "a.", "x ", "a/b", "a\\b", "c:abc", "NUL.txt", "COM1", "aux", "a:b", "a|b",
        ] {
            assert!(!valid_filename(s), "{s}");
        }
        let folder =
            std::env::temp_dir().join(format!("supereagle-download-test-{}", std::process::id()));
        let a = download_to(&folder, "资料.txt", b"first").unwrap();
        let b = download_to(&folder, "资料.txt", b"second").unwrap();
        assert_ne!(a, b);
        assert_eq!(fs::read(&a).unwrap(), b"first");
        assert_eq!(fs::read(&b).unwrap(), b"second");
        fs::remove_file(a).unwrap();
        fs::remove_file(b).unwrap();
        fs::remove_dir(folder).unwrap();
    }
}
