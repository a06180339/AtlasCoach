use serde_json::{json, Map, Value};
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

static PLANNER_LOCK: Mutex<()> = Mutex::new(());
const INVALID_REQUEST: &str = "invalid planner request";
const INVALID_STATE: &str = "invalid saved planner";
const NOT_FOUND: &str = "planner item not found";

pub fn planner(payload: Option<Value>) -> Result<Value, String> {
    let path = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA is missing")?)
        .join("AtlasCoach")
        .join("planner.json");
    planner_at(&path, payload)
}

fn planner_at(path: &Path, payload: Option<Value>) -> Result<Value, String> {
    let _guard = PLANNER_LOCK.lock().map_err(|_| "planner lock poisoned")?;
    let data: Value = match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|error| format!("Could not parse planner ({error})"))?,
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            json!({"rev": 0, "items": [], "prefs": {}})
        }
        Err(error) => return Err(format!("Could not read planner ({error})")),
    };
    let Some(payload) = payload else {
        return Ok(data);
    };
    let request = payload.as_object().ok_or("conflict")?;
    let Value::Object(mut data) = data else {
        return Err(INVALID_STATE.into());
    };
    let revision = data
        .get("rev")
        .and_then(Value::as_u64)
        .ok_or(INVALID_STATE)?;
    if !request
        .get("rev")
        .is_some_and(|value| matches_revision(value, revision))
    {
        return Err("conflict".into());
    }

    match string(request, "action", 150)? {
        "prefs" => {
            let prefs = data
                .get_mut("prefs")
                .and_then(Value::as_object_mut)
                .ok_or(INVALID_STATE)?;
            for key in ["lang", "theme", "zone", "region", "compact", "goal"] {
                if request.contains_key(key) {
                    prefs.insert(key.to_owned(), string(request, key, 150)?.into());
                }
            }
        }
        "add" => items(&mut data)?.insert(0, new_item(request)?),
        action => update_item(items(&mut data)?, request, action)?,
    }

    data.insert(
        "rev".into(),
        revision.checked_add(1).ok_or(INVALID_STATE)?.into(),
    );
    let data = Value::Object(data);
    write_atomic(path, &data).map_err(|error| format!("Could not save planner ({error})"))?;
    Ok(data)
}

fn matches_revision(value: &Value, revision: u64) -> bool {
    // The Python endpoint also compares numeric JSON revisions to booleans and floats.
    if let Some(value) = value.as_bool() {
        return u64::from(value) == revision;
    }
    if let Some(value) = value.as_u64() {
        return value == revision;
    }
    value.as_f64().is_some_and(|value| {
        value >= 0.0 && value < u64::MAX as f64 && value.fract() == 0.0 && value as u64 == revision
    })
}

fn items(data: &mut Map<String, Value>) -> Result<&mut Vec<Value>, &'static str> {
    data.get_mut("items")
        .and_then(Value::as_array_mut)
        .ok_or(INVALID_STATE)
}

fn string<'a>(
    request: &'a Map<String, Value>,
    key: &str,
    limit: usize,
) -> Result<&'a str, &'static str> {
    let Some(value) = request.get(key) else {
        return Ok("");
    };
    let value = value.as_str().ok_or(INVALID_REQUEST)?;
    if value.chars().count() > limit {
        return Err(INVALID_REQUEST);
    }
    Ok(value.trim_matches(|c: char| c.is_whitespace() || matches!(c, '\u{001c}'..='\u{001f}')))
}

fn integer(
    request: &Map<String, Value>,
    key: &str,
    min: u64,
    max: u64,
) -> Result<u64, &'static str> {
    request
        .get(key)
        .and_then(Value::as_u64)
        .filter(|value| (min..=max).contains(value))
        .ok_or(INVALID_REQUEST)
}

fn unix_time() -> Result<u64, String> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .map_err(|error| format!("Could not read system clock ({error})"))
}

fn new_item(request: &Map<String, Value>) -> Result<Value, String> {
    let kind = string(request, "kind", 150)?;
    let title = string(request, "title", 150)?;
    if !matches!(kind, "session" | "slot" | "contest" | "focus") || title.is_empty() {
        return Err(INVALID_REQUEST.into());
    }
    let minutes = integer(request, "minutes", 1, 1440)?;
    let start = integer(request, "start", 0, 4_102_444_800)?;
    let created = unix_time()?;
    let note = string(request, "note", 2000)?;
    let id = random_id().map_err(|error| format!("Could not create planner ID ({error})"))?;
    let mut item = json!({
        "id": id, "title": title, "kind": kind, "minutes": minutes, "start": start,
        "created": created, "status": "planned", "note": note
    });
    if kind == "session" {
        item["problem"] = string(request, "problem", 512)?.into();
        item["project"] = string(request, "project", 80)?.into();
    }
    if kind == "slot" {
        item["day"] = integer(request, "day", 0, 6)?.into();
        item["clock"] = integer(request, "clock", 0, 1439)?.into();
    }
    if kind == "focus" {
        item["status"] = "done".into();
        item["ended"] = unix_time()?.into();
    }
    Ok(item)
}

