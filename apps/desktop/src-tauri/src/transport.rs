use reqwest::{header, Client};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use tokio_util::sync::CancellationToken;
use url::Url;

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Protocol {
    Chat,
    Responses,
    Messages,
}

impl Protocol {
    fn suffix(self) -> &'static str {
        match self {
            Self::Chat => "/chat/completions",
            Self::Responses => "/responses",
            Self::Messages => "/messages",
        }
    }
}

pub fn destination(base: &str, protocol: Protocol, local_http: bool) -> Result<Url, &'static str> {
    let input = base.trim();
    let (scheme, location) = input.split_once("://").ok_or("invalid_destination")?;
    if !matches!(scheme.to_ascii_lowercase().as_str(), "http" | "https")
        || location.is_empty()
        || location.starts_with('/')
        || location.split('/').next().is_some_and(|authority| authority.contains('@'))
        || input.chars().any(|c| c.is_whitespace() || matches!(c, '\\' | '?' | '#'))
    {
        return Err("invalid_destination");
    }
    let mut url = Url::parse(input).map_err(|_| "invalid_destination")?;
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if url.scheme() != "https" && !(url.scheme() == "http" && local_http && loopback) {
        return Err("invalid_destination");
    }
    let suffix = protocol.suffix();
    let path = url.path().trim_end_matches('/');
    let matched = [Protocol::Chat, Protocol::Responses, Protocol::Messages]
        .into_iter()
        .find(|candidate| path.ends_with(candidate.suffix()));
    if matched.is_some_and(|candidate| candidate != protocol) {
        return Err("protocol_mismatch");
    }
    let normalized = if matched.is_some() {
        path.to_owned()
    } else {
        format!("{}{suffix}", if path.is_empty() { "/v1" } else { path })
    };
    url.set_path(&normalized);
    Ok(url)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WireResponse {
    pub status: u16,
    pub media_type: String,
    pub request_id: Option<String>,
    pub body_text: String,
}

pub fn client() -> Result<Client, &'static str> {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .build()
        .map_err(|_| "request_failed")
}

pub(crate) fn redact_body(body: &str, secret: &str) -> String {
    let encoded = serde_json::to_string(secret).unwrap_or_default();
    let escaped = encoded.get(1..encoded.len().saturating_sub(1)).unwrap_or(secret);
    body.replace(escaped, "[REDACTED]").replace(secret, "[REDACTED]")
}

pub async fn send(
    client: &Client,
    url: &str,
    protocol: Protocol,
    body: &Value,
    secret: &str,
    timeout: Duration,
    cancellation: CancellationToken,
    progress: impl Fn(usize),
) -> Result<WireResponse, &'static str> {
    if secret.is_empty() {
        return Err("credential_missing");
    }
    let operation = async {
        let request = client.post(url).json(body).header(header::ACCEPT, "application/json, text/event-stream");
        let request = if protocol == Protocol::Messages {
            request.header("x-api-key", secret).header("anthropic-version", "2023-06-01")
        } else {
            request.bearer_auth(secret)
        };
        let mut response = request.send().await.map_err(|_| "request_failed")?;
        let status = response.status();
        if status.is_redirection() {
            return Err("redirect_refused");
        }
        let media_type = response.headers().get(header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.split(';').next())
            .filter(|value| value.trim().eq_ignore_ascii_case("text/event-stream"))
            .map_or("application/json", |_| "text/event-stream");
        let request_id = ["x-request-id", "request-id"].iter()
            .find_map(|key| response.headers().get(*key)?.to_str().ok())
            .filter(|id| !id.contains(secret) && !id.is_empty() && id.len() <= 128
                && id.bytes().all(|b| b.is_ascii_alphanumeric() || b"_.:-".contains(&b)))
            .map(str::to_owned);
        let mut bytes = Vec::new();
        if status.is_success() {
            while let Some(chunk) = response.chunk().await.map_err(|_| "request_failed")? {
                if bytes.len() + chunk.len() > 2 * 1024 * 1024 {
                    return Err("response_too_large");
                }
                bytes.extend_from_slice(&chunk);
                if !chunk.is_empty() {
                    progress(bytes.len());
                }
            }
        }
        let text = String::from_utf8(bytes).map_err(|_| "invalid_response")?;
        Ok(WireResponse {
            status: status.as_u16(), media_type: media_type.to_owned(), request_id,
            body_text: redact_body(&text, secret),
        })
    };
    tokio::select! {
        biased;
        _ = cancellation.cancelled() => Err("cancelled"),
        result = tokio::time::timeout(timeout, operation) => result.map_err(|_| "timeout")?,
    }
}
