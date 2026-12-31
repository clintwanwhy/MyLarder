#![windows_subsystem = "windows"]
use std::{fs, io::Write, path::Path, sync::Mutex};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager,
};
use tauri_plugin_autostart::ManagerExt;
mod storage;
use storage::{choose_directory, data_directory, move_database, Paths, Store};
type ResultS<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn load(dir: &Path) -> ResultS<Option<String>> {
    match fs::read_to_string(dir.join("inventory.json")) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(err(e)),
    }
}
#[tauri::command]
fn read(store: tauri::State<Store>) -> ResultS<Option<String>> {
    store.0.lock().map_err(err)?.read()
}
fn atomic(path: &Path, content: &str) -> ResultS<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().unwrap()).map_err(err)?;
    tmp.write_all(content.as_bytes()).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;
    tmp.persist(path).map_err(err)?;
    Ok(())
}
fn backup(dir: &Path, data: &str) -> ResultS<()> {
    let folder = dir.join("backups");
    fs::create_dir_all(&folder).map_err(err)?;
    let mut files: Vec<_> = fs::read_dir(&folder)
        .map_err(err)?
        .flatten()
        .map(|f| f.path())
        .filter(|p| {
            p.file_stem()
                .and_then(|s| s.to_str())
                .and_then(|s| s.strip_prefix("inventory-"))
                .is_some_and(|s| s.parse::<u128>().is_ok())
                && p.extension().is_some_and(|e| e == "json")
        })
        .collect();
    files.sort();
    if files
        .last()
        .and_then(|p| fs::read_to_string(p).ok())
        .as_deref()
        == Some(data)
    {
        return Ok(());
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(err)?
        .as_nanos();
    atomic(&folder.join(format!("inventory-{now}.json")), data)?;
    for file in files.iter().rev().skip(19) {
        let _ = fs::remove_file(file);
    }
    Ok(())
}
#[tauri::command]
fn snapshot(store: tauri::State<Store>, data: String) -> ResultS<()> {
    let paths = store.0.lock().map_err(err)?;
    backup(&paths.dir, &data)
}
fn save(dir: &Path, base: Option<String>, data: String) -> ResultS<bool> {
    let value: serde_json::Value = serde_json::from_str(&data).map_err(err)?;
    if !value["items"].is_array() || value["schema_version"] != 1 {
        return Err("库存格式错误".into());
    }
    if load(dir)? != base {
        return Ok(false);
    }
    if let Some(ref s) = base {
        backup(dir, s)?;
    }
    if load(dir)? != base {
        return Ok(false);
    }
    atomic(&dir.join("inventory.json"), &data)?;
    Ok(true)
}
#[tauri::command]
fn write(store: tauri::State<Store>, base: Option<String>, data: String) -> ResultS<bool> {
    let paths = store.0.lock().map_err(err)?;
    save(&paths.dir, base, data)
}
#[tauri::command]
fn folder(store: tauri::State<Store>) -> ResultS<()> {
    std::process::Command::new("explorer.exe")
        .arg(&store.0.lock().map_err(err)?.dir)
        .spawn()
        .map_err(err)?;
    Ok(())
}
#[tauri::command]
fn startup(app: tauri::AppHandle, enabled: Option<bool>) -> ResultS<bool> {
    let a = app.autolaunch();
    if let Some(v) = enabled {
        if v { a.enable() } else { a.disable() }.map_err(err)?
    }
    a.is_enabled().map_err(err)
}
fn show(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            read,
            write,
            snapshot,
            folder,
            startup,
            choose_directory,
            data_directory,
            storage::gallery::gallery,
            move_database
        ])
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            fs::create_dir_all(&dir)?;
            app.manage(Store(Mutex::new(Paths::open(dir))));
            let open = MenuItem::with_id(app, "open", "打开 MyLarder", true, None::<&str>)?;
            let exit = MenuItem::with_id(app, "exit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &exit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("MyLarder")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "exit" => app.exit(0),
                    "open" => show(app),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show(tray.app_handle())
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.hide().is_ok() {
                    api.prevent_close();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("MyLarder failed");
}
#[test]
fn clearing_stock_requires_a_successful_backup() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let before = r#"{"schema_version":1,"items":[{"id":"original"}]}"#.to_string();
    let empty = r#"{"schema_version":1,"items":[]}"#.to_string();
    assert!(save(dir, None, before.clone()).unwrap());
    let backups = dir.join("backups");
    fs::write(&backups, "blocked").unwrap();
    assert!(save(dir, Some(before.clone()), empty.clone()).is_err());
    assert_eq!(load(dir).unwrap(), Some(before.clone()));
    fs::remove_file(&backups).unwrap();
    assert!(save(dir, Some(before.clone()), empty.clone()).unwrap());
    assert_eq!(load(dir).unwrap(), Some(empty));
    let saved = fs::read_dir(backups).unwrap().next().unwrap().unwrap();
    assert_eq!(fs::read_to_string(saved.path()).unwrap(), before);
}
#[test]
fn external_replacement() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let s = r#"{"schema_version":1,"items":[]}"#.to_string();
    assert!(save(dir, None, s.clone()).unwrap());
    assert!(save(dir, Some(s.clone()), format!("{s} ")).unwrap());
    assert!(!save(dir, Some(s.clone()), s.clone()).unwrap());
    fs::write(dir.join("inventory.json"), "{").unwrap();
    assert!(!save(dir, Some(s.clone()), s).unwrap());
    assert_eq!(load(dir).unwrap().unwrap(), "{");
    assert_eq!(fs::read_dir(dir.join("backups")).unwrap().count(), 1);
}
