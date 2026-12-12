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
/// has a database. Runs before the window opens; the old app may still be open,
/// which the snapshot copy allows for.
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
    // Copy under a temporary name and rename, so a copy cut short never looks like a database.
    let partial = new_dir.join(format!("{DB_FILE}.partial"));
    let _ = fs::remove_file(&partial);
    if let Err(err) = snapshot(&old_db, &partial) {
        // Not a database SQLite can read as it is: copy the files as they are.
        eprintln!("Copying {} file by file: {err}", old_db.display());
        let _ = fs::remove_file(&partial);
        copy_files(old_dir, new_dir, &old_db, &partial)?;
    }
    fs::rename(&partial, &new_db)
}

/// Writes one self-contained copy of the database with SQLite's VACUUM INTO.
/// Changes still waiting in the -wal file are included, and the copy is taken
/// in one read, so it is whole even if the old app is still open and writing.
fn snapshot(old_db: &Path, to: &Path) -> Result<(), String> {
    use sqlx::{ConnectOptions, Connection};
    let options = sqlx::sqlite::SqliteConnectOptions::new()
        .filename(old_db)
        .read_only(true)
        .busy_timeout(std::time::Duration::from_secs(5));
    let to = to.to_str().ok_or("the new folder's path isn't valid text")?.to_owned();
    tauri::async_runtime::block_on(async move {
        let mut conn = options.connect().await.map_err(|err| err.to_string())?;
        let done = sqlx::query("VACUUM INTO ?").bind(to).execute(&mut conn).await.map(|_| ());
        let _ = conn.close().await;
        done.map_err(|err| err.to_string())
    })
}

/// The fallback: the main file first, then -wal, so the log is never older than
/// the file it belongs to. -shm is only an index SQLite rebuilds, so it stays behind.
fn copy_files(old_dir: &Path, new_dir: &Path, old_db: &Path, partial: &Path) -> io::Result<()> {
    fs::copy(old_db, partial)?;
    let wal = old_dir.join(format!("{LEGACY_DB}-wal"));
    if wal.is_file() {
        fs::copy(&wal, new_dir.join(format!("{DB_FILE}-wal")))?;
    }
    Ok(())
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
    fn copies_unreadable_old_files_as_they_are() {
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
    fn snapshot_includes_changes_still_in_the_wal() {
        use sqlx::{ConnectOptions, Connection, Row};
        let root = temp_dir("wal");
        let old = root.join(LEGACY_IDENTIFIER);
        let new = root.join("app.laisee.desktop");
        fs::create_dir_all(&old).unwrap();
        let options = sqlx::sqlite::SqliteConnectOptions::new()
            .filename(old.join("lmrp.db"))
            .create_if_missing(true)
            .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal);
        // The old app still open: its connection holds the last writes in -wal.
        let writer = tauri::async_runtime::block_on(async {
            let mut writer = options.connect().await.unwrap();
            sqlx::query("PRAGMA wal_autocheckpoint = 0").execute(&mut writer).await.unwrap();
            sqlx::query("CREATE TABLE messages (text TEXT)").execute(&mut writer).await.unwrap();
            sqlx::query("INSERT INTO messages VALUES ('hello'), ('again')").execute(&mut writer).await.unwrap();
            writer
        });
        assert!(old.join("lmrp.db-wal").metadata().unwrap().len() > 0);
        copy_database(&old, &new).unwrap();
        tauri::async_runtime::block_on(async {
            writer.close().await.unwrap();
            let mut copy = sqlx::sqlite::SqliteConnectOptions::new().filename(new.join("laisee.db")).connect().await.unwrap();
            let n: i64 = sqlx::query("SELECT COUNT(*) FROM messages").fetch_one(&mut copy).await.unwrap().get(0);
            assert_eq!(n, 2);
            copy.close().await.unwrap();
        });
        assert!(!new.join("laisee.db-wal").exists());
        assert!(!new.join("laisee.db.partial").exists());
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
