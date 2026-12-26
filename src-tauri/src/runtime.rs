//! Use system WebView2 first, with an optional app-local fixed runtime.
//! Windows 10 needs two RX grants on the runtime folder for AppContainer.
//! https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution
use std::{
    fs,
    os::windows::{fs::MetadataExt, process::CommandExt},
    path::Path,
    process::Command,
};

#[link(name = "ntdll")]
extern "system" {
    fn RtlGetVersion(info: *mut Version) -> i32;
}

#[repr(C)]
struct Version {
    size: u32,
    major: u32,
    minor: u32,
    build: u32,
    platform: u32,
    service_pack: [u16; 128],
}

fn windows_10() -> bool {
    let mut info = Version {
        size: std::mem::size_of::<Version>() as u32,
        major: 0,
        minor: 0,
        build: 0,
        platform: 0,
        service_pack: [0; 128],
    };
    let status = unsafe { RtlGetVersion(&mut info) };
    status == 0 && info.major == 10 && info.build < 22000
}

#[link(name = "kernel32")]
extern "system" {
    fn GetSystemDirectoryW(buffer: *mut u16, size: u32) -> u32;
    fn GetDriveTypeW(root: *const u16) -> u32;
}

fn local_folder(root: &Path) -> bool {
    let Some(drive) = root.ancestors().last().and_then(Path::to_str) else {
        return false;
    };
    if drive.len() != 3 || !drive.ends_with(":\\") {
        return false;
    }
    let ty = unsafe { GetDriveTypeW(super::wide(drive).as_ptr()) };
    matches!(ty, 2 | 3) && root.ancestors().all(not_a_link)
}

fn not_a_link(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|info| info.file_attributes() & 0x400 == 0)
}

fn check_tree(path: &Path) -> std::io::Result<()> {
    for entry in fs::read_dir(path)? {
        let entry = entry?;
        if !not_a_link(&entry.path()) {
            return Err(std::io::Error::other("运行库内含链接，已拒绝修改。"));
        }
        if entry.file_type()?.is_dir() {
            check_tree(&entry.path())?;
        }
    }
    Ok(())
}

#[link(name = "advapi32")]
extern "system" {
    fn GetFileSecurityW(
        path: *const u16,
        info: u32,
        desc: *mut u32,
        len: u32,
        needed: *mut u32,
    ) -> i32;
    fn ConvertSecurityDescriptorToStringSecurityDescriptorW(
        desc: *const u32,
        revision: u32,
        info: u32,
        text: *mut *mut u16,
        len: *mut u32,
    ) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn LocalFree(mem: *mut u16) -> *mut u16;
}

fn has_access(path: &Path) -> bool {
    use std::os::windows::ffi::OsStrExt;
    const DACL: u32 = 4;
    let name: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut size = 0u32;
    let mut desc = vec![0u32; 32768];
    let mut text = std::ptr::null_mut();
    // Request only the DACL, and copy the returned UTF-16 string before LocalFree.
    let sddl = unsafe {
        if GetFileSecurityW(
            name.as_ptr(),
            DACL,
            desc.as_mut_ptr(),
            (desc.len() * 4) as u32,
            &mut size,
        ) == 0
            || ConvertSecurityDescriptorToStringSecurityDescriptorW(
                desc.as_ptr(),
                1,
                DACL,
                &mut text,
                &mut size,
            ) == 0
            || text.is_null()
        {
            return false;
        }
        let s = String::from_utf16_lossy(std::slice::from_raw_parts(text, size as usize));
        LocalFree(text);
        s
    };
    let mut app = false;
    let mut restricted = false;
    for ace in sddl.split('(').skip(1) {
        let fields: Vec<_> = ace.split(')').next().unwrap_or("").split(';').collect();
        if fields.len() != 6
            || fields[0] != "A"
            || !fields[1].contains("OI")
            || !fields[1].contains("CI")
        {
            continue;
        }
        let mask = u32::from_str_radix(fields[2].trim_start_matches("0x"), 16).unwrap_or(0);
        if mask & 0x1200a9 != 0x1200a9 && fields[2] != "FA" {
            continue;
        }
        app |= matches!(fields[5], "AC" | "S-1-15-2-1");
        restricted |= fields[5] == "S-1-15-2-2";
    }
    app && restricted
}

fn win10_access(root: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStringExt;
    let mut buffer = [0u16; 512];
    let size = unsafe { GetSystemDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    if size == 0 || size >= buffer.len() {
        return Err("无法定位 Windows 系统目录。".into());
    }
    let sys = std::ffi::OsString::from_wide(&buffer[..size]);
    let tool = Path::new(&sys).join("icacls.exe");
    if has_access(root) {
        return Ok(());
    }
    check_tree(root).map_err(|e| e.to_string())?;
    let question = format!(
        "Windows 10 需要允许应用容器读取和运行随包附带的 WebView2。\n\n仅对以下文件夹和其中的运行库文件授予读取、执行权限，不授予写入权限。\n{}\n\n是否允许？",
        root.display()
    );
    let answer = unsafe {
        super::MessageBoxW(
            0,
            super::wide(&question).as_ptr(),
            super::wide("SuperEagle").as_ptr(),
            0x24 | 0x100,
        )
    };
    if answer != 6 {
        return Err("未更改权限。可使用系统 WebView2，或再次启动时允许读取随包运行库。".into());
    }
    if !local_folder(root) || check_tree(root).is_err() {
        return Err("运行库目录不安全。请将完整离线包重新解压到本地文件夹。".into());
    }
    let status = Command::new(tool)
        .arg(root)
        .args([
            "/grant",
            "*S-1-15-2-1:(OI)(CI)(RX)",
            "*S-1-15-2-2:(OI)(CI)(RX)",
            "/L",
        ])
        .creation_flags(0x08000000)
        .output();
    if !status.is_ok_and(|r| r.status.success()) {
        return Err("无法设置运行库读取权限，请将程序完整解压到你拥有的本地文件夹。".into());
    }
    Ok(())
}

pub fn prepare() -> Result<(), String> {
    let installed = tauri::webview_version().is_ok_and(|s| !s.is_empty());
    let test_fixed = std::env::args_os().any(|arg| arg == "--fixed-webview");
    if installed && !test_fixed {
        return Ok(());
    }
    let root = std::env::current_exe()
        .map_err(|_| "无法读取程序路径。")?
        .parent()
        .ok_or("无法找到程序所在目录。")?
        .join("WebView2Runtime");
    let exe = root.join("msedgewebview2.exe");
    if !exe.is_file() {
        return Err(
            "未找到 WebView2。请解压完整离线包，并保留与程序同目录的 WebView2Runtime 文件夹。"
                .into(),
        );
    }
    if !local_folder(&root) || !not_a_link(&exe) {
        return Err("请先将完整离线包解压到本地磁盘，路径中不要使用链接。".into());
    }
    if !installed && windows_10() {
        win10_access(&root)?;
    }
    std::env::set_var("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER", &root);
    Ok(())
}
