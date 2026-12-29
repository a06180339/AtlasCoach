use tauri::http::Response;
use std::path::Path;

// Separate WebView origin. Serve only the packaged VisualMania assets.
pub fn asset(path: &str) -> Option<Response<Vec<u8>>> {
    let name = path.strip_prefix('/')?;
    if !name.split('/').all(|part| !part.is_empty() && !part.starts_with('.') &&
        part.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))) {
        return None;
    }
    let mime = match Path::new(name).extension()?.to_str()? {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript",
        "css" => "text/css",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "webmanifest" | "json" => "application/json",
        "wasm" => "application/wasm",
        "whl" | "zip" => "application/octet-stream",
        "woff2" => "font/woff2",
        _ => return None,
    };
    let root = std::env::current_exe().ok()?.parent()?.join("visualmania").canonicalize().ok()?;
    let file = root.join(name).canonicalize().ok()?;
    if !file.starts_with(&root) { return None; }
    let policy = if name == "py-sandbox.html" {
        "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; connect-src 'none'; frame-ancestors 'self' http://tauri.localhost"
    } else if name.contains(".worker-") {
        "default-src 'none'; script-src 'self'; connect-src 'none'; worker-src 'none'"
    } else {
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors http://tauri.localhost"
    };
    Response::builder().header("Content-Type",mime)
        .header("Content-Security-Policy",policy)
        .header("X-Content-Type-Options","nosniff")
        .header("Cache-Control","no-store")
        .body(std::fs::read(file).ok()?).ok()
}