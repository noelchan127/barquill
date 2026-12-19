// Barquill: Windows app shell (Tauri).
// Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE.
//
// Shows the page (dist/tauri/index.html, built into the exe) in Edge WebView2 and adds what a page cannot do on its
// own: saving with a Save dialog, a title bar that follows the theme, and opening scanned links in their usual app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::Path;

use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

const MAX_SAVE_BYTES: usize = 256 * 1024 * 1024;

/// Shows a Save dialog and writes the bytes sent by the page. Returns the file name, or null if cancelled.
#[tauri::command]
async fn save_file(app: AppHandle, request: Request<'_>) -> Result<Option<String>, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("No data received.".into());
    };
    if bytes.len() > MAX_SAVE_BYTES {
        return Err("The file is too large.".into());
    }
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .map(|v| percent_encoding::percent_decode_str(v).decode_utf8_lossy().into_owned())
        .unwrap_or_else(|| "code.png".into());
    let name: String = name.chars().filter(|c| !c.is_control() && !"\\/:*?\"<>|".contains(*c)).collect();
    let ext = Path::new(&name).extension().and_then(|e| e.to_str()).unwrap_or("png").to_ascii_lowercase();
    let label = match ext.as_str() {
        "png" => "PNG picture",
        "svg" => "SVG picture",
        "xlsx" => "Excel workbook",
        "json" => "Barquill backup",
        "vcf" => "Contact",
        "ics" => "Calendar event",
        _ => "File",
    };
    let bytes = bytes.clone();
    // The Save dialog blocks until closed, so run it (and the write) on a blocking thread.
    tauri::async_runtime::spawn_blocking(move || {
        let Some(target) = app.dialog().file().set_file_name(&name).add_filter(label, &[ext.as_str()]).blocking_save_file() else {
            return Ok(None);
        };
        let path = target.into_path().map_err(|e| e.to_string())?;
        std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
        Ok(path.file_name().map(|n| n.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Light or dark title bar; none follows Windows.
#[tauri::command]
fn set_theme(window: WebviewWindow, dark: Option<bool>) {
    let _ = window.set_theme(dark.map(|d| if d { tauri::Theme::Dark } else { tauri::Theme::Light }));
}

/// Opens a scanned link, address or number in its usual app, after a click. Nothing else can be opened: a code could
/// otherwise start a program or a file.
fn may_open(url: &str) -> bool {
    let scheme = url.split(':').next().unwrap_or("").to_ascii_lowercase();
    let web = url.get(..scheme.len() + 3).is_some_and(|s| s.ends_with("://"));
    match scheme.as_str() {
        "http" | "https" => web,
        "mailto" | "tel" | "sms" => true,
        _ => false,
    }
}

#[tauri::command]
fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    if !may_open(&url) {
        return Err("Barquill does not open this kind of link.".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|_| "No app on this computer can open that.".into())
}

fn main() {
    tauri::Builder::default()
        // Must be first: a second launch brings the running window to the front, so two copies never share the history.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // The window is created here (not from the config) so the automated smoke test can switch on WebView2's
            // local debugging port. Only when BARQUILL_TEST_DEVTOOLS_PORT is set; normal use never sets it.
            let cfg = app.config().app.windows.iter().find(|w| w.label == "main").cloned().expect("main window config");
            let mut builder = tauri::WebviewWindowBuilder::from_config(app.handle(), &cfg)?;
            if let Some(port) = std::env::var("BARQUILL_TEST_DEVTOOLS_PORT").ok().and_then(|p| p.parse::<u16>().ok()) {
                builder = builder.additional_browser_args(&format!(
                    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port}"
                ));
            }
            builder.build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![save_file, set_theme, open_url])
        .run(tauri::generate_context!())
        .expect("error while running Barquill");
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_safe_links() {
        for ok in ["https://example.com", "HTTP://example.com/a", "mailto:a@example.com", "tel:+61491570156", "sms:0491570156?body=hi"] {
            assert!(super::may_open(ok), "{ok}");
        }
        for bad in ["file:///C:/Windows/System32/calc.exe", "C:\\Windows\\calc.exe", "ms-settings:", "javascript:alert(1)", "http:\\\\x", "https", "", "é://x"] {
            assert!(!super::may_open(bad), "{bad}");
        }
    }
}
