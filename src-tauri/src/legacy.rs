//! Carries a player's data over from when the app was called LMRP.
//!
//! The app's identifier changed from `app.lmrp.desktop` to `app.laisee.desktop`,
//! which moves its data folder, and the database file changed from `lmrp.db` to
//! `laisee.db`. On the first launch after the rename, the old database is
//! copied into the new folder under the new name. The old folder is left as it
//! was, as a backup; nothing is deleted.
//!
//! API keys in the system keychain are carried over separately, the first time
//! each one is read (see `secrets.rs`).

use std::fs;
use std::io;
use std::path::Path;

use tauri::{AppHandle, Manager, Runtime};

/// The identifier the app had before the rename; its data folder was named after it.
pub const LEGACY_IDENTIFIER: &str = "app.lmrp.desktop";
const LEGACY_DB: &str = "lmrp.db";
/// Must match `DB_URL` in lib.rs.
pub const DB_FILE: &str = "laisee.db";

/// Copies the old database into the new data folder, unless the new one already
/// has a database. Runs before the window opens, so nothing has the files open.
pub fn migrate_data<R: Runtime>(app: &AppHandle<R>) {
    let Ok(new_dir) = app.path().app_config_dir() else {
        return;
    };
    let old_dir = new_dir.with_file_name(LEGACY_IDENTIFIER);
    if let Err(err) = copy_database(&old_dir, &new_dir) {
        // The app still opens, with an empty library; the old files are untouched.
        eprintln!(
            "Couldn't carry over stories from {}: {err}",
            old_dir.display()
        );
    }
}

fn copy_database(old_dir: &Path, new_dir: &Path) -> io::Result<()> {
    let old_db = old_dir.join(LEGACY_DB);
    let new_db = new_dir.join(DB_FILE);
    if new_db.exists() || !old_db.is_file() {
        return Ok(());
    }
    fs::create_dir_all(new_dir)?;
    // SQLite's side files: any changes not yet written into the main file live in -wal.
    for suffix in ["-wal", "-shm"] {
        let old = old_dir.join(format!("{LEGACY_DB}{suffix}"));
        if old.is_file() {
            fs::copy(&old, new_dir.join(format!("{DB_FILE}{suffix}")))?;
        }
    }
    // Copy under a temporary name and rename, so a copy cut short never looks like a database.
    let partial = new_dir.join(format!("{DB_FILE}.partial"));
    fs::copy(&old_db, &partial)?;
    fs::rename(&partial, &new_db)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("laisee-legacy-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn copies_old_database_and_side_files() {
        let root = temp_dir("copy");
        let old = root.join(LEGACY_IDENTIFIER);
        let new = root.join("app.laisee.desktop");
        fs::create_dir_all(&old).unwrap();
        fs::write(old.join("lmrp.db"), b"main").unwrap();
        fs::write(old.join("lmrp.db-wal"), b"wal").unwrap();
        copy_database(&old, &new).unwrap();
        assert_eq!(fs::read(new.join("laisee.db")).unwrap(), b"main");
        assert_eq!(fs::read(new.join("laisee.db-wal")).unwrap(), b"wal");
        assert!(!new.join("laisee.db-shm").exists());
        assert!(!new.join("laisee.db.partial").exists());
        // The old files are kept as a backup.
        assert!(old.join("lmrp.db").exists());
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn never_overwrites_a_new_database() {
        let root = temp_dir("keep");
        let old = root.join(LEGACY_IDENTIFIER);
        let new = root.join("app.laisee.desktop");
        fs::create_dir_all(&old).unwrap();
        fs::create_dir_all(&new).unwrap();
        fs::write(old.join("lmrp.db"), b"old").unwrap();
        fs::write(new.join("laisee.db"), b"new").unwrap();
        copy_database(&old, &new).unwrap();
        assert_eq!(fs::read(new.join("laisee.db")).unwrap(), b"new");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn does_nothing_without_an_old_database() {
        let root = temp_dir("none");
        let new = root.join("app.laisee.desktop");
        copy_database(&root.join(LEGACY_IDENTIFIER), &new).unwrap();
        assert!(!new.exists());
        fs::remove_dir_all(&root).unwrap();
    }
}
