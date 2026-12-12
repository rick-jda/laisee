//! Transactions for the repository's multi-statement writes.
//!
//! tauri-plugin-sql has no transaction primitive: its JS API runs every
//! execute on the connection pool, so a BEGIN sent from JS would not hold
//! across calls. The repository builds its destructive writes as fully
//! escaped SQL strings — its own generated ids, indices and JSON documents,
//! with text quoted SQL-side — and sends them here as one batch, which runs
//! on one dedicated connection inside a real transaction: an error or a
//! crash leaves either all of a batch or none of it.
//!
//! The dedicated pool is separate from the plugin's so a transaction never
//! interleaves with the plugin's own executes; SQLite's file locks serialize
//! the two writers, and the busy timeout lets one wait for the other instead
//! of failing.

use std::sync::Mutex;
use std::time::Duration;

use sqlx::sqlite::{SqliteConnectOptions, SqlitePool, SqlitePoolOptions};
use tauri::{AppHandle, Manager, Runtime};

/// The repository's database file, in the app's config folder: the same file
/// the SQL plugin serves for `sqlite:laisee.db` (the plugin resolves that
/// against app_config_dir too). Built once; `SqlitePool` is cheap to clone.
static POOL: Mutex<Option<SqlitePool>> = Mutex::new(None);

/// One statement of a transaction. Values are already inside the SQL text.
#[derive(serde::Deserialize)]
pub struct Statement {
    pub sql: String,
}

fn pool<R: Runtime>(app: &AppHandle<R>) -> Result<SqlitePool, String> {
    let mut guard = POOL.lock().map_err(|_| "The database pool lock was poisoned.")?;
    if let Some(existing) = &*guard {
        return Ok(existing.clone());
    }
    let dir = app.path().app_config_dir().map_err(|err| err.to_string())?;
    let options = SqliteConnectOptions::new()
        .filename(dir.join(crate::legacy::DB_FILE))
        .busy_timeout(Duration::from_secs(10))
        // sqlx turns foreign keys on for every connection by default, and the
        // plugin's own pool (from the sqlite: URL) gets that default too. Said
        // here so the migrations' ON DELETE rules are known to be in force.
        .foreign_keys(true);
    // connect_lazy does no I/O, so nothing waits on the lock but this setup.
    let pool = SqlitePoolOptions::new().max_connections(1).connect_lazy_with(options);
    *guard = Some(pool.clone());
    Ok(pool)
}

/// Runs a batch of statements as one transaction, in order, on one
/// connection. The first failure rolls the whole batch back.
#[tauri::command]
pub async fn db_transaction<R: Runtime>(app: AppHandle<R>, statements: Vec<Statement>) -> Result<(), String> {
    if statements.is_empty() {
        return Ok(());
    }
    let pool = pool(&app)?;
    let mut tx = pool.begin().await.map_err(|err| err.to_string())?;
    for statement in &statements {
        // The strings come from repo.ts, which escapes every embedded value
        // (see its lit()); this is the audited-dynamic-SQL allowance.
        sqlx::query(sqlx::AssertSqlSafe(statement.sql.clone()))
            .execute(&mut *tx)
            .await
            .map_err(|err| format!("{err} — in: {}", statement.sql))?;
    }
    tx.commit().await.map_err(|err| err.to_string())?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use sqlx::sqlite::SqliteConnectOptions;
    use sqlx::{ConnectOptions, Connection, Row};

    /// The plugin opens `sqlite:laisee.db` with sqlx's defaults; this checks
    /// those defaults still enforce foreign keys after a sqlx upgrade.
    #[test]
    fn plugin_connections_enforce_foreign_keys() {
        let path = std::env::temp_dir().join(format!("laisee-fk-{}.db", std::process::id()));
        let url = format!("sqlite:{}?mode=rwc", path.display());
        tauri::async_runtime::block_on(async {
            let options: SqliteConnectOptions = url.parse().unwrap();
            let mut conn = options.connect().await.unwrap();
            let on: i64 = sqlx::query("PRAGMA foreign_keys").fetch_one(&mut conn).await.unwrap().get(0);
            assert_eq!(on, 1);
            conn.close().await.unwrap();
        });
        let _ = std::fs::remove_file(&path);
    }
}