fn update_item(
    items: &mut Vec<Value>,
    request: &Map<String, Value>,
    action: &str,
) -> Result<(), String> {
    if items.is_empty() {
        return Err(NOT_FOUND.into());
    }
    let id = string(request, "id", 150)?;
    let index = items
        .iter()
        .position(|item| item.get("id").and_then(Value::as_str) == Some(id))
        .ok_or(NOT_FOUND)?;
    let item = &mut items[index];
    match action {
        "delete" => {
            items.remove(index);
        }
        "planned" => item["status"] = "planned".into(),
        "active" => {
            item["status"] = "active".into();
            item["started"] = unix_time()?.into();
        }
        "done" => {
            item["status"] = "done".into();
            item["ended"] = unix_time()?.into();
            item["assistance"] = string(request, "assistance", 150)?.into();
            item["note"] = string(request, "note", 2000)?.into();
        }
        _ => return Err(INVALID_REQUEST.into()),
    }
    Ok(())
}

fn write_atomic(path: &Path, data: &Value) -> io::Result<()> {
    let directory = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    fs::create_dir_all(directory)?;
    let temporary = directory.join(format!(".planner-{}.tmp", random_id()?));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary)?;
    let write = (|| {
        serde_json::to_writer(&mut file, data)?;
        file.flush()?;
        file.sync_all()
    })();
    drop(file);
    // Windows rename uses MoveFileExW with MOVEFILE_REPLACE_EXISTING.
    let result = write.and_then(|()| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

fn random_id() -> io::Result<String> {
    use std::fmt::Write as _;

    let mut bytes = [0; 16];
    random_bytes(&mut bytes)?;
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let mut id = String::with_capacity(32);
    for byte in bytes {
        write!(&mut id, "{byte:02x}").expect("writing to a String is infallible");
    }
    Ok(id)
}

#[cfg(windows)]
fn random_bytes(bytes: &mut [u8; 16]) -> io::Result<()> {
    use std::ffi::c_void;

    #[link(name = "bcrypt")]
    extern "system" {
        fn BCryptGenRandom(algorithm: *mut c_void, buffer: *mut u8, size: u32, flags: u32) -> i32;
    }

    const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 0x0000_0002;
    // The RNG accepts a null handle with this flag, and the buffer is valid for size bytes.
    let status = unsafe {
        BCryptGenRandom(
            std::ptr::null_mut(),
            bytes.as_mut_ptr(),
            bytes.len() as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    if status < 0 {
        return Err(io::Error::other(format!(
            "BCryptGenRandom failed ({status:#x})"
        )));
    }
    Ok(())
}

#[cfg(not(windows))]
fn random_bytes(bytes: &mut [u8; 16]) -> io::Result<()> {
    use std::io::Read;
    fs::File::open("/dev/urandom")?.read_exact(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Sandbox(PathBuf);

    impl Sandbox {
        fn new() -> Self {
            let path =
                std::env::temp_dir().join(format!("atlas-planner-test-{}", random_id().unwrap()));
            fs::create_dir(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> PathBuf {
            self.0.join("planner.json")
        }

        fn update(&self, request: Value) -> Result<Value, String> {
            planner_at(&self.path(), Some(request))
        }
    }

    impl Drop for Sandbox {
        fn drop(&mut self) {
            if let Ok(files) = fs::read_dir(&self.0) {
                for file in files.flatten() {
                    let _ = fs::remove_file(file.path());
                }
            }
            let _ = fs::remove_dir(&self.0);
        }
    }

    #[test]
    fn reads_absent_and_legacy_state_and_preserves_existing_keys() {
        let sandbox = Sandbox::new();
        let path = sandbox.path();
        assert_eq!(
            planner_at(&path, None).unwrap(),
            json!({"rev": 0, "items": [], "prefs": {}})
        );
        assert!(!path.exists());

        let original = json!({
            "rev": 4,
            "items": [{"id": "legacy", "kind": "session", "title": "练习", "extra": ["keep"]}],
            "prefs": {"legacy": true},
            "extra": 1
        });
        fs::write(&path, serde_json::to_vec(&original).unwrap()).unwrap();
        assert_eq!(planner_at(&path, None).unwrap(), original);
        let result = sandbox
            .update(json!({"rev": 4, "action": "prefs", "lang": " en ", "unknown": 10}))
            .unwrap();
        assert_eq!(
            result,
            json!({
                "rev": 5, "items": original["items"], "prefs": {"legacy": true, "lang": "en"}, "extra": 1
            })
        );
        assert_eq!(planner_at(&path, None).unwrap(), result);
        assert_eq!(fs::read_dir(&sandbox.0).unwrap().count(), 1);
    }

    #[test]
    fn adds_slot_and_focus_and_preserves_fields_through_status_updates() {
        let sandbox = Sandbox::new();
        let added = sandbox
            .update(json!({
                "rev": 0, "action": "add", "kind": "slot", "title": " 周练 ",
                "minutes": 45, "start": 0, "day": 6, "clock": 1439
            }))
            .unwrap();
        let slot = &added["items"][0];
        let id = slot["id"].as_str().unwrap();
        assert_eq!(id.len(), 32);
        assert_eq!(id.as_bytes()[12], b'4');
        assert_eq!(slot["title"], "周练");
        assert_eq!(slot["clock"], 1439);
        assert_eq!(slot["note"], "");

        let added = sandbox
            .update(json!({
                "rev": 1, "action": "add", "kind": "focus", "title": "Focus",
                "minutes": 1, "start": 4_102_444_800_u64
            }))
            .unwrap();
        assert_eq!(added["items"][0]["status"], "done");
        assert!(added["items"][0]["ended"].as_u64().is_some());
        assert_eq!(added["items"][1]["id"], id);

        let active = sandbox
            .update(json!({"rev": 2, "action": "active", "id": id}))
            .unwrap();
        let done = sandbox
            .update(json!({
                "rev": 3, "action": "done", "id": id, "note": " notes ", "assistance": " solo "
            }))
            .unwrap();
        let planned = sandbox
            .update(json!({"rev": 4, "action": "planned", "id": id}))
            .unwrap();
        let slot = &planned["items"][1];
        assert_eq!(slot["status"], "planned");
        assert_eq!(slot["started"], active["items"][1]["started"]);
        assert_eq!(slot["ended"], done["items"][1]["ended"]);
        assert_eq!(slot["assistance"], "solo");
        assert_eq!(slot["note"], "notes");
        let deleted = sandbox
            .update(json!({"rev": 5, "action": "delete", "id": id}))
            .unwrap();
        assert_eq!(deleted["items"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn rejects_invalid_changes_and_serializes_same_revision_writes() {
        let sandbox = Sandbox::new();
        let invalid = sandbox.update(json!({
            "rev": 0, "action": "add", "kind": "session", "title": "Example",
            "minutes": 1.0, "start": 0
        }));
        assert_eq!(invalid.unwrap_err(), INVALID_REQUEST);
        assert!(!sandbox.path().exists());
        let request = json!({"rev": 0, "action": "prefs", "lang": "en"});
        let other_path = sandbox.path();
        let other_request = request.clone();
        let other = std::thread::spawn(move || planner_at(&other_path, Some(other_request)));
        let outcomes = [sandbox.update(request), other.join().unwrap()];
        assert_eq!(outcomes.iter().filter(|result| result.is_ok()).count(), 1);
        assert!(outcomes.contains(&Err("conflict".into())));
        assert_eq!(planner_at(&sandbox.path(), None).unwrap()["rev"], 1);
    }

    #[cfg(windows)]
    #[test]
    fn failed_replacement_preserves_the_previous_file() {
        use std::os::windows::fs::OpenOptionsExt;

        let sandbox = Sandbox::new();
        let original = sandbox
            .update(json!({"rev": 0, "action": "prefs", "lang": "en"}))
            .unwrap();
        let file = OpenOptions::new()
            .read(true)
            .share_mode(1) // FILE_SHARE_READ
            .open(sandbox.path())
            .unwrap();
        let error = sandbox
            .update(json!({"rev": 1, "action": "prefs", "lang": "zh"}))
            .unwrap_err();
        assert!(error.starts_with("Could not save planner"));
        drop(file);
        assert_eq!(planner_at(&sandbox.path(), None).unwrap(), original);
        assert_eq!(fs::read_dir(&sandbox.0).unwrap().count(), 1);
    }
}
