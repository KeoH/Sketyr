mod commands;

use serde::Serialize;
use sketyr_core::{SCHEMA_VERSION, TILE_SIZE};
use std::path::Path;
use std::sync::Mutex;
use tauri::Manager;

struct StartupFile(Mutex<Option<String>>);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub desktop_id: String,
    pub schema_version: u32,
    pub tile_size: usize,
}

fn percent_decode_utf8(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| input.to_string())
}

fn normalize_sketyr_arg(arg: &str) -> Option<String> {
    if arg.is_empty() || arg.starts_with('-') {
        return None;
    }
    let candidate = if let Some(rest) = arg.strip_prefix("file://") {
        let stripped = rest.strip_prefix("localhost").unwrap_or(rest);
        percent_decode_utf8(stripped)
    } else {
        arg.to_string()
    };
    let path = Path::new(&candidate);
    let is_sketyr = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("sketyr"))
        .unwrap_or(false);
    if is_sketyr && path.is_file() {
        Some(candidate)
    } else {
        None
    }
}

pub fn detect_startup_sketyr_arg<I, S>(args: I) -> Option<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .skip(1)
        .find_map(|arg| normalize_sketyr_arg(arg.as_ref()))
}

#[tauri::command]
fn get_app_info() -> AppInfo {
    AppInfo {
        name: "Sketyr".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        desktop_id: "dev.sketyr.studio".to_string(),
        schema_version: SCHEMA_VERSION,
        tile_size: TILE_SIZE,
    }
}

#[tauri::command]
fn take_startup_file(state: tauri::State<'_, StartupFile>) -> Option<String> {
    state.0.lock().ok().and_then(|mut slot| slot.take())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup = detect_startup_sketyr_arg(std::env::args());

    tauri::Builder::default()
        .manage(StartupFile(Mutex::new(startup)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if let Some(win) = app.get_webview_window("main") {
                if let Some(icon) = app.default_window_icon().cloned() {
                    let _ = win.set_icon(icon);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            take_startup_file,
            commands::save_sketyr_file,
            commands::open_sketyr_file,
            commands::export_png_file,
            commands::export_png_batch,
            commands::clipboard_copy_png,
            commands::autosave_write,
            commands::autosave_check,
            commands::autosave_load,
            commands::autosave_clear,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Sketyr");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_dir(label: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("sketyr_{label}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn detects_plain_sketyr_path_and_ignores_flags_or_other_files() {
        let dir = unique_temp_dir("startup_plain");
        let sketch = dir.join("guerrera.sketyr");
        let other = dir.join("notes.txt");
        fs::write(&sketch, b"PK").unwrap();
        fs::write(&other, b"hi").unwrap();

        let args = vec![
            "sketyr".to_string(),
            "--verbose".to_string(),
            other.to_string_lossy().to_string(),
            sketch.to_string_lossy().to_string(),
        ];
        assert_eq!(
            detect_startup_sketyr_arg(args),
            Some(sketch.to_string_lossy().to_string())
        );

        let missing = dir.join("missing.sketyr");
        assert_eq!(
            detect_startup_sketyr_arg(["sketyr", missing.to_str().unwrap()]),
            None
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn detects_file_uri_with_percent_encoded_spaces() {
        let dir = unique_temp_dir("startup_uri");
        let sketch = dir.join("Sin título.sketyr");
        fs::write(&sketch, b"PK").unwrap();

        let encoded = sketch
            .to_string_lossy()
            .replace(' ', "%20")
            .replace("í", "%C3%AD");
        let uri = format!("file://{encoded}");
        assert_eq!(
            detect_startup_sketyr_arg(["sketyr", &uri]),
            Some(sketch.to_string_lossy().to_string())
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
