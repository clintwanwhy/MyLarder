use super::{atomic, err, load, ResultS};
use std::{
    fs,
    io::{Read, Write},
    os::windows::fs::{MetadataExt, OpenOptionsExt},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use windows::Win32::{
    Foundation::{ERROR_CANCELLED, HWND},
    System::Com::*,
    UI::Shell::*,
};

pub mod gallery;
#[cfg(test)]
mod tests;
const DATA: &str = "inventory.json";
const GUIDE: &str = "AGENT_GUIDE.md";
const BACKUPS: &str = "backups";
const CONFIG: &str = "data-directory.json";
pub struct Store(pub Mutex<Paths>);
pub struct Paths {
    home: PathBuf,
    pub dir: PathBuf,
    guide_checked: AtomicBool,
    gallery_ready: AtomicBool,
}

impl Paths {
    pub fn open(home: PathBuf) -> Self {
        // An invalid pointer must never silently seed another inventory.
        let dir = match fs::read(home.join(CONFIG)) {
            Ok(bytes) => serde_json::from_slice::<PathBuf>(&bytes)
                .ok()
                .filter(|d| d.is_absolute())
                .unwrap_or_default(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => home.clone(),
            Err(_) => PathBuf::new(),
        };
        Self {
            home,
            dir,
            guide_checked: AtomicBool::new(false),
            gallery_ready: AtomicBool::new(false),
        }
    }
    pub fn read(&self) -> ResultS<Option<String>> {
        if !self.dir.is_absolute() {
            return Err("数据路径配置损坏，请检查 data-directory.json".into());
        }
        if !self.dir.is_dir() {
            return Err(format!("数据目录不可用，请重新连接 {}", self.dir.display()));
        }
        let raw = load(&self.dir)?;
        if raw.is_none()
            && (self.dir != self.home
                || self.home.join(CONFIG).exists()
                || self.dir.join(BACKUPS).is_dir())
        {
            return Err("请从 backups 恢复 inventory.json".into());
        }
        let guide = self.dir.join(GUIDE);
        if !guide.try_exists().map_err(err)? {
            create(&guide, include_bytes!("../../AGENT_GUIDE.md"))?;
        }
        if !self.guide_checked.load(Ordering::Relaxed) {
            let previous = [
                include_str!("storage/guide-v1.md"),
                include_str!("storage/guide-v2.md"),
                include_str!("storage/guide-v3.md"),
                include_str!("storage/guide-v4.md"),
                include_str!("storage/guide-v5.md"),
                include_str!("storage/guide-v6.md"),
                include_str!("storage/guide-v7.md"),
                include_str!("storage/guide-v8.md"),
            ];
            if let Ok(text) = fs::read_to_string(&guide) {
                // Leave customized guides untouched, including older versions with user edits.
                if previous.iter().any(|old| text.lines().eq(old.lines())) {
                    atomic(&guide, include_str!("../../AGENT_GUIDE.md"))?;
                }
                self.guide_checked.store(true, Ordering::Relaxed);
            }
        }
        Ok(raw)
    }
    fn relocate(&mut self, target: &Path, expected: &str) -> ResultS<bool> {
        if !self.dir.is_absolute() {
            return Err("原数据路径无效".into());
        }
        if !target.is_absolute() || !target.is_dir() {
            return Err("请选择可用的文件夹".into());
        }
        let source = fs::canonicalize(&self.dir).map_err(err)?;
        let dest = fs::canonicalize(target).map_err(err)?;
        if dest == source {
            return Ok(true);
        }
        let protected = [
            source.join(BACKUPS),
            source.join(gallery::DIR),
            fs::canonicalize(&self.home).map_err(err)?.join("EBWebView"),
        ];
        if dest.ancestors().any(|p| {
            protected
                .iter()
                .any(|dir| p.as_os_str().eq_ignore_ascii_case(dir.as_os_str()))
        }) {
            return Err("请在图库、备份和浏览器缓存之外选择独立目录".into());
        }
        for name in [DATA, GUIDE, BACKUPS, gallery::DIR] {
            match fs::symlink_metadata(dest.join(name)) {
                Ok(_) => return Err(format!("目标中已有 {name}，请另选文件夹，未覆盖任何数据")),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(err(e)),
            }
        }
        let mut entries = vec![];
        let mut dirs = vec![];
        for folder in [BACKUPS, gallery::DIR] {
            if source.join(folder).try_exists().map_err(err)? {
                collect(&source, Path::new(folder), &mut dirs, &mut entries)?;
            }
        }
        entries.push(GUIDE.into());
        entries.push(DATA.into());
        // Deny writes and replacements while taking and verifying the snapshot.
        let mut files = Vec::new();
        for rel in entries {
            let path = source.join(&rel);
            let meta = regular(&path)?;
            if !meta.is_file() {
                return Err(format!("无法迁移 {}", rel.display()));
            }
            let mut handle = fs::OpenOptions::new()
                .read(true)
                .share_mode(1)
                .open(&path)
                .map_err(err)?;
            let mut bytes = Vec::new();
            handle.read_to_end(&mut bytes).map_err(err)?;
            if rel == Path::new(DATA) && bytes != expected.as_bytes() {
                return Err("库存刚被修改，请等待同步后重试".into());
            }
            files.push((rel, bytes, handle))
        }
        let mut created = vec![];
        let mut copies = vec![];
        let result = (|| -> ResultS<()> {
            for rel in &dirs {
                let path = dest.join(rel);
                fs::create_dir(&path).map_err(err)?;
                created.push(path);
            }
            for (rel, bytes, _) in &files {
                let path = dest.join(rel);
                create(&path, bytes)?;
                copies.push((path, bytes));
            }
            for (path, bytes) in &copies {
                if fs::read(path).map_err(err)? != **bytes {
                    return Err("目标数据校验失败".into());
                }
            }
            atomic(
                &self.home.join(CONFIG),
                &serde_json::to_string(target).map_err(err)?,
            )
        })();
        if let Err(e) = result {
            for (path, bytes) in copies {
                remove_identical(&path, bytes);
            }
            for path in created.iter().rev() {
                let _ = fs::remove_dir(path);
            }
            return Err(e);
        }
        self.dir = target.to_owned();
        let mut clean = true;
        for (rel, bytes, handle) in files {
            drop(handle);
            // Late external changes must stay on disk, even after the path switch.
            if !matches!(fs::read(dest.join(&rel)),Ok(data) if data==bytes)
                || !remove_identical(&source.join(rel), &bytes)
            {
                clean = false
            }
        }
        for rel in dirs.iter().rev() {
            if fs::remove_dir(source.join(rel)).is_err() {
                clean = false
            }
        }
        Ok(clean)
    }
}
fn regular(path: &Path) -> ResultS<fs::Metadata> {
    let m = fs::symlink_metadata(path).map_err(err)?;
    if m.file_attributes() & 0x400 != 0 {
        return Err(format!("不迁移链接或重解析点 {}", path.display()));
    }
    Ok(m)
}
fn collect(
    base: &Path,
    rel: &Path,
    dirs: &mut Vec<PathBuf>,
    files: &mut Vec<PathBuf>,
) -> ResultS<()> {
    if !regular(&base.join(rel))?.is_dir() {
        return Err("迁移目录无效".into());
    }
    dirs.push(rel.to_owned());
    for entry in fs::read_dir(base.join(rel)).map_err(err)? {
        let child = rel.join(entry.map_err(err)?.file_name());
        if regular(&base.join(&child))?.is_dir() {
            collect(base, &child, dirs, files)?
        } else {
            files.push(child)
        }
    }
    Ok(())
}
fn create(path: &Path, bytes: &[u8]) -> ResultS<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().unwrap()).map_err(err)?;
    tmp.write_all(bytes).map_err(err)?;
    tmp.as_file().sync_all().map_err(err)?;
    tmp.persist_noclobber(path).map_err(err)?;
    Ok(())
}
fn remove_identical(path: &Path, bytes: &[u8]) -> bool {
    matches!(fs::read(path),Ok(data) if data==bytes) && fs::remove_file(path).is_ok()
}
#[tauri::command]
pub fn data_directory(store: tauri::State<Store>) -> ResultS<PathBuf> {
    Ok(store.0.lock().map_err(err)?.dir.clone())
}
#[tauri::command]
pub async fn move_database(
    app: tauri::AppHandle,
    target: PathBuf,
    expected: String,
) -> ResultS<bool> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Store>();
        let mut paths = store.0.lock().map_err(err)?;
        paths.relocate(&target, &expected)
    })
    .await
    .map_err(err)?
}
#[tauri::command]
pub async fn choose_directory(window: tauri::WebviewWindow) -> ResultS<Option<String>> {
    let owner = window.hwnd().map_err(err)?.0 as isize;
    tauri::async_runtime::spawn_blocking(move || {
        // The shell dialog needs an STA. Release all COM objects before uninitializing.
        std::thread::spawn(move || unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED)
                .ok()
                .map_err(err)?;
            let result = pick(HWND(owner as *mut _));
            CoUninitialize();
            result.map_err(err)
        })
        .join()
        .map_err(|_| "无法打开目录选择器".to_string())?
    })
    .await
    .map_err(err)?
}
unsafe fn pick(owner: HWND) -> windows::core::Result<Option<String>> {
    let picker: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
    picker.SetOptions(
        picker.GetOptions()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST,
    )?;
    picker.SetTitle(windows::core::w!("选择 MyLarder 数据目录"))?;
    if let Err(e) = picker.Show(Some(owner)) {
        if e.code() == ERROR_CANCELLED.to_hresult() {
            return Ok(None);
        }
        return Err(e);
    }
    let path = picker.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
    let value = path.to_string();
    CoTaskMemFree(Some(path.0.cast()));
    Ok(Some(value?))
}
