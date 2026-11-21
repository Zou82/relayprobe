use crate::transport::{destination, Protocol};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Endpoint {
    pub id: String,
    pub name: String,
    pub base_url: String,
    pub protocol: Protocol,
    pub model: String,
    pub credential_ref: String,
    pub allow_local_http: bool,
    pub timeout_ms: u64,
    pub rate_card_id: Option<String>,
    pub tokenizer: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EndpointDraft {
    pub id: Option<String>,
    name: String,
    base_url: String,
    protocol: Protocol,
    model: String,
    allow_local_http: bool,
    timeout_ms: u64,
    rate_card_id: Option<String>,
    tokenizer: String,
}

impl EndpointDraft {
    pub fn into_endpoint(self, id: String, credential_ref: String) -> Result<Endpoint, &'static str> {
        if self.name.trim().is_empty() || self.name.chars().count() > 80
            || self.model.trim().is_empty() || self.model.chars().count() > 200
            || !(1_000..=600_000).contains(&self.timeout_ms) || self.base_url.len() > 2048
            || !matches!(self.tokenizer.as_str(), "o200k_base" | "cl100k_base" | "r50k_base" | "unsupported")
        {
            return Err("invalid_endpoint");
        }
        destination(&self.base_url, self.protocol, self.allow_local_http)?;
        Ok(Endpoint {
            id, credential_ref, name: self.name.trim().to_owned(), base_url: self.base_url.trim().to_owned(),
            protocol: self.protocol, model: self.model.trim().to_owned(), allow_local_http: self.allow_local_http,
            timeout_ms: self.timeout_ms, rate_card_id: self.rate_card_id, tokenizer: self.tokenizer,
        })
    }
}

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let database = Connection::open(path)?;
    database.execute_batch(
        "CREATE TABLE IF NOT EXISTS endpoints (id TEXT PRIMARY KEY, data TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, started TEXT NOT NULL, data TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS rate_cards (id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(id, version));",
    )?;
    Ok(database)
}

pub fn endpoint(database: &Connection, id: &str) -> Result<Option<Endpoint>, &'static str> {
    database.query_row("SELECT data FROM endpoints WHERE id = ?1", [id], |row| row.get::<_, String>(0))
        .optional().map_err(|_| "storage_error")?
        .map(|data| serde_json::from_str(&data).map_err(|_| "storage_error")).transpose()
}

pub fn save_endpoint(database: &Connection, endpoint: &Endpoint) -> Result<(), &'static str> {
    let data = serde_json::to_string(endpoint).map_err(|_| "storage_error")?;
    database.execute("INSERT OR REPLACE INTO endpoints (id, data) VALUES (?1, ?2)", params![endpoint.id, data])
        .map_err(|_| "storage_error")?;
    Ok(())
}

pub fn endpoints(database: &Connection) -> Result<Vec<Endpoint>, &'static str> {
    records(database, "SELECT data FROM endpoints ORDER BY rowid DESC")
}

pub fn runs(database: &Connection) -> Result<Vec<Value>, &'static str> {
    records(database, "SELECT data FROM runs ORDER BY started DESC, rowid DESC")
}

pub fn rate_cards(database: &Connection) -> Result<Vec<Value>, &'static str> {
    records(database, "SELECT data FROM rate_cards GROUP BY id HAVING version = MAX(version)")
}

fn records<T: serde::de::DeserializeOwned>(database: &Connection, query: &str) -> Result<Vec<T>, &'static str> {
    let mut statement = database.prepare(query).map_err(|_| "storage_error")?;
    let results = statement.query_map([], |row| row.get::<_, String>(0)).map_err(|_| "storage_error")?;
    results.map(|row| serde_json::from_str(&row.map_err(|_| "storage_error")?).map_err(|_| "storage_error")).collect()
}
