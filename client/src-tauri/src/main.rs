#![windows_subsystem = "windows"]
mod bridge;
mod visualmania;
mod planner;
mod resident;
mod windows;
use bridge::Bridge;
use serde_json::{json, Value};
use std::sync::Arc;
use tauri::webview::NewWindowResponse;
use tauri::{
    http::{Request, Response},
    Url, WebviewUrl, WebviewWindowBuilder,
};

#[tauri::command]
async fn query(
    route: String,
    payload: Option<Value>,
    state: tauri::State<'_, Arc<Bridge>>,
) -> Result<Value, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if route == "planner" {
            planner::planner(payload)
        } else {
            bridge::desktop(&service, &route, payload)
        }
    })
    .await
    .map_err(|_| "Request interrupted".to_string())?
}
fn legacy(service: &Bridge, r: Request<Vec<u8>>) -> Result<Response<Vec<u8>>, String> {
    let path = r.uri().path_and_query().map(|x| x.as_str()).unwrap_or("/");
    if path == "/atlas-embed-v3.js" {
        return Ok(Response::builder()
            .header("Content-Type", "application/javascript; charset=utf-8")
            .header("Cache-Control", "no-store")
            .body(
                [
                    "\n;window.atlasSpanish = ",
                    include_str!("../../src/es.json"),
                    ";\n",
                    include_str!("library-language.js"),
                    "\n;installLibraryLanguage(",
                    include_str!("library.en.json"),
                    ",",
                    include_str!("../../src/topics.en.json"),
                    ");\n",
                    include_str!("studio-language.js"),
                    include_str!("embed.js"),
                    if smoke() {
                        include_str!("personal-smoke.js")
                    } else {
                        ""
                    },
                ]
                .concat()
                .as_bytes()
                .to_vec(),
            )
            .unwrap());
    }
    if !["/static/", "/learn/", "/api/"]
        .iter()
        .any(|p| path.starts_with(p))
        && path != "/learn"
        && path != "/manage"
    {
        return Err("Unsupported route".into());
    }
    if !matches!(r.method().as_str(), "GET" | "HEAD" | "OPTIONS")
        && r.headers().get("origin").and_then(|v| v.to_str().ok()) != Some("http://atlas.localhost")
    {
        return Err("Invalid origin".into());
    }
    let mut headers = json!({});
    for h in [
        "content-type",
        "accept",
        "x-atlas-csrf",
        "range",
        "if-range",
    ] {
        if let Some(v) = r.headers().get(h).and_then(|v| v.to_str().ok()) {
            headers[h] = json!(v);
        }
    }
    let v = service.request(r.method().as_str(), path, headers, r.body())?;
    let mut body = bridge::bytes(&v)?;
    let mut response = Response::builder().status(v["status"].as_u64().unwrap_or(502) as u16);
    let mut html = false;
    if let Some(h) = v["headers"].as_object() {
        for (key, value) in h {
            let Some(s) = value.as_str() else { continue };
            match key.to_ascii_lowercase().as_str() {
                "content-length" | "x-frame-options" | "set-cookie" | "transfer-encoding" => {
                    continue
                }
                "content-security-policy" => {
                    response = response.header(
                        key,
                        s.replace(
                            "frame-ancestors 'none'",
                            "frame-ancestors http://tauri.localhost",
                        )
                        .replace(
                            "frame-ancestors 'self'",
                            "frame-ancestors http://tauri.localhost",
                        ),
                    );
                    continue;
                }
                "content-type" => html = s.starts_with("text/html"),
                "location" if s.starts_with('/') && !s.starts_with("//") => {
                    response = response.header(key, format!("http://atlas.localhost{}", s));
                    continue;
                }
                _ => (),
            }
            response = response.header(key, s);
        }
    }
    if html && path.starts_with("/learn") {
        body = String::from_utf8_lossy(&body)
            .replace("洛谷原生", "洛谷")
            .replacen(
                "</head>",
                r#"<script defer src="/atlas-embed-v3.js"></script></head>"#,
                1,
            )
            .into_bytes()
    }
    response.body(body).map_err(|e| e.to_string())
}

#[link(name = "shell32")]
extern "system" {
    fn ShellExecuteW(
        hwnd: usize,
        op: *const u16,
        file: *const u16,
        params: *const u16,
        dir: *const u16,
        show: i32,
    ) -> isize;
}
fn external(url: &Url) {
    if matches!(url.scheme(), "https" | "http" | "obsidian")
        && !matches!(
            url.host_str(),
            Some("tauri.localhost" | "atlas.localhost" | "ipc.localhost")
        )
    {
        let file: Vec<u16> = url.as_str().encode_utf16().chain([0]).collect();
        let nil = std::ptr::null();
        unsafe {
            ShellExecuteW(0, nil, file.as_ptr(), nil, nil, 1);
        }
    }
}
fn smoke() -> bool {
    std::env::args().any(|a| a == "--smoke")
}
#[tauri::command]
fn inspect(app: tauri::AppHandle, report: Value) {
    if smoke() {
        let target = std::env::current_exe()
            .unwrap()
            .with_file_name("screen-test.json");
        let _ = std::fs::write(target, report.to_string());
        app.exit(0);
    }
}
fn main() {
    if !smoke() && !windows::single() {
        windows::notice("Atlas Coach 已在运行，请先关闭旧窗口。\nAtlas Coach is already running.");
        return;
    }
    let bridge = match Bridge::launch() {
        Ok(b) => Arc::new(b),
        Err(_) => {
            if !smoke() {
                windows::notice("无法启动 Atlas 服务。请检查 runtime/paths.json 和 Python 安装。")
            };
            return;
        }
    };
    tauri::Builder::default()
        .manage(bridge.clone())
        .invoke_handler(tauri::generate_handler![
            query,
            inspect,
            resident::resident_mode,
            resident::remind
        ])
        .register_uri_scheme_protocol("visualmania", |_, request| {
            visualmania::asset(request.uri().path()).unwrap_or_else(||
                Response::builder().status(404).body(Vec::new()).unwrap())
        })
        .register_asynchronous_uri_scheme_protocol("atlas", move |_, request, responder| {
            let local = bridge.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let response = legacy(&local, request).unwrap_or_else(|e| {
                    Response::builder()
                        .status(400)
                        .body(e.into_bytes())
                        .unwrap()
                });
                responder.respond(response);
            });
        })
        .setup(|app| {
            let mut b =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("Atlas Coach")
                    .inner_size(1320., 850.)
                    .min_inner_size(800., 560.)
                    .center()
                    .visible(!smoke())
                    .maximized(true)
                    .devtools(false)
                    .on_navigation(|u| {
                        matches!(u.host_str(), Some("tauri.localhost" | "atlas.localhost"))
                            || u.as_str() == "about:blank"
                    })
                    .on_new_window(|u, _| {
                        external(&u);
                        NewWindowResponse::Deny
                    });
            if smoke() {
                b = b.initialization_script(include_str!("smoke.js"));
            }
            let window = b.build()?;
            if !smoke() {
                resident::install(app)?;
                let target = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        if resident::enabled() && target.hide().is_ok() {
                            api.prevent_close();
                        }
                    }
                });
            }
            if let Some(icon) = app.default_window_icon() {
                window.set_icon(icon.clone())?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Atlas Coach failed");
}
