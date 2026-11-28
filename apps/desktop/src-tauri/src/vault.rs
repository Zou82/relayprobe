#[cfg(any(windows, target_os = "android", test))]
const SERVICE: &str = "com.relayprobe.desktop";

#[cfg(any(windows, target_os = "android", test))]
fn service_identifier() -> &'static str {
    SERVICE
}

pub fn initialize() -> Result<(), &'static str> {
    #[cfg(target_os = "android")]
    {
        let store =
            android_native_keyring_store::Store::new().map_err(|_| "credential_unavailable")?;
        keyring_core::set_default_store(store);
    }
    Ok(())
}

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
    entry(reference)?
        .set_password(secret)
        .map_err(|_| "credential_unavailable")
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
    keyring::Entry::new(service_identifier(), reference).map_err(|_| "credential_unavailable")
}

#[test]
fn credential_service_identity_is_stable() {
    assert_eq!(service_identifier(), "com.relayprobe.desktop");
}

#[cfg(target_os = "android")]
pub fn read(reference: &str) -> Result<Option<String>, &'static str> {
    match entry(reference)?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring_core::Error::NoEntry) => Ok(None),
        Err(_) => Err("credential_unavailable"),
    }
}

#[cfg(target_os = "android")]
pub fn write(reference: &str, secret: &str) -> Result<(), &'static str> {
    entry(reference)?
        .set_password(secret)
        .map_err(|_| "credential_unavailable")
}

#[cfg(target_os = "android")]
pub fn remove(reference: &str) -> Result<(), &'static str> {
    match entry(reference)?.delete_credential() {
        Ok(()) | Err(keyring_core::Error::NoEntry) => Ok(()),
        Err(_) => Err("credential_unavailable"),
    }
}

#[cfg(target_os = "android")]
fn entry(reference: &str) -> Result<keyring_core::Entry, &'static str> {
    keyring_core::Entry::new(service_identifier(), reference).map_err(|_| "credential_unavailable")
}

#[cfg(all(not(windows), not(target_os = "android")))]
pub fn read(_: &str) -> Result<Option<String>, &'static str> {
    Err("credential_unavailable")
}
#[cfg(all(not(windows), not(target_os = "android")))]
pub fn write(_: &str, _: &str) -> Result<(), &'static str> {
    Err("credential_unavailable")
}
#[cfg(all(not(windows), not(target_os = "android")))]
pub fn remove(_: &str) -> Result<(), &'static str> {
    Err("credential_unavailable")
}

#[cfg(all(test, windows))]
#[test]
fn windows_credential_roundtrip() {
    let reference = uuid::Uuid::new_v4().to_string();
    write(&reference, "test-secret-relayprobe").unwrap();
    let stored = read(&reference);
    remove(&reference).unwrap();
    assert!(stored
        .unwrap()
        .is_some_and(|value| value == "test-secret-relayprobe"));
    assert!(read(&reference).unwrap().is_none());
}

#[cfg(all(test, target_os = "android"))]
#[test]
fn android_credential_roundtrip() {
    initialize().unwrap();
    let reference = uuid::Uuid::new_v4().to_string();
    write(&reference, "test-secret-relayprobe").unwrap();
    let stored = read(&reference);
    remove(&reference).unwrap();
    assert!(stored
        .unwrap()
        .is_some_and(|value| value == "test-secret-relayprobe"));
    assert!(read(&reference).unwrap().is_none());
}
