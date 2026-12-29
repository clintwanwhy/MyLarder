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
fn round_trip() {
    let (_root, mut p, target) = setup();
    let home = p.home.clone();
    assert!(p.relocate(&target, STOCK).unwrap());
    assert!(home.join("other.txt").exists());
    for name in [DATA, GUIDE, BACKUPS] {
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
    for name in [DATA, GUIDE, BACKUPS] {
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
fn upgrades_bundled_guide_only() {
    let (_root, p, _) = setup();
    fs::write(p.home.join(GUIDE), include_bytes!("guide-v1.md")).unwrap();
    p.read().unwrap();
    assert_eq!(
        fs::read_to_string(p.home.join(GUIDE)).unwrap(),
        include_str!("../../../AGENT_GUIDE.md")
    );
}
