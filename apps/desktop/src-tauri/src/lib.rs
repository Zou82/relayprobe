pub mod transport;
mod store;
mod vault;

use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::Value;
use std::{collections::HashMap, io::Write, sync::Mutex, time::Duration};
use store::{Endpoint, EndpointDraft};
use tauri::{ipc::Channel, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FsExt, OpenOptions};
use tokio_util::sync::CancellationToken;
use transport::{destination, Protocol, WireResponse};
use uuid::Uuid;

struct AppState {
    database: Mutex<Connection>,
    client: reqwest::Client,
    active: Mutex<HashMap<String, CancellationToken>>,
}

type AppResult<T> = Result<T, &'static str>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WireRequest {
    request_id: String,
    profile_id: String,
    url: String,
    protocol: Protocol,
    timeout_ms: u64,
    body: Value,
}

#[tauri::command]
async fn send_probe(state: State<'_, AppState>, request: WireRequest, on_progress: Channel<usize>) -> AppResult<WireResponse> {
    let (url, secret) = {
        let database = state.database.lock().map_err(|_| "storage_error")?;
        let profile = store::endpoint(&database, &request.profile_id)?.ok_or("endpoint_changed")?;
        let url = destination(&profile.base_url, profile.protocol, profile.allow_local_http)?;
        if url.as_str() != request.url || profile.protocol != request.protocol || profile.timeout_ms != request.timeout_ms
            || request.body.get("model").and_then(Value::as_str) != Some(profile.model.as_str())
        {
            return Err("endpoint_changed");
        }
        let secret = vault::read(&profile.credential_ref)?.ok_or("credential_missing")?;
        (url, secret)
    };
    let token = CancellationToken::new();
    {
        let mut active = state.active.lock().map_err(|_| "request_failed")?;
        if active.contains_key(&request.request_id) { return Err("request_failed"); }
        active.insert(request.request_id.clone(), token.clone());
    }
    let result = transport::send(&state.client, url.as_str(), request.protocol, &request.body, &secret,
        Duration::from_millis(request.timeout_ms), token, |bytes| { let _ = on_progress.send(bytes); }).await;
    state.active.lock().map_err(|_| "request_failed")?.remove(&request.request_id);
    result
}

#[tauri::command]
fn cancel_request(state: State<'_, AppState>, request_id: String) -> AppResult<()> {
    if let Some(token) = state.active.lock().map_err(|_| "request_failed")?.get(&request_id) { token.cancel(); }
    Ok(())
}

fn seal(value: Value, secret: &str) -> Value {
    match value {
        Value::String(text) => Value::String(text.replace(secret, "[REDACTED]")),
        Value::Array(items) => Value::Array(items.into_iter().map(|item| seal(item, secret)).collect()),
        Value::Object(fields) => Value::Object(fields.into_iter().filter_map(|(key, value)| {
            if matches!(key.to_ascii_lowercase().as_str(), "authorization" | "proxy-authorization" | "x-api-key" | "apikey" | "api_key" | "cookie" | "set-cookie" | "credentialref" | "password" | "secret") { return None; }
            Some((key.replace(secret, "[REDACTED]"), seal(value, secret)))
        }).collect()),
        other => other,
    }
}

#[tauri::command]
fn seal_evidence(state: State<'_, AppState>, profile_id: String, value: Value) -> AppResult<Value> {
    let database = state.database.lock().map_err(|_| "storage_error")?;
    let profile = store::endpoint(&database, &profile_id)?.ok_or("credential_missing")?;
    let secret = vault::read(&profile.credential_ref)?.ok_or("credential_missing")?;
    Ok(seal(value, &secret))
}

