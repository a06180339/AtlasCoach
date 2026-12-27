use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    time::Duration,
};
type Waiters = Arc<Mutex<HashMap<u64, mpsc::Sender<Value>>>>;
pub struct Bridge {
    child: Mutex<Child>,
    input: Mutex<ChildStdin>,
    pending: Waiters,
    seq: AtomicU64,
}
impl Drop for Bridge {
    fn drop(&mut self) {
        if let Ok(c) = self.child.get_mut() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }
}
impl Bridge {
    pub fn launch() -> std::io::Result<Self> {
        let root = std::env::current_exe()?.parent().unwrap().join("runtime");
        let paths: Value = serde_json::from_slice(&std::fs::read(root.join("paths.json"))?)?;
        // Resolve portable builds against the executable, independent of the launch directory.
        let python = match paths["python"].as_str() {
            Some(path) => std::path::PathBuf::from(path),
            None if paths["portable"] == true => root.join("python").join("python.exe"),
            None => "python.exe".into(),
        };
        let mut child = Command::new(python)
            .current_dir(root)
            .args(["-B", "-u", "-X", "utf8", "ipc.py"])
            .creation_flags(0x08000000)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let input = Mutex::new(child.stdin.take().unwrap());
        let reader = BufReader::new(child.stdout.take().unwrap());
        let pending: Waiters = Default::default();
        let replies = pending.clone();
        std::thread::spawn(move || {
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(msg) = serde_json::from_str::<Value>(&line) {
                    if let Some(id) = msg["id"].as_u64() {
                        if let Some(tx) = replies.lock().unwrap().remove(&id) {
                            let _ = tx.send(msg);
                        }
                    }
                }
            }
            replies.lock().unwrap().clear();
        });
        Ok(Self {
            child: Mutex::new(child),
            input,
            pending,
            seq: AtomicU64::new(1),
        })
    }
    pub fn request(
        &self,
        method: &str,
        path: &str,
        headers: Value,
        body: &[u8],
    ) -> Result<Value, String> {
        if body.len() > 32 * 1024 * 1024 {
            return Err("Request too large".into());
        }
        let id = self.seq.fetch_add(1, Ordering::Relaxed);
        let req =
            json!({"id":id,"method":method,"path":path,"headers":headers,"body":B64.encode(body)});
        let (tx, rx) = mpsc::channel();
        self.pending.lock().unwrap().insert(id, tx);
        let sent = {
            let mut writer = self.input.lock().unwrap();
            writeln!(writer, "{}", req).and_then(|_| writer.flush())
        };
        let result = if sent.is_err() {
            Err("Atlas 接口不可用，请检查 Python 路径".into())
        } else {
            rx.recv_timeout(Duration::from_secs(240))
                .map_err(|_| "Atlas 服务失去响应，请检查操作结果后再试".to_string())
        };
        self.pending.lock().unwrap().remove(&id);
        result
    }
}
pub fn bytes(v: &Value) -> Result<Vec<u8>, String> {
    B64.decode(v["body"].as_str().unwrap_or(""))
        .map_err(|_| "Invalid response".into())
}
pub fn desktop(bridge: &Bridge, route: &str, x: Option<Value>) -> Result<Value, String> {
    let path = route.split('?').next().unwrap_or("");
    if !matches!(
        path,
        "sync/status"
            | "sync/refresh"
            | "insights/dashboard"
            | "insights/graph"
            | "insights/bank"
            | "insights/weakness"
            | "backup"
            | "plugins"
            | "local"
            | "coach/status"
            | "coach/credentials"
            | "coach/prepare"
            | "coach/run"
    ) {
        return Err("Unknown route".into());
    }
    let body = x.as_ref().map(|v| v.to_string()).unwrap_or_default();
    let r = bridge.request(
        if x.is_some() { "POST" } else { "GET" },
        &format!("/desktop/api/{}", route),
        json!({"X-Atlas-Desktop":"1","Content-Type":"application/json"}),
        body.as_bytes(),
    )?;
    let data: Value =
        serde_json::from_slice(&bytes(&r)?).map_err(|_| format!("Atlas {}", r["status"]))?;
    if r["status"].as_u64().unwrap_or(500) >= 400 {
        return Err(data["error"]
            .as_str()
            .unwrap_or("Request failed")
            .to_string());
    }
    Ok(data)
}
