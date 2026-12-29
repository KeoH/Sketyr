use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const MAX_SKETYR_FILE_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPngFile {
    pub file_name: String,
    pub png_bytes: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutosaveMeta {
    pub project_name: String,
    pub saved_at_ms: u64,
    pub size_bytes: u64,
}

/// Writes `bytes` atomically using a sibling `.tmp` file + `sync_all` + `rename`.
pub fn write_file_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("No se pudo crear el directorio destino: {e}"))?;
        }
    }

    let tmp_name = format!(
        ".{}.tmp",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("sketyr_save")
    );
    let tmp_path = path.with_file_name(tmp_name);

    let write_res = (|| -> Result<(), std::io::Error> {
        let mut file = File::create(&tmp_path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Error al escribir archivo temporal: {err}"));
    }

    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Error al confirmar guardado atómico: {err}"));
    }
    Ok(())
}

/// Sanitizes an export filename to a safe single-segment `.png` basename.
pub fn sanitize_png_filename(raw: &str) -> String {
    let base = Path::new(raw)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("export");
    let stem = base.strip_suffix(".png").unwrap_or(base);
    let cleaned: String = stem
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c| c == '.' || c == '_');
    let final_stem = if trimmed.is_empty() {
        "export"
    } else {
        trimmed
    };
    format!("{final_stem}.png")
}

fn recovery_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo resolver app_data_dir: {e}"))?;
    Ok(base.join("recovery"))
}

#[tauri::command]
pub fn save_sketyr_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    write_file_atomic(Path::new(&path), &bytes)
}

#[tauri::command]
pub fn open_sketyr_file(path: String) -> Result<Vec<u8>, String> {
    let p = Path::new(&path);
    let meta = fs::metadata(p).map_err(|e| format!("No se pudo leer el archivo: {e}"))?;
    if meta.len() > MAX_SKETYR_FILE_BYTES {
        return Err("El archivo .sketyr excede el tamaño máximo permitido (256 MiB)".to_string());
    }
    fs::read(p).map_err(|e| format!("Error al abrir archivo .sketyr: {e}"))
}

#[tauri::command]
pub fn export_png_file(path: String, png_bytes: Vec<u8>) -> Result<(), String> {
    write_file_atomic(Path::new(&path), &png_bytes)
}

#[tauri::command]
pub fn export_png_batch(dir_path: String, files: Vec<ExportPngFile>) -> Result<Vec<String>, String> {
    let dir = Path::new(&dir_path);
    fs::create_dir_all(dir).map_err(|e| format!("No se pudo crear la carpeta destino: {e}"))?;
    let mut written = Vec::with_capacity(files.len());
    for entry in files {
        let safe_name = sanitize_png_filename(&entry.file_name);
        let full_path = dir.join(&safe_name);
        write_file_atomic(&full_path, &entry.png_bytes)?;
        written.push(full_path.to_string_lossy().to_string());
    }
    Ok(written)
}

#[tauri::command]
pub fn clipboard_copy_png(png_bytes: Vec<u8>) -> Result<(), String> {
    let is_wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
    let mut child = if is_wayland {
        Command::new("wl-copy")
            .args(["--type", "image/png"])
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|e| format!("wl-copy no disponible: {e}"))?
    } else {
        Command::new("xclip")
            .args(["-selection", "clipboard", "-t", "image/png"])
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|e| format!("xclip no disponible: {e}"))?
    };

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(&png_bytes)
            .map_err(|e| format!("Error al enviar PNG al portapapeles: {e}"))?;
    }
    let status = child
        .wait()
        .map_err(|e| format!("Error al esperar herramienta de portapapeles: {e}"))?;
    if !status.success() {
        return Err("La herramienta de portapapeles devolvió un error".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn autosave_write(
    app: AppHandle,
    project_name: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let dir = recovery_dir(&app)?;
    let data_path = dir.join("autosave.sketyr");
    let meta_path = dir.join("autosave.meta.json");
    write_file_atomic(&data_path, &bytes)?;

    let saved_at_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let meta = AutosaveMeta {
        project_name,
        saved_at_ms,
        size_bytes: bytes.len() as u64,
    };
    let json = serde_json::to_vec(&meta)
        .map_err(|e| format!("Error al serializar metadatos de auto-guardado: {e}"))?;
    write_file_atomic(&meta_path, &json)
}

#[tauri::command]
pub fn autosave_check(app: AppHandle) -> Result<Option<AutosaveMeta>, String> {
    let dir = recovery_dir(&app)?;
    let data_path = dir.join("autosave.sketyr");
    let meta_path = dir.join("autosave.meta.json");
    if !data_path.exists() || !meta_path.exists() {
        return Ok(None);
    }
    let raw = fs::read(&meta_path)
        .map_err(|e| format!("Error al leer metadatos de auto-guardado: {e}"))?;
    let meta: AutosaveMeta = serde_json::from_slice(&raw)
        .map_err(|e| format!("Metadatos de auto-guardado inválidos: {e}"))?;
    Ok(Some(meta))
}

#[tauri::command]
pub fn autosave_load(app: AppHandle) -> Result<Vec<u8>, String> {
    let dir = recovery_dir(&app)?;
    let data_path = dir.join("autosave.sketyr");
    fs::read(&data_path).map_err(|e| format!("No se pudo leer el auto-guardado: {e}"))
}

#[tauri::command]
pub fn autosave_clear(app: AppHandle) -> Result<(), String> {
    let dir = recovery_dir(&app)?;
    for name in ["autosave.sketyr", "autosave.meta.json"] {
        let p = dir.join(name);
        if p.exists() {
            let _ = fs::remove_file(p);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_png_filename_strips_paths_and_unsafe_chars() {
        assert_eq!(sanitize_png_filename("../../evil/guerrera!.png"), "guerrera.png");
        assert_eq!(sanitize_png_filename("capa 1"), "capa_1.png");
        assert_eq!(sanitize_png_filename("..."), "export.png");
    }

    #[test]
    fn write_file_atomic_writes_content_without_leftover_tmp() {
        let dir = std::env::temp_dir().join("sketyr_atomic_test");
        let _ = fs::remove_dir_all(&dir);
        let target = dir.join("test.sketyr");
        write_file_atomic(&target, b"sketyr-payload").expect("atomic write");
        assert_eq!(fs::read(&target).unwrap(), b"sketyr-payload");
        assert!(!dir.join(".test.sketyr.tmp").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
