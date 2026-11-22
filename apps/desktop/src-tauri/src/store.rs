use crate::transport::{destination, Protocol};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;

fn default_max_fingerprint_concurrency() -> u8 { 3 }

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
    #[serde(default = "default_max_fingerprint_concurrency")]
    pub max_fingerprint_concurrency: u8,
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
    #[serde(default = "default_max_fingerprint_concurrency")]
    max_fingerprint_concurrency: u8,
}

impl EndpointDraft {
    pub fn into_endpoint(self, id: String, credential_ref: String) -> Result<Endpoint, &'static str> {
        if self.name.trim().is_empty() || self.name.chars().count() > 80
            || self.model.trim().is_empty() || self.model.chars().count() > 200
            || !(1_000..=600_000).contains(&self.timeout_ms) || self.base_url.len() > 2048
            || !(1..=10).contains(&self.max_fingerprint_concurrency)
            || !matches!(self.tokenizer.as_str(), "o200k_base" | "cl100k_base" | "r50k_base" | "unsupported")
        {
            return Err("invalid_endpoint");
        }
        destination(&self.base_url, self.protocol, self.allow_local_http)?;
        Ok(Endpoint {
            id, credential_ref, name: self.name.trim().to_owned(), base_url: self.base_url.trim().to_owned(),
            protocol: self.protocol, model: self.model.trim().to_owned(), allow_local_http: self.allow_local_http,
            timeout_ms: self.timeout_ms, rate_card_id: self.rate_card_id, tokenizer: self.tokenizer,
            max_fingerprint_concurrency: self.max_fingerprint_concurrency,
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

#[cfg(test)]
mod tests {
    use super::{endpoints, save_endpoint, EndpointDraft};
    use rusqlite::Connection;

    const LEGACY_ENDPOINT: &str = r#"{
        "id":"endpoint","name":"Legacy","baseUrl":"https://relay.example","protocol":"chat",
        "model":"m","credentialRef":"vault:endpoint","allowLocalHttp":false,
        "timeoutMs":5000,"tokenizer":"unsupported"
    }"#;

    fn draft(concurrency: Option<serde_json::Value>) -> EndpointDraft {
        let mut value = serde_json::json!({
            "name": "Fixture", "baseUrl": "https://relay.example", "protocol": "chat",
            "model": "m", "allowLocalHttp": false, "timeoutMs": 5000, "tokenizer": "unsupported"
        });
        if let Some(concurrency) = concurrency {
            value["maxFingerprintConcurrency"] = concurrency;
        }
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn legacy_endpoint_records_normalize_missing_concurrency_to_three() {
        let database = Connection::open_in_memory().unwrap();
        database.execute_batch("CREATE TABLE endpoints (id TEXT PRIMARY KEY, data TEXT NOT NULL);").unwrap();
        database.execute(
            "INSERT INTO endpoints (id, data) VALUES (?1, ?2)",
            rusqlite::params!["endpoint", LEGACY_ENDPOINT],
        ).unwrap();
        let endpoint = endpoints(&database).unwrap().remove(0);
        assert_eq!(serde_json::to_value(endpoint).unwrap()["maxFingerprintConcurrency"], 3);
    }

    #[test]
    fn endpoint_store_round_trips_configured_concurrency() {
        let database = Connection::open_in_memory().unwrap();
        database.execute_batch("CREATE TABLE endpoints (id TEXT PRIMARY KEY, data TEXT NOT NULL);").unwrap();
        let endpoint = draft(Some(7.into())).into_endpoint("id".into(), "key".into()).unwrap();
        save_endpoint(&database, &endpoint).unwrap();
        let saved = endpoints(&database).unwrap().remove(0);
        assert_eq!(serde_json::to_value(saved).unwrap()["maxFingerprintConcurrency"], 7);
    }

    #[test]
    fn endpoint_drafts_default_to_three_and_accept_the_inclusive_range() {
        let endpoint = draft(None).into_endpoint("id".into(), "key".into()).unwrap();
        assert_eq!(serde_json::to_value(endpoint).unwrap()["maxFingerprintConcurrency"], 3);

        for value in [1, 10] {
            let endpoint = draft(Some(value.into())).into_endpoint("id".into(), "key".into()).unwrap();
            assert_eq!(serde_json::to_value(endpoint).unwrap()["maxFingerprintConcurrency"], value);
        }
    }

    #[test]
    fn endpoint_drafts_reject_concurrency_outside_the_inclusive_range() {
        for value in [0, 11] {
            assert!(matches!(draft(Some(value.into())).into_endpoint("id".into(), "key".into()), Err("invalid_endpoint")));
        }
        assert!(serde_json::from_value::<EndpointDraft>(serde_json::json!({
            "name": "Fixture", "baseUrl": "https://relay.example", "protocol": "chat",
            "model": "m", "allowLocalHttp": false, "timeoutMs": 5000, "tokenizer": "unsupported",
            "maxFingerprintConcurrency": 1.5
        })).is_err());
    }
}
