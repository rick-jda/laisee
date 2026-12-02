//! API keys for model servers, kept in the system keychain (Keychain on macOS,
//! Credential Manager on Windows, Secret Service on Linux). They never touch
//! the database, so they can't end up in an export, a backup of lmrp.db or a
//! log. Errors never include the key itself.

use keyring::{Entry, Error};

/// Keychain service name; each connection profile is one account under it.
const SERVICE: &str = "app.lmrp.desktop";

fn entry(profile_id: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, &format!("connection:{profile_id}")).map_err(describe)
}

fn describe(err: Error) -> String {
    format!("Couldn't use the system keychain: {err}")
}

/// The saved key for a connection, or nothing when it has none.
#[tauri::command]
pub fn get_api_key(profile_id: String) -> Result<Option<String>, String> {
    match entry(&profile_id)?.get_password() {
        Ok(key) => Ok(Some(key)),
        Err(Error::NoEntry) => Ok(None),
        Err(err) => Err(describe(err)),
    }
}

/// Saves a connection's key. An empty key removes it.
#[tauri::command]
pub fn set_api_key(profile_id: String, key: String) -> Result<(), String> {
    let entry = entry(&profile_id)?;
    let key = key.trim();
    if key.is_empty() {
        return match entry.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(err) => Err(describe(err)),
        };
    }
    entry.set_password(key).map_err(describe)
}
