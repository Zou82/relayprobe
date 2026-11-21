#[cfg(windows)]
pub fn read(reference: &str) -> Result<Option<String>, &'static str> {
    match entry(reference)?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err("credential_unavailable"),
    }
}

#[cfg(windows)]
pub fn write(reference: &str, secret: &str) -> Result<(), &'static str> {
    entry(reference)?.set_password(secret).map_err(|_| "credential_unavailable")
}

#[cfg(windows)]
pub fn remove(reference: &str) -> Result<(), &'static str> {
    match entry(reference)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("credential_unavailable"),
    }
}

#[cfg(windows)]
fn entry(reference: &str) -> Result<keyring::Entry, &'static str> {
    keyring::Entry::new("com.relayprobe.desktop", reference).map_err(|_| "credential_unavailable")
}

#[cfg(not(any(windows, target_os = "android")))]
pub fn read(_: &str) -> Result<Option<String>, &'static str> { Err("credential_unavailable") }
#[cfg(not(any(windows, target_os = "android")))]
pub fn write(_: &str, _: &str) -> Result<(), &'static str> { Err("credential_unavailable") }
#[cfg(not(any(windows, target_os = "android")))]
pub fn remove(_: &str) -> Result<(), &'static str> { Err("credential_unavailable") }

#[cfg(all(test, windows))]
#[test]
fn windows_credential_roundtrip() {
    let reference = uuid::Uuid::new_v4().to_string();
    write(&reference, "test-secret-relayprobe").unwrap();
    let stored = read(&reference);
    remove(&reference).unwrap();
    assert!(stored.unwrap().is_some_and(|value| value == "test-secret-relayprobe"));
    assert!(read(&reference).unwrap().is_none());
}
#[cfg(not(target_os = "android"))]
pub struct Vault;

#[cfg(not(target_os = "android"))]
impl Vault {
    pub fn read(&self, reference: &str) -> Result<Option<String>, &'static str> { read(reference) }
    pub fn write(&self, reference: &str, secret: &str) -> Result<(), &'static str> { write(reference, secret) }
    pub fn remove(&self, reference: &str) -> Result<(), &'static str> { remove(reference) }
}

#[cfg(target_os = "android")]
mod android {
    use serde::Deserialize;
    use serde_json::{json, Value};
    use tauri::{plugin::{Builder, PluginHandle, TauriPlugin}, Manager, Wry};

    #[derive(Clone)]
    pub struct Vault(PluginHandle<Wry>);

    #[derive(Deserialize)]
    struct Credential {
        secret: Option<String>,
    }

    pub fn plugin() -> TauriPlugin<Wry> {
        Builder::new("relay-vault").setup(|app, api| {
            let handle = api.register_android_plugin("com.relayprobe.desktop", "VaultPlugin")?;
            app.manage(Vault(handle));
            Ok(())
        }).build()
    }

    impl Vault {
        pub fn read(&self, reference: &str) -> Result<Option<String>, &'static str> {
            self.0.run_mobile_plugin::<Credential>("readCredential", json!({ "reference": reference }))
                .map(|value| value.secret).map_err(|_| "credential_unavailable")
        }

        pub fn write(&self, reference: &str, secret: &str) -> Result<(), &'static str> {
            self.0.run_mobile_plugin::<Value>("writeCredential", json!({ "reference": reference, "secret": secret }))
                .map(|_| ()).map_err(|_| "credential_unavailable")
        }

        pub fn remove(&self, reference: &str) -> Result<(), &'static str> {
            self.0.run_mobile_plugin::<Value>("removeCredential", json!({ "reference": reference }))
                .map(|_| ()).map_err(|_| "credential_unavailable")
        }
    }
}

#[cfg(target_os = "android")]
pub use android::{plugin, Vault};
