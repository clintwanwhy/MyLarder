use super::{create, err, regular, Paths, ResultS, Store};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    collections::HashMap, fs, os::windows::fs::MetadataExt, path::Path, sync::atomic::Ordering,
};
use tauri::Manager;

pub(super) const DIR: &str = "illustrations";
const INDEX: &str = "index.json";
const DEFAULTS: &[u8] = include_bytes!("../../../public/illustrations/index.json");

fn image(name: &str) -> bool {
    name.len() <= 240
        && name.ends_with(".webp")
        && !name.starts_with('.')
        && !name.contains(['/', '\\', ':', '\0'])
        && name.matches('.').count() == 1
}

impl Paths {
    // Install the index last so an interrupted initial copy can safely resume.
    pub(super) fn seed_gallery(&self, asset: impl Fn(&str) -> ResultS<Vec<u8>>) -> ResultS<()> {
        if self.gallery_ready.load(Ordering::Relaxed) {
            return Ok(());
        }
        self.read()?;
        let dir = self.dir.join(DIR);
        if !dir.try_exists().map_err(err)? {
            fs::create_dir(&dir).map_err(err)?;
        }
        if !regular(&dir)?.is_dir() {
            return Err("图库目录无效".into());
        }
        if !dir.join(INDEX).try_exists().map_err(err)? {
            let catalog: HashMap<String, Value> = serde_json::from_slice(DEFAULTS).map_err(err)?;
            for row in catalog.values() {
                let file = row["file"]
                    .as_str()
                    .filter(|n| image(n))
                    .ok_or("内置插画名称无效")?;
                if !dir.join(file).try_exists().map_err(err)? {
                    let bytes = asset(file)?;
                    if !webp(&bytes) {
                        return Err(format!("内置插画无效 {file}"));
                    }
                    create(&dir.join(file), &bytes)?;
                }
            }
            create(&dir.join(INDEX), DEFAULTS)?;
        }
        self.gallery_ready.store(true, Ordering::Relaxed);
        Ok(())
    }
}

fn webp(bytes: &[u8]) -> bool {
    bytes.starts_with(b"RIFF")
        && bytes.get(8..12) == Some(b"WEBP")
        && bytes.len() == u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize + 8
}

// Only send changed files requested by visible cards. An empty stamp means missing.
pub(super) fn changes(root: &Path, known: HashMap<String, String>) -> ResultS<Value> {
    let dir = root.join(DIR);
    let mut result = json!({});
    if !root.is_absolute() {
        return Err("数据目录无效".into());
    }
    let ready = regular(&dir).is_ok_and(|m| m.is_dir());
    for (name, old) in known {
        if name != INDEX && !image(&name) {
            return Err("插画名称无效".into());
        }
        let path = dir.join(&name);
        let meta = ready
            .then(|| regular(&path).ok())
            .flatten()
            .filter(|m| m.is_file() && m.len() <= 8 * 1024 * 1024);
        let Some(m) = meta else {
            if !old.is_empty() {
                result[name] = json!(["", null]);
            }
            continue;
        };
        let stamp = format!("{}-{}-{}", m.creation_time(), m.last_write_time(), m.len());
        if stamp == old {
            continue;
        }
        let Ok(bytes) = fs::read(path) else { continue };
        let data = if name == INDEX {
            let Ok(text) = String::from_utf8(bytes) else {
                continue;
            };
            text
        } else if webp(&bytes) {
            format!("data:image/webp;base64,{}", STANDARD.encode(bytes))
        } else {
            continue; // retry a partially written image
        };
        result[name] = json!([stamp, data]);
    }
    Ok(result)
}

#[tauri::command]
pub async fn gallery(app: tauri::AppHandle, known: HashMap<String, String>) -> ResultS<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Store>();
        let paths = store.0.lock().map_err(err)?;
        paths.seed_gallery(|file| {
            #[cfg(feature = "custom-protocol")]
            {
                app.asset_resolver()
                    .get(format!("{DIR}/{file}"))
                    .map(|a| a.bytes)
                    .ok_or_else(|| format!("找不到内置插画 {file}"))
            }
            #[cfg(not(feature = "custom-protocol"))]
            {
                fs::read(
                    Path::new(env!("CARGO_MANIFEST_DIR"))
                        .join("../public/illustrations")
                        .join(file),
                )
                .map_err(err)
            }
        })?;
        changes(&paths.dir, known)
    })
    .await
    .map_err(err)?
}