#[tauri::command]
fn save_endpoint(state: State<'_, AppState>, endpoint: EndpointDraft, new_key: Option<String>) -> AppResult<Endpoint> {
    let database = state.database.lock().map_err(|_| "storage_error")?;
    let old = match &endpoint.id {
        Some(id) => Some(store::endpoint(&database, id)?.ok_or("endpoint_changed")?),
        None => None,
    };
    let id = old.as_ref().map_or_else(|| Uuid::new_v4().to_string(), |profile| profile.id.clone());
    let reference = old.as_ref().map_or_else(|| Uuid::new_v4().to_string(), |profile| profile.credential_ref.clone());
    let profile = endpoint.into_endpoint(id, reference)?;
    let previous_secret = vault::read(&profile.credential_ref)?;
    if let Some(secret) = &new_key {
        if secret.is_empty() || secret.len() > 2048 || !secret.bytes().all(|b| (0x21..=0x7e).contains(&b)) { return Err("invalid_credential"); }
    } else {
        let old_origin = old.as_ref().map(|e| destination(&e.base_url, e.protocol, e.allow_local_http).map(|url| url.origin())).transpose()?;
        let new_origin = destination(&profile.base_url, profile.protocol, profile.allow_local_http)?.origin();
        if previous_secret.is_none() || old_origin != Some(new_origin) { return Err("credential_required"); }
    }
    if let Some(secret) = new_key.as_deref() {
        vault::write(&profile.credential_ref, secret)?;
    }
    if let Err(error) = store::save_endpoint(&database, &profile) {
        if new_key.is_some() {
            match previous_secret.as_deref() {
                Some(secret) => vault::write(&profile.credential_ref, secret)?,
                None => vault::remove(&profile.credential_ref)?,
            }
        }
        return Err(error);
    }
    Ok(profile)
}

#[tauri::command]
fn list_endpoints(state: State<'_, AppState>) -> AppResult<Vec<Endpoint>> {
    let database = state.database.lock().map_err(|_| "storage_error")?;
    store::endpoints(&database)
}

#[tauri::command]
fn delete_endpoint(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let database = state.database.lock().map_err(|_| "storage_error")?;
    if let Some(endpoint) = store::endpoint(&database, &id)? { vault::remove(&endpoint.credential_ref)?; }
    database.execute("DELETE FROM endpoints WHERE id = ?1", [&id]).map_err(|_| "storage_error")?;
    Ok(())
}

#[tauri::command]
fn remove_credential(state: State<'_, AppState>, endpoint_id: String) -> AppResult<()> {
    let database = state.database.lock().map_err(|_| "storage_error")?;
    let profile = store::endpoint(&database, &endpoint_id)?.ok_or("endpoint_changed")?;
    vault::remove(&profile.credential_ref)
}

#[tauri::command]
fn save_run(state: State<'_, AppState>, mut run: Value) -> AppResult<()> {
    let database = state.database.lock().map_err(|_| "storage_error")?;
    if run.get("schemaVersion").and_then(Value::as_u64) != Some(1) { return Err("invalid_run"); }
    let id = run.get("id").and_then(Value::as_str).filter(|id| Uuid::parse_str(id).is_ok()).ok_or("invalid_run")?.to_owned();
    let started = run.get("startedAt").and_then(Value::as_str).filter(|value| value.len() <= 64).ok_or("invalid_run")?.to_owned();
    for profile in store::endpoints(&database)? {
        if let Some(secret) = vault::read(&profile.credential_ref)? { run = seal(run, &secret); }
    }
    let fields = run.as_object_mut().ok_or("invalid_run")?;
    fields.retain(|key, _| matches!(key.as_str(), "schemaVersion" | "id" | "check" | "status" | "startedAt" | "finishedAt" | "timeZone" | "targets" | "version" | "parameters" | "estimatedRequests" | "actualRequests" | "requests" | "evidence"));
    let data = serde_json::to_string(&run).map_err(|_| "storage_error")?;
    if data.len() > 16 * 1024 * 1024 { return Err("invalid_run"); }
    database.execute("INSERT OR REPLACE INTO runs (id, started, data) VALUES (?1, ?2, ?3)", params![id, started, data]).map_err(|_| "storage_error")?;
    Ok(())
}

#[tauri::command]
fn list_runs(state: State<'_, AppState>) -> AppResult<Vec<Value>> {
    let database = state.database.lock().map_err(|_| "storage_error")?;
    store::runs(&database)
}

#[tauri::command]
fn clear_runs(state: State<'_, AppState>) -> AppResult<()> {
    state.database.lock().map_err(|_| "storage_error")?.execute("DELETE FROM runs", []).map_err(|_| "storage_error")?;
    Ok(())
}

#[tauri::command]
fn save_rate_card(state: State<'_, AppState>, mut card: Value) -> AppResult<Value> {
    let database = state.database.lock().map_err(|_| "storage_error")?;
    let id = card.get("id").and_then(Value::as_str)
        .filter(|id| Uuid::parse_str(id).is_ok()).ok_or("invalid_rate_card")?.to_owned();
    let version: i64 = database.query_row("SELECT COALESCE(MAX(version), 0) + 1 FROM rate_cards WHERE id = ?1", [&id], |row| row.get(0))
        .map_err(|_| "storage_error")?;
    card["version"] = Value::from(version);
    for profile in store::endpoints(&database)? {
        if let Some(secret) = vault::read(&profile.credential_ref)? {
            if seal(card.clone(), &secret) != card { return Err("invalid_rate_card"); }
        }
    }
    let data = card.to_string();
    if data.len() > 8 * 1024 { return Err("invalid_rate_card"); }
    database.execute("INSERT INTO rate_cards (id, version, data) VALUES (?1, ?2, ?3)", params![id, version, data]).map_err(|_| "storage_error")?;
    Ok(card)
}

