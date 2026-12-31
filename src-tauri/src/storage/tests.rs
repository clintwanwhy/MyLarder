use super::*;
use crate::save;
const STOCK: &str = r#"{"schema_version":1,"items":[]}"#;

fn setup() -> (tempfile::TempDir, Paths, PathBuf) {
    let root = tempfile::tempdir().unwrap();
    let home = root.path().join("应用配置");
    let target = root.path().join("My Larder 新库");
    fs::create_dir_all(home.join("backups/旧版")).unwrap();
    fs::create_dir(&target).unwrap();
    fs::write(home.join(DATA), STOCK).unwrap();
    fs::write(home.join(GUIDE), "自定义智能体说明").unwrap();
    fs::write(home.join("backups/旧版/记录.json"), "history").unwrap();
    fs::write(home.join("other.txt"), "untouched").unwrap();
    (root, Paths::open(home), target)
}
#[test]
fn gallery_updates_and_moves_without_touching_inventory() {
    let (_root, mut p, target) = setup();
    let dir = p.dir.join(gallery::DIR);
    #[cfg(feature = "custom-protocol")]
    let context: tauri::Context<tauri::Wry> = tauri::generate_context!();
    p.seed_gallery(|file| {
        #[cfg(feature = "custom-protocol")]
        {
            Ok(context
                .assets()
                .get(&format!("/illustrations/{file}").into())
                .unwrap()
                .into_owned())
        }
        #[cfg(not(feature = "custom-protocol"))]
        {
            fs::read(Path::new("../public/illustrations").join(file)).map_err(err)
        }
    })
    .unwrap();
    let bundled: std::collections::HashMap<String, serde_json::Value> =
        serde_json::from_str(include_str!("../../../public/illustrations/index.json")).unwrap();
    for row in bundled.values() {
        assert!(dir.join(row["file"].as_str().unwrap()).is_file());
    }
    assert!(p.relocate(&dir, STOCK).is_err());
    let check = |file: &str, stamp: &str| {
        gallery::changes(&p.dir, [(file.to_owned(), stamp.to_owned())].into())
    };
    assert!(check("../milk.webp", "").is_err());
    let file = "milk.webp";
    let first = check(file, "").unwrap();
    let stamp = first[file][0].as_str().unwrap();
    assert_eq!(check(file, stamp).unwrap(), serde_json::json!({}));
    fs::write(dir.join(file), b"RIFF").unwrap();
    assert_eq!(check(file, stamp).unwrap(), serde_json::json!({}));
    fs::copy(dir.join("apple.webp"), dir.join(file)).unwrap();
    let second = check(file, stamp).unwrap();
    assert_ne!(first[file][1], second[file][1]);
    assert_eq!(
        second[file][1],
        check("apple.webp", "").unwrap()["apple.webp"][1]
    );
    fs::remove_file(dir.join("salt.webp")).unwrap();
    assert_eq!(
        check("salt.webp", "old").unwrap()["salt.webp"],
        serde_json::json!(["", null])
    );
    let index = r#"{"牛奶":{"file":"milk.webp","aliases":["鲜奶"]}}"#;
    fs::write(dir.join("index.json"), index).unwrap();
    assert_eq!(check("index.json", "").unwrap()["index.json"][1], index);
    assert_eq!(p.read().unwrap().unwrap(), STOCK);
    assert!(p.relocate(&target, STOCK).unwrap());
    assert!(!dir.exists());
    let reopened = Paths::open(p.home);
    reopened
        .seed_gallery(|_| panic!("must not overwrite user gallery"))
        .unwrap();
    let dir = target.join(gallery::DIR);
    assert_eq!(fs::read_to_string(dir.join("index.json")).unwrap(), index);
    assert!(!dir.join("salt.webp").exists());
    assert_eq!(
        fs::read(dir.join(file)).unwrap(),
        fs::read(dir.join("apple.webp")).unwrap()
    );
}
#[test]
fn round_trip() {
    let (_root, mut p, target) = setup();
    let home = p.home.clone();
    assert!(p.relocate(&target, STOCK).unwrap());
    assert!(home.join("other.txt").exists());
    for name in [DATA, GUIDE, BACKUPS, gallery::DIR] {
        assert!(!home.join(name).exists())
    }
    let mut p = Paths::open(home.clone());
    assert_eq!(p.dir, target);
    assert_eq!(p.read().unwrap().as_deref(), Some(STOCK));
    assert_eq!(
        fs::read_to_string(target.join(GUIDE)).unwrap(),
        "自定义智能体说明"
    );
    assert_eq!(
        fs::read_to_string(target.join("backups/旧版/记录.json")).unwrap(),
        "history"
    );
    let next = format!("{STOCK} ");
    assert!(save(&p.dir, Some(STOCK.into()), next.clone()).unwrap());
    fs::write(target.join(DATA), STOCK).unwrap();
    assert_eq!(p.read().unwrap().as_deref(), Some(STOCK));
    assert!(p.relocate(&home, STOCK).unwrap());
    assert_eq!(Paths::open(home.clone()).dir, home);
    assert!(!target.join(DATA).exists());
}
#[test]
fn conflicts() {
    let (_root, mut p, target) = setup();
    assert!(p.relocate(&target, "stale").is_err());
    assert!(p.relocate(&p.home.join("backups/旧版"), STOCK).is_err());
    for name in [DATA, GUIDE, BACKUPS, gallery::DIR] {
        let dst = target.join(format!("conflict-{name}"));
        fs::create_dir(&dst).unwrap();
        fs::write(dst.join(name), "existing").unwrap();
        assert!(p.relocate(&dst, STOCK).is_err());
        assert_eq!(fs::read_to_string(dst.join(name)).unwrap(), "existing");
        assert_eq!(p.read().unwrap().as_deref(), Some(STOCK));
    }
}
#[test]
fn rollback_if_pointer_write_fails() {
    let (_root, mut p, target) = setup();
    fs::create_dir(p.home.join(CONFIG)).unwrap();
    fs::write(target.join("untouched.txt"), "keep").unwrap();
    assert!(p.relocate(&target, STOCK).is_err());
    assert_eq!(p.dir, p.home);
    assert_eq!(p.read().unwrap().as_deref(), Some(STOCK));
    assert_eq!(fs::read_dir(&target).unwrap().count(), 1);
    assert!(target.join("untouched.txt").exists());
}
#[test]
fn missing_destination_never_reseeds() {
    let (_root, mut p, target) = setup();
    p.relocate(&target, STOCK).unwrap();
    fs::rename(&target, target.with_extension("offline")).unwrap();
    let p = Paths::open(p.home);
    assert!(p.read().is_err());
    fs::create_dir(&target).unwrap();
    assert!(p.read().is_err());
    assert!(!target.join(DATA).exists());
    assert!(!p.home.join(DATA).exists());
}
#[test]
fn upgrades_previous_guide_but_preserves_user_edits() {
    let (_root, p, _) = setup();
    let path = p.home.join(GUIDE);
    let previous = include_str!("guide-v8.md");
    let edited = format!("{previous}\n个人备注");
    fs::write(&path, &edited).unwrap();
    p.read().unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), edited);
    fs::write(&path, previous).unwrap();
    Paths::open(p.home).read().unwrap();
    assert_eq!(
        fs::read_to_string(path).unwrap(),
        include_str!("../../../AGENT_GUIDE.md")
    );
}
#[test]
fn upgrades_bundled_guide_only() {
    let (_root, p, _) = setup();
    fs::write(p.home.join(GUIDE), include_bytes!("guide-v1.md")).unwrap();
    p.read().unwrap();
    assert_eq!(
        fs::read_to_string(p.home.join(GUIDE)).unwrap(),
        include_str!("../../../AGENT_GUIDE.md")
    );
}
