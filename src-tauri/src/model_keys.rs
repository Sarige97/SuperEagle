//! Local-only model credentials. No IPC command returns the secret.
use crate::embedding::endpoint_url;
use serde::{Deserialize, Serialize};

const GO_ENDPOINTS: [&str; 3] = [
    "https://opencode.ai/inference/go/v1/models",
    "https://opencode.ai/inference/go/openai/v1/embeddings",
    "https://opencode.ai/inference/go/openai/v1/chat/completions",
];
const MAX_BLOB: usize = 5 * 512; // CRED_MAX_CREDENTIAL_BLOB_SIZE in wincred.h
const INVALID: &str = "已保存的模型凭据无效，请在设置中重新保存。";
const UNBOUND: &str = "此接口地址不在密钥授权范围内，请在设置中确认地址并重新保存密钥。";

#[derive(Copy, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Slot {
    Go,
    Custom,
}

impl Slot {
    fn parse(slot: &str) -> Result<Self, String> {
        match slot {
            "go" => Ok(Self::Go),
            "custom" => Ok(Self::Custom),
            _ => Err("未知的模型配置。".into()),
        }
    }

    // Never accept a credential target name from the webview.
    fn target(self) -> &'static str {
        match self {
            Self::Go => "com.amazingbrainstorm.desktop/model-keys/v1/go",
            Self::Custom => "com.amazingbrainstorm.desktop/model-keys/v1/custom",
        }
    }

    fn bindings(self, mut endpoints: Vec<String>) -> Result<Vec<String>, String> {
        if self == Self::Go {
            if !endpoints.is_empty() {
                return Err("OpenCode Go 仅支持预设接口地址。".into());
            }
            return Ok(GO_ENDPOINTS.map(String::from).to_vec());
        }
        if !(1..=3).contains(&endpoints.len()) {
            return Err("请为自定义密钥指定 1 至 3 个完整接口地址。".into());
        }
        for endpoint in &endpoints {
            // Use the transport's validation, but bind the original text. The
            // parser normalizes localhost, explicit default ports and paths.
            endpoint_url(endpoint)?;
        }
        endpoints.sort_unstable();
        endpoints.dedup();
        Ok(endpoints)
    }
}

// Store the secret and its destinations in one credential, independently of
// mutable application settings, library snapshots and import/export data.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct SavedKey {
    slot: Slot,
    endpoints: Vec<String>,
    key: String,
}

fn valid_key(key: &str) -> bool {
    !key.is_empty() && key.len() <= MAX_BLOB && key.bytes().all(|b| b.is_ascii_graphic())
}

fn load(slot: Slot) -> Result<Option<SavedKey>, String> {
    let Some(bytes) = vault::read(slot.target())? else {
        return Ok(None);
    };
    let saved: SavedKey = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    let valid_scope = match slot {
        Slot::Go => saved.endpoints == GO_ENDPOINTS,
        Slot::Custom => {
            (1..=3).contains(&saved.endpoints.len())
                && saved.endpoints.iter().all(|e| endpoint_url(e).is_ok())
        }
    };
    if saved.slot != slot || !valid_key(&saved.key) || !valid_scope {
        return Err(INVALID.into());
    }
    Ok(Some(saved))
}

/// Only call for an explicit save or removal. A blank form on startup or a
/// change of endpoints must never trigger this command automatically.
#[tauri::command]
pub fn save_model_key(
    slot: String,
    api_key: String,
    endpoints: Vec<String>,
) -> Result<bool, String> {
    let slot = Slot::parse(&slot)?;
    if api_key.is_empty() {
        vault::delete(slot.target())?;
        return Ok(false);
    }
    if !valid_key(&api_key) {
        return Err("请检查 API 密钥格式和长度。".into());
    }
    let saved = SavedKey {
        slot,
        endpoints: slot.bindings(endpoints)?,
        key: api_key,
    };
    let mut bytes = serde_json::to_vec(&saved).map_err(|_| "无法生成模型凭据。")?;
    if bytes.len() > MAX_BLOB {
        return Err("密钥和接口地址的总长度超过 Windows 凭据容量。".into());
    }
    // CredWrite replaces the credential in a single call. Do not delete the
    // previous credential before validating and writing its replacement.
    vault::write(slot.target(), &mut bytes)?;
    Ok(true)
}

#[tauri::command]
pub fn model_key_status(slot: String, endpoints: Vec<String>) -> Result<bool, String> {
    let slot = Slot::parse(&slot)?;
    if slot == Slot::Custom && endpoints.is_empty() {
        return Ok(false);
    }
    let requested = slot.bindings(endpoints)?;
    Ok(load(slot)?.is_some_and(|saved| saved.endpoints == requested))
}

/// Native request code only. Deliberately never registered as a command.
pub fn for_request(slot: &str, endpoint: &str) -> Result<String, String> {
    let slot = Slot::parse(slot)?;
    if slot == Slot::Go && !GO_ENDPOINTS.contains(&endpoint) {
        return Err(UNBOUND.into());
    }
    endpoint_url(endpoint)?;
    let Some(saved) = load(slot)? else {
        return Ok(String::new());
    };
    if !saved.endpoints.iter().any(|e| e == endpoint) {
        return Err(UNBOUND.into());
    }
    Ok(saved.key)
}

