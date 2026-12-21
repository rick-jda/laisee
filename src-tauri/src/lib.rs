use tauri_plugin_sql::{Migration, MigrationKind};

mod db;
mod legacy;
mod secrets;

/// Database file name, relative to the app's own data folder.
/// Must match `DB_URL` in src/db/connect.ts.
const DB_URL: &str = "sqlite:laisee.db";

fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "connection profiles, stories and messages",
            sql: include_str!("../migrations/0001_init.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "characters, personas and narrative cards",
            sql: include_str!("../migrations/0002_characters_and_cards.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "chronicle and draft cards",
            sql: include_str!("../migrations/0003_chronicle.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "tone and mood overrides",
            sql: include_str!("../migrations/0004_tone_and_mood.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "rename LMRP to LAISEE",
            sql: include_str!("../migrations/0005_rename_to_laisee.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "character expressions",
            sql: include_str!("../migrations/0006_expressions.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "persona portraits and expressions",
            sql: include_str!("../migrations/0007_persona_portraits.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "linked NPC cards and NPC portraits",
            sql: include_str!("../migrations/0008_linked_npcs.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "sprites for the visual novel view",
            sql: include_str!("../migrations/0009_sprites.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "whose thoughts the thoughts box follows",
            sql: include_str!("../migrations/0010_thoughts_focus.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 11,
            description: "character forms",
            sql: include_str!("../migrations/0011_forms.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 12,
            description: "sprite lighting for locations",
            sql: include_str!("../migrations/0012_sprite_lighting.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 13,
            description: "sprite framing",
            sql: include_str!("../migrations/0013_sprite_framing.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 14,
            description: "dynamic shots",
            sql: include_str!("../migrations/0014_dynamic_shots.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 15,
            description: "genre cards",
            sql: include_str!("../migrations/0015_genre_cards.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 16,
            description: "side character mode",
            sql: include_str!("../migrations/0016_side_character_mode.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 17,
            description: "one characters type with story cast",
            sql: include_str!("../migrations/0017_unified_characters.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 18,
            description: "chronicle entries follow chat branches",
            sql: include_str!("../migrations/0018_chronicle_branches.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 19,
            description: "chronicle catch-up, versions and recap",
            sql: include_str!("../migrations/0019_chronicle_upkeep.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 20,
            description: "sampler settings per connection",
            sql: include_str!("../migrations/0020_samplers.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 21,
            description: "core sprites",
            sql: include_str!("../migrations/0021_core_sprites.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 22,
            description: "campaign ids and campaign-specific details",
            sql: include_str!("../migrations/0022_campaign_details.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 23,
            description: "campaign-specific details on narrative cards",
            sql: include_str!("../migrations/0023_card_campaign_details.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 24,
            description: "sequels link back to their prequel",
            sql: include_str!("../migrations/0024_sequels.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 25,
            description: "point of view per story",
            sql: include_str!("../migrations/0025_point_of_view.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 26,
            description: "location title cards",
            sql: include_str!("../migrations/0026_title_cards.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 27,
            description: "sequel recap, relationships and open threads cards",
            sql: include_str!("../migrations/0027_sequel_parts.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 28,
            description: "narrative arc and trope cards",
            sql: include_str!("../migrations/0028_arcs_and_tropes.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 29,
            description: "lookup indexes and a unique NPC backup",
            sql: include_str!("../migrations/0029_lookup_indexes.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 30,
            description: "right now scene sheets",
            sql: include_str!("../migrations/0030_scene_sheets.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 31,
            description: "random event cards",
            sql: include_str!("../migrations/0031_random_events.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, migrations())
                .build(),
        )
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            legacy::migrate_data(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::db_transaction,
            secrets::get_api_key,
            secrets::set_api_key,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LAISEE");
}
