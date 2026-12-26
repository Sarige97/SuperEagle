//! Local source documents are independent of the embeddings and API settings.
//! Both the active and previous files can be imported as v2 JSON backups.
use serde_json::Value;
use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

const CURRENT: &str = "library.json";
const PREVIOUS: &str = "library.previous.json";
const MAX_SAFE: u64 = (1 << 53) - 1;

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "词库格式无效，未覆盖已有数据")
}

fn valid_document(doc: &Value) -> bool {
    let (Some(words), Some(edges), Some(seq)) = (
        doc["words"].as_array(),
        doc["edges"].as_array(),
        doc["seq"].as_u64(),
    ) else {
        return false;
    };
    if words.is_empty() || seq >= MAX_SAFE {
        return false;
    }
    let mut ids = HashSet::new();
    let mut names = HashSet::new();
    for word in words {
        let (Some(id), Some(name)) = (word["id"].as_u64(), word["name"].as_str()) else {
            return false;
        };
        if id >= seq
            || !ids.insert(id)
            || !names.insert(name)
            || name.trim().is_empty()
            || name.encode_utf16().count() > 40
            || !word["note"].is_string()
            || !word["pics"].is_array()
            || word.get("refs").is_some_and(|r| !r.is_array())
            || word.get("tags").is_some_and(|t| !t.is_array())
        {
            return false;
        }
    }
    let valid_pairs = |items: &[Value], size| {
        let mut seen = HashSet::new();
        items.iter().all(|entry| {
            let Some(pair) = entry.as_array() else {
                return false;
            };
            if pair.len() != size || (size == 3 && !pair[2].is_string()) {
                return false;
            }
            let (Some(a), Some(b)) = (pair[0].as_u64(), pair[1].as_u64()) else {
                return false;
            };
            a != b && ids.contains(&a) && ids.contains(&b) && seen.insert((a.min(b), a.max(b)))
        })
    };
    valid_pairs(edges, 3)
        && doc
            .get("ignored")
            .is_none_or(|v| v.as_array().is_some_and(|ignored| valid_pairs(ignored, 2)))
}

// Serialize read/check/rotate/replace across processes as well as across windows.
// The lock file has a stable identity even while a new library file is installed.
fn lock(dir: &Path) -> io::Result<File> {
    fs::create_dir_all(dir)?;
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(dir.join("library.lock"))?;
    file.lock()?;
    Ok(file)
}

struct Snapshot {
    rev: u64,
    raw: String,
    recovered: bool,
}

fn read_snapshot(path: &Path) -> io::Result<Option<Snapshot>> {
    let raw = match fs::read_to_string(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        result => result?,
    };
    let envelope: Value = serde_json::from_str(&raw).map_err(|_| invalid())?;
    let rev = envelope["rev"]
        .as_u64()
        .filter(|&r| r > 0 && r <= MAX_SAFE)
        .ok_or_else(invalid)?;
    if !valid_document(&envelope["data"]) {
        return Err(invalid());
    }
    Ok(Some(Snapshot {
        rev,
        raw,
        recovered: false,
    }))
}

fn latest(dir: &Path) -> io::Result<Option<Snapshot>> {
    let damaged = match read_snapshot(&dir.join(CURRENT)) {
        Ok(Some(current)) => return Ok(Some(current)),
        Ok(None) => false,
        Err(e) if e.kind() == io::ErrorKind::InvalidData => true,
        Err(e) => return Err(e),
    };
    match read_snapshot(&dir.join(PREVIOUS))? {
        Some(old) => Ok(Some(Snapshot {
            recovered: true,
            ..old
        })),
        None if damaged => Err(invalid()),
        None => Ok(None),
    }
}

fn load(dir: &Path, previous: bool) -> io::Result<Option<String>> {
    let _guard = lock(dir)?;
    if previous {
        return Ok(read_snapshot(&dir.join(PREVIOUS))?.map(|snap| snap.raw));
    }
    let Some(mut snap) = latest(dir)? else {
        return Ok(None);
    };
    let has_previous = !snap.recovered && dir.join(PREVIOUS).try_exists()?;
    // Append the status fields without cloning or reserializing attachments.
    snap.raw.truncate(snap.raw.trim_end().len() - 1);
    snap.raw.push_str(&format!(
        r#","hasPrevious":{},"recovered":{}}}"#,
        has_previous, snap.recovered
    ));
    Ok(Some(snap.raw))
}

fn unique_name(dir: &Path, extension: &str) -> std::path::PathBuf {
    let ticks = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    dir.join(format!(
        "library.{}.{ticks}.{extension}",
        std::process::id()
    ))
}

