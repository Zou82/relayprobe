use relayprobe::transport::{client, send, Protocol};
use serde_json::json;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::Duration;
use tokio_util::sync::CancellationToken;

fn mock(handler: impl FnOnce(TcpStream) + Send + 'static) -> (String, std::thread::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let task = std::thread::spawn(move || handler(listener.accept().unwrap().0));
    (url, task)
}

fn headers(socket: &mut TcpStream) -> String {
    let mut bytes = Vec::new();
    while !bytes.ends_with(b"\r\n\r\n") {
        let mut byte = [0];
        socket.read_exact(&mut byte).unwrap();
        bytes.push(byte[0]);
    }
    let headers = String::from_utf8(bytes).unwrap().to_ascii_lowercase();
    let length = headers.lines().find_map(|line| {
        line.strip_prefix("content-length:")?.trim().parse::<usize>().ok()
    }).unwrap_or(0);
    socket.read_exact(&mut vec![0; length]).unwrap();
    headers
}

#[tokio::test]
async fn uses_protocol_auth_and_redacts_a_chunked_response() {
    for protocol in [Protocol::Chat, Protocol::Responses, Protocol::Messages] {
        let (url, task) = mock(move |mut socket| {
            let request = headers(&mut socket);
            if protocol == Protocol::Messages {
                assert!(request.contains("x-api-key: test-secret-relayprobe\r\n"));
                assert!(request.contains("anthropic-version: 2023-06-01\r\n"));
                assert!(!request.contains("authorization:"));
            } else {
                assert!(request.contains("authorization: bearer test-secret-relayprobe\r\n"));
                assert!(!request.contains("x-api-key:"));
            }
            socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n").unwrap();
            for chunk in [b"data: {\"text\":\"\xe9".as_slice(), b"\xb9\x88test-sec", b"ret-relayprobe\"}\r", b"\n\r\n"] {
                write!(socket, "{:x}\r\n", chunk.len()).unwrap();
                socket.write_all(chunk).unwrap();
                socket.write_all(b"\r\n").unwrap();
            }
            socket.write_all(b"0\r\n\r\n").unwrap();
        });
        let response = send(&client().unwrap(), &url, protocol, &json!({"model": "fixture"}), "test-secret-relayprobe", Duration::from_secs(2), CancellationToken::new(), |_| {}).await.unwrap();
        assert_eq!(response.body_text, "data: {\"text\":\"鹈[REDACTED]\"}\r\n\r\n");
        task.join().unwrap();
    }
}

#[tokio::test]
async fn refuses_redirect_without_contacting_the_destination() {
    let target = TcpListener::bind("127.0.0.1:0").unwrap();
    target.set_nonblocking(true).unwrap();
    let destination = target.local_addr().unwrap();
    let (url, task) = mock(move |mut socket| {
        headers(&mut socket);
        write!(socket, "HTTP/1.1 307 Temporary Redirect\r\nLocation: http://{destination}/\r\nContent-Length: 0\r\n\r\n").unwrap();
    });
    let result = send(&client().unwrap(), &url, Protocol::Chat, &json!({}), "fixture", Duration::from_secs(2), CancellationToken::new(), |_| {}).await;
    assert_eq!(result.err(), Some("redirect_refused"));
    task.join().unwrap();
    assert_eq!(target.accept().err().unwrap().kind(), std::io::ErrorKind::WouldBlock);
}

#[tokio::test]
async fn timeout_includes_a_stalled_body() {
    let (url, task) = mock(|mut socket| {
        headers(&mut socket);
        socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\npart").unwrap();
        std::thread::sleep(Duration::from_millis(300));
    });
    let result = send(&client().unwrap(), &url, Protocol::Chat, &json!({}), "fixture", Duration::from_millis(120), CancellationToken::new(), |_| {}).await;
    assert_eq!(result.err(), Some("timeout"));
    task.join().unwrap();
}
