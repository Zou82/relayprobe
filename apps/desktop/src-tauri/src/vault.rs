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

#[cfg(not(windows))]
pub fn read(_: &str) -> Result<Option<String>, &'static str> { Err("credential_unavailable") }
#[cfg(not(windows))]
pub fn write(_: &str, _: &str) -> Result<(), &'static str> { Err("credential_unavailable") }
#[cfg(not(windows))]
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