#[cfg(not(test))]
use windows_vault as vault;

mod windows_vault {
    use super::{INVALID, MAX_BLOB};
    use std::{ffi::c_void, io, ptr::null_mut};

    const GENERIC: u32 = 1;
    const PERSIST_LOCAL_MACHINE: u32 = 2;
    const NOT_FOUND: i32 = 1168;

    #[repr(C)]
    struct CredentialW {
        flags: u32,
        kind: u32,
        target_name: *mut u16,
        comment: *mut u16,
        last_written: [u32; 2], // FILETIME
        blob_size: u32,
        blob: *mut u8,
        persist: u32,
        attribute_count: u32,
        attributes: *mut c_void,
        target_alias: *mut u16,
        user_name: *mut u16,
    }

    #[link(name = "advapi32")]
    extern "system" {
        fn CredReadW(target: *const u16, kind: u32, flags: u32, out: *mut *mut CredentialW) -> i32;
        fn CredWriteW(credential: *const CredentialW, flags: u32) -> i32;
        fn CredDeleteW(target: *const u16, kind: u32, flags: u32) -> i32;
        fn CredFree(buffer: *mut c_void);
    }

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    pub(super) fn read(target: &str) -> Result<Option<Vec<u8>>, String> {
        let name = wide(target);
        let mut result = null_mut();
        // SAFETY: name is NUL-terminated, result is a writable out-pointer.
        if unsafe { CredReadW(name.as_ptr(), GENERIC, 0, &mut result) } == 0 {
            return if io::Error::last_os_error().raw_os_error() == Some(NOT_FOUND) {
                Ok(None)
            } else {
                Err("无法读取 Windows 凭据管理器中的模型密钥。".into())
            };
        }
        if result.is_null() {
            return Err(INVALID.into());
        }
        // SAFETY: CredReadW returned a single owned allocation. Copy just its
        // bounded binary payload and release it once on both outcomes.
        unsafe {
            let row = &*result;
            let len = row.blob_size as usize;
            let data = if row.kind == GENERIC
                && row.persist == PERSIST_LOCAL_MACHINE
                && !row.blob.is_null()
                && (1..=MAX_BLOB).contains(&len)
            {
                Ok(Some(std::slice::from_raw_parts(row.blob, len).to_vec()))
            } else {
                Err(INVALID.into())
            };
            CredFree(result.cast());
            data
        }
    }

    pub(super) fn write(target: &str, bytes: &mut [u8]) -> Result<(), String> {
        let mut name = wide(target);
        let mut label = wide("SuperEagle");
        let row = CredentialW {
            flags: 0,
            kind: GENERIC,
            target_name: name.as_mut_ptr(),
            comment: null_mut(),
            last_written: [0; 2],
            blob_size: bytes.len() as u32,
            blob: bytes.as_mut_ptr(),
            persist: PERSIST_LOCAL_MACHINE,
            attribute_count: 0,
            attributes: null_mut(),
            target_alias: null_mut(),
            user_name: label.as_mut_ptr(),
        };
        // SAFETY: both UTF-16 buffers and the bounded blob remain live until
        // this synchronous call returns. The blob is opaque for generic keys.
        if unsafe { CredWriteW(&row, 0) } == 0 {
            return Err("无法将模型密钥保存到 Windows 凭据管理器。".into());
        }
        Ok(())
    }

    pub(super) fn delete(target: &str) -> Result<(), String> {
        let name = wide(target);
        // SAFETY: name is a fixed application target, NUL-terminated.
        if unsafe { CredDeleteW(name.as_ptr(), GENERIC, 0) } == 0
            && io::Error::last_os_error().raw_os_error() != Some(NOT_FOUND)
        {
            return Err("无法从 Windows 凭据管理器删除模型密钥。".into());
        }
        Ok(())
    }

    #[cfg(all(test, windows))]
    #[test]
    fn isolated_windows_credential_round_trip() {
        use std::collections::hash_map::RandomState;
        use std::hash::BuildHasher;
        use std::time::{SystemTime, UNIX_EPOCH};

        // Generate a new test-only name. Never query a production slot, list
        // accounts, or write a target that already exists.
        let pid = std::process::id();
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let random = RandomState::new().hash_one((pid, stamp));
        let target = format!("com.amazingbrainstorm.desktop/test-only/{pid}/{stamp}-{random:016x}");
        assert!(read(&target).unwrap().is_none());

        struct Cleanup<'a>(&'a str);
        impl Drop for Cleanup<'_> {
            fn drop(&mut self) {
                // On a failed assertion, still remove the newly created
                // synthetic record during unwinding.
                let _ = delete(self.0);
            }
        }
        let mut synthetic = b"SuperEagle\0synthetic-test-only".to_vec();
        write(&target, &mut synthetic).unwrap();
        let cleanup = Cleanup(&target);
        assert_eq!(read(&target).unwrap(), Some(synthetic));
        drop(cleanup);
        assert!(read(&target).unwrap().is_none());
    }
}

