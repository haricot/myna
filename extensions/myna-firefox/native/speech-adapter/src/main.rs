//! One-shot metadata-only Firefox notification host.
use native_messaging::{install, remove, Scope};
use serde::Deserialize;
use serde_json::json;
use speech_client::{ClientError, SOCKET_RELATIVE_PATH, exchange};
use speech_protocol::{Command, Outcome, Priority, Request, VERSION};
use std::io::{self, Read, Write};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::Duration;

const HOST: &str = "myna.speech_adapter";
const EXTENSION: &str = "firefox-anchor@myna.local";
const TITLE: &str = "Myna — Nouvelle réponse disponible";
const MAX_FRAME: usize = 1024;
const DEADLINE: Duration = Duration::from_millis(1000);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Delivery {
    version: u16,
    #[serde(rename = "type")]
    kind: String,
    event_id: String,
    title: String,
}

fn request(raw: &[u8]) -> Option<Request> {
    let v: Delivery = serde_json::from_slice(raw).ok()?;
    if v.version != 1 || v.kind != "delivery_title" || v.title != TITLE
        || v.event_id.len() != 64
        || !v.event_id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    {
        return None;
    }
    let id = format!("myna:delivery:{}", v.event_id);
    Some(Request {
        version: VERSION,
        request_id: id.clone(),
        source: "myna-firefox".into(),
        command: Command::Speak {
            utterance_id: id,
            text: TITLE.into(),
            language: "fr".into(),
            priority: Priority::Notification,
            cache: true,
        },
    })
}

fn read_frame(mut input: impl Read) -> io::Result<Vec<u8>> {
    let mut size = [0; 4];
    input.read_exact(&mut size)?;
    let len = u32::from_ne_bytes(size) as usize;
    if len == 0 || len > MAX_FRAME {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "invalid frame size"));
    }
    let mut frame = vec![0; len];
    input.read_exact(&mut frame)?;
    Ok(frame)
}

fn reply(mut output: impl Write, status: &str) -> io::Result<()> {
    let data = json!({"status":status}).to_string();
    output.write_all(&(data.len() as u32).to_ne_bytes())?;
    output.write_all(data.as_bytes())?;
    output.flush()
}

fn socket_path() -> io::Result<PathBuf> {
    let path = PathBuf::from(std::env::var_os("XDG_RUNTIME_DIR")
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "XDG_RUNTIME_DIR"))?);
    let meta = std::fs::symlink_metadata(&path)?;
    if !path.is_absolute() || !meta.is_dir()
        || meta.uid() != rustix::process::geteuid().as_raw() || meta.mode() & 0o077 != 0
    {
        return Err(io::Error::new(io::ErrorKind::PermissionDenied, "private runtime required"));
    }
    Ok(path.join(SOCKET_RELATIVE_PATH))
}

async fn offer(path: &Path, req: &Request) -> &'static str {
    match exchange(path, req, DEADLINE).await {
        Ok(r) => match r.result {
            Outcome::Accepted { duplicate: false, .. } => "accepted",
            Outcome::Accepted { duplicate: true, .. } => "duplicate",
            Outcome::Error { .. } => "rejected",
            _ => "unknown",
        },
        Err(ClientError::Io(e)) if matches!(e.kind(), io::ErrorKind::NotFound | io::ErrorKind::ConnectionRefused | io::ErrorKind::PermissionDenied) => "unavailable",
        // An IPC failure may occur after admission. Never retry.
        Err(_) => "unknown",
    }
}

fn native() -> io::Result<()> {
    let status = match read_frame(io::stdin().lock()).ok().and_then(|v| request(&v)) {
        None => "rejected",
        Some(req) => match socket_path() {
            Err(_) => "unavailable",
            Ok(path) => {
                let rt = tokio::runtime::Builder::new_current_thread().enable_all().build()?;
                rt.block_on(offer(&path, &req))
            }
        },
    };
    reply(io::stdout().lock(), status)
}

fn main() -> io::Result<()> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    match args.first().and_then(|a| a.to_str()) {
        Some("--install") if args.len() == 1 => install(
            HOST, "Myna notification speech adapter", &std::env::current_exe()?, &[],
            &[EXTENSION.to_string()], &["firefox"], Scope::User),
        Some("--uninstall") if args.len() == 1 => remove(HOST, &["firefox"], Scope::User),
        None if args.is_empty() => native(),
        Some(manifest) if args.len() == 2 && Path::new(manifest).is_absolute()
            && Path::new(manifest).file_name() == Some(std::ffi::OsStr::new("myna.speech_adapter.json"))
            && args[1].as_os_str() == std::ffi::OsStr::new(EXTENSION) => native(),
        _ => Err(io::Error::new(io::ErrorKind::InvalidInput, "unknown argument")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use speech_protocol::{Response, decode_request, encode_response};
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::net::UnixListener;

    fn delivery() -> serde_json::Value {
        json!({"version":1,"type":"delivery_title","event_id":"a".repeat(64),"title":TITLE})
    }

    #[test]
    fn only_fixed_metadata() {
        let v = delivery();
        let req = request(v.to_string().as_bytes()).unwrap();
        assert_eq!(req.request_id, format!("myna:delivery:{}", "a".repeat(64)));
        assert_eq!(req.command, Command::Speak {
            utterance_id: req.request_id.clone(), text: TITLE.into(), language:"fr".into(),
            priority: Priority::Notification, cache:true,
        });
        for (key, value) in [
            ("title", json!("secret")), ("answer",json!("secret")), ("event_id",json!("A".repeat(64))),
            ("version",json!(true)), ("type",json!("run")), ("event_id",json!("bad")),
        ] {
            let mut invalid = delivery();
            invalid[key] = value;
            assert!(request(invalid.to_string().as_bytes()).is_none());
        }
    }

    #[test]
    fn frame_limits_and_reply() {
        assert!(read_frame(&0u32.to_ne_bytes()[..]).is_err());
        assert!(read_frame(&1025u32.to_ne_bytes()[..]).is_err());
        assert!(read_frame(&2u32.to_ne_bytes()[..]).is_err());
        let mut wire = Vec::new();
        reply(&mut wire, "accepted").unwrap();
        assert_eq!(serde_json::from_slice::<serde_json::Value>(&read_frame(&wire[..]).unwrap()).unwrap(), json!({"status":"accepted"}));
    }

    #[tokio::test]
    async fn unix_exchange_and_duplicate() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("speech.sock");
        let listener = UnixListener::bind(&path).unwrap();
        let server = tokio::spawn(async move {
            for duplicate in [false,true] {
                let (stream, _) = listener.accept().await.unwrap();
                let mut stream = BufReader::new(stream);
                let mut line = String::new();
                stream.read_line(&mut line).await.unwrap();
                let req = decode_request(line.trim_end_matches('\n')).unwrap();
                let response = Response {version:VERSION,request_id:req.request_id.clone(),
                    result:Outcome::Accepted {utterance_id:req.request_id,duplicate}};
                stream.write_all(format!("{}\n", encode_response(&response).unwrap()).as_bytes()).await.unwrap();
            }
        });
        let req = request(delivery().to_string().as_bytes()).unwrap();
        assert_eq!(offer(&path,&req).await,"accepted");
        assert_eq!(offer(&path,&req).await,"duplicate");
        server.await.unwrap();
        assert_eq!(offer(&dir.path().join("absent.sock"),&req).await,"unavailable");
    }
}
