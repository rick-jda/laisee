//! API keys for model servers, kept in the system keychain (Keychain on macOS,
//! Credential Manager on Windows, Secret Service on Linux). They never touch
//! the database, so they can't end up in an export, a backup of laisee.db or a
//! log. Errors never include the key itself.

use std::sync::{Mutex, MutexGuard};

use keyring::{Entry, Error};

/// Keychain reads and writes take turns. Reading a key saved before the rename
/// moves it (read old, save new, delete old), and clearing a key deletes both;
/// interleaved, a read could save a key back just after it was cleared.
static KEYCHAIN: Mutex<()> = Mutex::new(());

fn keychain_turn() -> MutexGuard<'static, ()> {
    // A panic while holding the lock leaves nothing half-done worth refusing over.
    KEYCHAIN.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Keychain service name; each connection profile is one account under it.
const SERVICE: &str = "app.laisee.desktop";
/// The service name from before the app was renamed from LMRP. Keys saved
/// under it are moved to `SERVICE` the first time they're read.
const LEGACY_SERVICE: &str = crate::legacy::LEGACY_IDENTIFIER;

fn entry(profile_id: &str) -> Result<Entry, String> {
    entry_in(SERVICE, profile_id)
}

fn entry_in(service: &str, profile_id: &str) -> Result<Entry, String> {
    Entry::new(service, &format!("connection:{profile_id}")).map_err(describe)
}

/// A key saved before the rename, copied under the new name. The old entry is
/// removed only once the copy is saved, so a failure never loses the key.
fn take_legacy_key(profile_id: &str) -> Result<Option<String>, String> {
    let old = entry_in(LEGACY_SERVICE, profile_id)?;
    let key = match old.get_password() {
        Ok(key) => key,
        Err(Error::NoEntry) => return Ok(None),
        Err(err) => return Err(describe(err)),
    };
    if entry(profile_id)?.set_password(&key).is_ok() {
        let _ = old.delete_credential();
    }
    Ok(Some(key))
}

fn describe(err: Error) -> String {
    format!("Couldn't use the system keychain: {err}")
}

/// The saved key for a connection, or nothing when it has none.
#[tauri::command]
pub fn get_api_key(profile_id: String) -> Result<Option<String>, String> {
    let _turn = keychain_turn();
    match entry(&profile_id)?.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(Error::NoEntry) => take_legacy_key(&profile_id),
        Err(err) => Err(describe(err)),
    }
}

/// Saves a connection's key. An empty key removes it.
#[tauri::command]
pub fn set_api_key(profile_id: String, key: String) -> Result<(), String> {
    let _turn = keychain_turn();
    let entry = entry(&profile_id)?;
    let key = key.trim();
    if key.is_empty() {
        // Also clear a key saved before the rename, so it can't come back.
        let _ = entry_in(LEGACY_SERVICE, &profile_id).map(|old| old.delete_credential());
        return match entry.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(err) => Err(describe(err)),
        };
    }
    entry.set_password(key).map_err(describe)
}