// All slot and command tests use memory. Only the explicit Windows round-trip
// test above uses the native API, with a unique disposable test target.
#[cfg(test)]
mod vault {
    use std::{cell::RefCell, collections::HashMap};

    thread_local! {
        static MEMORY: RefCell<HashMap<String, Vec<u8>>> = RefCell::new(HashMap::new());
    }
    pub(super) fn read(target: &str) -> Result<Option<Vec<u8>>, String> {
        Ok(MEMORY.with(|db| db.borrow().get(target).cloned()))
    }
    pub(super) fn write(target: &str, bytes: &mut [u8]) -> Result<(), String> {
        MEMORY.with(|db| db.borrow_mut().insert(target.to_owned(), bytes.to_vec()));
        Ok(())
    }
    pub(super) fn delete(target: &str) -> Result<(), String> {
        MEMORY.with(|db| db.borrow_mut().remove(target));
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const LOCAL: &str = "http://localhost:8080/v1/models";
    const CUSTOM: &str = "https://example.invalid/v1/embeddings";

    #[test]
    fn one_go_key_for_only_three_destinations() {
        assert!(for_request("go", GO_ENDPOINTS[0]).unwrap().is_empty());
        assert!(save_model_key("go".into(), "synthetic".into(), vec![]).unwrap());
        assert!(model_key_status("go".into(), vec![]).unwrap());
        for address in GO_ENDPOINTS {
            assert_eq!(for_request("go", address).unwrap(), "synthetic");
        }
        for address in [
            LOCAL,
            CUSTOM,
            "https://opencode.ai/inference/go/v1/models/",
            "https://opencode.ai:443/inference/go/v1/models",
            "https://opencode.ai.invalid/inference/go/v1/models",
            "https://opencode.ai/inference/go/v1/./models",
        ] {
            assert_eq!(for_request("go", address).unwrap_err(), UNBOUND);
        }
        assert!(save_model_key("go".into(), "fake".into(), vec![CUSTOM.into()]).is_err());
        assert!(for_request("custom", GO_ENDPOINTS[0]).unwrap().is_empty());
    }

    #[test]
    fn custom_requires_exact_addresses_and_explicit_changes() {
        let scope = vec![LOCAL.into(), CUSTOM.into()];
        assert!(save_model_key("custom".into(), "fake".into(), scope.clone()).unwrap());
        assert!(model_key_status("custom".into(), vec![CUSTOM.into(), LOCAL.into()]).unwrap());
        assert!(!model_key_status("custom".into(), vec![]).unwrap());
        assert!(!model_key_status("custom".into(), vec![CUSTOM.into()]).unwrap());
        for address in [
            "http://127.0.0.1:8080/v1/models",
            "https://example.invalid/v1/models",
            "https://example.invalid:443/v1/embeddings",
            GO_ENDPOINTS[0],
        ] {
            assert_eq!(for_request("custom", address).unwrap_err(), UNBOUND);
        }
        for address in scope {
            assert_eq!(for_request("custom", &address).unwrap(), "fake");
        }
        assert!(save_model_key("custom".into(), "next".into(), vec![LOCAL.into()]).unwrap());
        assert_eq!(for_request("custom", LOCAL).unwrap(), "next");
        assert_eq!(for_request("custom", CUSTOM).unwrap_err(), UNBOUND);
        assert!(save_model_key("go".into(), "go-fake".into(), vec![]).unwrap());
        for _ in 0..2 {
            assert!(!save_model_key("custom".into(), String::new(), vec![]).unwrap());
        }
        assert!(for_request("custom", LOCAL).unwrap().is_empty());
        assert_eq!(for_request("go", GO_ENDPOINTS[0]).unwrap(), "go-fake");
    }

    #[test]
    fn bad_writes_do_not_erase_or_expose_an_existing_secret() {
        let save =
            |key: &str, endpoints| save_model_key("custom".into(), key.to_owned(), endpoints);
        assert!(save("original", vec![CUSTOM.into()]).unwrap());
        for endpoints in [
            vec![],
            vec![CUSTOM.into(); 4],
            vec!["".into()],
            vec!["http://example.invalid/v1".into()],
            vec!["https://user:pass@example.invalid/v1".into()],
            vec!["https://example.invalid/v1?key=secret".into()],
            vec!["https://example.invalid/v1#section".into()],
        ] {
            assert!(!save("secret", endpoints).unwrap_err().contains("secret"));
        }
        for key in [" ", "secret\r\nbad", &"x".repeat(MAX_BLOB)] {
            assert!(save(key, vec![LOCAL.into()]).is_err());
        }
        assert_eq!(for_request("custom", CUSTOM).unwrap(), "original");
        assert!(save_model_key("other".into(), String::new(), vec![]).is_err());
        assert!(for_request("go\0", GO_ENDPOINTS[0]).is_err());
        vault::write(Slot::Custom.target(), &mut b"bad-secret".to_vec()).unwrap();
        assert_eq!(for_request("custom", CUSTOM).unwrap_err(), INVALID);
    }
}