#[tauri::command]
fn list_rate_cards(state: State<'_, AppState>) -> AppResult<Vec<Value>> {
    let database = state.database.lock().map_err(|_| "storage_error")?;
    store::rate_cards(&database)
}

#[tauri::command]
fn delete_rate_card(state: State<'_, AppState>, id: String) -> AppResult<()> {
    state.database.lock().map_err(|_| "storage_error")?.execute("DELETE FROM rate_cards WHERE id = ?1", [&id]).map_err(|_| "storage_error")?;
    Ok(())
}

#[tauri::command]
async fn export_file(app: tauri::AppHandle, state: State<'_, AppState>, name: String, mut contents: String) -> AppResult<&'static str> {
    validate_export(&name, &contents)?;
    {
        let database = state.database.lock().map_err(|_| "storage_error")?;
        for profile in store::endpoints(&database)? {
            if let Some(secret) = vault::read(&profile.credential_ref)? { contents = transport::redact_body(&contents, &secret); }
        }
    }
    let file = app.dialog().file().set_file_name(name).blocking_save_file();
    let Some(path) = file else { return Ok("cancelled"); };
    let mut options = OpenOptions::new();
    options.read(false).write(true).create(true).truncate(true);
    let mut output = app.fs().open(path, options).map_err(|_| "export_failed")?;
    output.write_all(contents.as_bytes()).map_err(|_| "export_failed")?;
    Ok("saved")
}

fn validate_export(name: &str, contents: &str) -> AppResult<()> {
    if name.len() > 128 || name.contains(['/', '\\', ':']) || name.starts_with('.')
        || ![".txt", ".md", ".json"].iter().any(|extension| name.ends_with(extension))
        || contents.len() > 16 * 1024 * 1024
    {
        return Err("invalid_export");
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            vault::initialize().map_err(std::io::Error::other)?;
            let directory = app.path().app_data_dir()?;
            std::fs::create_dir_all(&directory)?;
            let database = store::open(&directory.join("relayprobe.sqlite"))?;
            app.manage(AppState { database: Mutex::new(database), client: transport::client()?, active: Mutex::default() });
            let config = &app.config().app.windows[0];
            tauri::WebviewWindowBuilder::from_config(app, config)?
                .on_navigation(|url| {
                    let local = url.scheme() == "http" && url.host_str() == Some("tauri.localhost") && url.port().is_none();
                    let dev = cfg!(debug_assertions) && url.scheme() == "http" && url.host_str() == Some("127.0.0.1") && url.port() == Some(1420);
                    local || dev
                })
                .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![send_probe, cancel_request, seal_evidence, save_endpoint, list_endpoints,
            delete_endpoint, remove_credential, save_run, list_runs, clear_runs, export_file,
            save_rate_card, list_rate_cards, delete_rate_card])
        .run(tauri::generate_context!())
        .expect("RelayProbe desktop initialization failed");
}

#[cfg(test)]
mod export_tests {
    use super::validate_export;

    #[test]
    fn accepts_supported_report_names_within_size_limit() {
        assert_eq!(validate_export("report.txt", "text"), Ok(()));
        assert_eq!(validate_export("report.md", "markdown"), Ok(()));
        assert_eq!(validate_export("report.json", "json"), Ok(()));
    }

    #[test]
    fn rejects_unsafe_names_and_unsupported_extensions() {
        for name in ["../report.json", "folder\\report.json", "report.csv", ".report.json"] {
            assert_eq!(validate_export(name, "data"), Err("invalid_export"), "{name}");
        }
    }

    #[test]
    fn rejects_names_and_contents_over_their_byte_limits() {
        let long_name = format!("{}.json", "a".repeat(124));
        let large_contents = "a".repeat(16 * 1024 * 1024 + 1);
        assert_eq!(validate_export(&long_name, ""), Err("invalid_export"));
        assert_eq!(validate_export("report.json", &large_contents), Err("invalid_export"));
        assert_eq!(validate_export("report.json", &"a".repeat(16 * 1024 * 1024)), Ok(()));
    }
}