// Both renames are within the app data directory. Always finish and flush the
// new document before touching either copy of an existing library.
fn commit(dir: &Path, expected: u64, document: &str) -> io::Result<u64> {
    if !valid_document(&serde_json::from_str(document).map_err(|_| invalid())?) {
        return Err(invalid());
    }
    let _guard = lock(dir)?;
    let before = latest(dir)?;
    if before.as_ref().map_or(0, |s| s.rev) != expected {
        return Err(io::Error::other(
            "另一个窗口已保存新版本，请导出当前修改后重新打开",
        ));
    }
    if expected >= MAX_SAFE {
        return Err(invalid());
    }
    let rev = expected + 1;
    let current = dir.join(CURRENT);
    let staged = unique_name(dir, "tmp");
    let mut out = File::create_new(&staged)?;
    let result = (move || {
        write!(out, r#"{{"version":2,"rev":{rev},"data":"#)?;
        out.write_all(document.as_bytes())?;
        out.write_all(b"}")?;
        out.sync_all()?;
        Ok::<_, io::Error>(())
    })();
    let result = result.and_then(|_| {
        if let Some(snap) = before {
            if snap.recovered {
                if current.try_exists()? {
                    fs::rename(&current, unique_name(dir, "damaged.json"))?;
                }
            } else {
                // A hard link keeps the previous file without copying images.
                // The active file itself is only ever replaced, never mutated.
                let temp = unique_name(dir, "previous.tmp");
                if fs::hard_link(&current, &temp).is_err() {
                    let mut file = File::create_new(&temp)?;
                    if let Err(e) = file
                        .write_all(snap.raw.as_bytes())
                        .and_then(|_| file.sync_all())
                    {
                        drop(file);
                        let _ = fs::remove_file(temp);
                        return Err(e);
                    }
                }
                if let Err(e) = fs::rename(&temp, dir.join(PREVIOUS)) {
                    let _ = fs::remove_file(temp);
                    return Err(e);
                }
            }
        }
        fs::rename(&staged, &current)?;
        Ok(rev)
    });
    if result.is_err() {
        let _ = fs::remove_file(&staged);
    }
    result
}

async fn local<T: Send + 'static>(
    app: tauri::AppHandle,
    work: impl FnOnce(&Path) -> io::Result<T> + Send + 'static,
) -> Result<T, String> {
    use tauri::Manager;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || work(&dir))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_library(app: tauri::AppHandle) -> Result<Option<String>, String> {
    local(app, |dir| load(dir, false)).await
}

#[tauri::command]
pub async fn load_previous_library(app: tauri::AppHandle) -> Result<Option<String>, String> {
    local(app, |dir| load(dir, true)).await
}

#[tauri::command]
pub async fn save_library(
    app: tauri::AppHandle,
    expected: u64,
    document: String,
) -> Result<u64, String> {
    local(app, move |dir| commit(dir, expected, &document)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    struct Scratch(PathBuf);
    impl Scratch {
        fn new(label: &str) -> Self {
            let dir = unique_name(&std::env::temp_dir(), label);
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    const DOC: &str = r#"{"seq":2,"words":[{"id":0,"name":"斑马","note":"黑白","pics":[0],"refs":[{"type":"file","title":"a.bin","value":"data:application/octet-stream;base64,AAEC"}]},{"id":1,"name":"条纹","note":"","pics":[]}],"edges":[[0,1,"花纹"]]}"#;

    fn parsed(dir: &Path, previous: bool) -> Value {
        serde_json::from_str(&load(dir, previous).unwrap().unwrap()).unwrap()
    }

    #[test]
    fn revisions_and_snapshots() {
        let scratch = Scratch::new("roundtrip");
        let dir = &scratch.0;
        assert!(load(dir, false).unwrap().is_none());
        assert_eq!(commit(dir, 0, DOC).unwrap(), 1);
        assert_eq!(parsed(dir, false)["hasPrevious"], false);
        assert!(load(dir, true).unwrap().is_none());
        assert!(commit(dir, 0, DOC).is_err());
        assert!(commit(dir, 1, &DOC.replace("[0,1,", "[0,5,")).is_err());
        assert_eq!(commit(dir, 1, &DOC.replace("斑马", "白马")).unwrap(), 2);
        assert_eq!(parsed(dir, false)["hasPrevious"], true);
        assert_eq!(parsed(dir, false)["data"]["words"][0]["name"], "白马");
        assert_eq!(
            parsed(dir, true)["data"],
            serde_json::from_str::<Value>(DOC).unwrap()
        );
        assert_eq!(commit(dir, 2, DOC).unwrap(), 3);
        assert_eq!(parsed(dir, true)["rev"], 2);
    }

    #[test]
    fn invalid_main_is_preserved() {
        let scratch = Scratch::new("damaged");
        let dir = &scratch.0;
        fs::write(dir.join(CURRENT), b"{broken").unwrap();
        assert!(load(dir, false).is_err());
        assert!(commit(dir, 0, DOC).is_err());
        assert_eq!(fs::read(dir.join(CURRENT)).unwrap(), b"{broken");
        fs::write(dir.join(PREVIOUS), format!(r#"{{"rev":1,"data":{DOC}}}"#)).unwrap();
        assert_eq!(parsed(dir, false)["recovered"], true);
        assert_eq!(commit(dir, 1, DOC).unwrap(), 2);
        assert_eq!(parsed(dir, false)["recovered"], false);
        assert_eq!(parsed(dir, true)["rev"], 1);
        assert!(fs::read_dir(dir).unwrap().flatten().any(|f| f
            .file_name()
            .to_string_lossy()
            .ends_with("damaged.json")
            && fs::read(f.path()).unwrap() == b"{broken"));
    }

    #[test]
    fn simultaneous_writers_do_not_clobber() {
        let scratch = Scratch::new("race");
        let writers: Vec<_> = (0..4)
            .map(|_| {
                let dir = scratch.0.clone();
                std::thread::spawn(move || commit(&dir, 0, DOC))
            })
            .collect();
        assert_eq!(
            writers
                .into_iter()
                .map(|h| h.join().unwrap())
                .filter(Result::is_ok)
                .count(),
            1
        );
        assert_eq!(parsed(&scratch.0, false)["rev"], 1);
    }

    #[test]
    fn backup_error_keeps_current() {
        let scratch = Scratch::new("failure");
        let dir = &scratch.0;
        commit(dir, 0, DOC).unwrap();
        fs::create_dir(dir.join(PREVIOUS)).unwrap();
        let before = fs::read(dir.join(CURRENT)).unwrap();
        assert!(commit(dir, 1, &DOC.replace("斑马", "白马")).is_err());
        assert_eq!(fs::read(dir.join(CURRENT)).unwrap(), before);
        assert!(!fs::read_dir(dir)
            .unwrap()
            .flatten()
            .any(|f| f.file_name().to_string_lossy().ends_with(".tmp")));
    }
}
