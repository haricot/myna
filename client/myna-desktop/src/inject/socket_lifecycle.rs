//! Private per-user anchor listeners with cooperative lifetime locking.
//!
//! The runtime directory is trusted by UID. Do not mix old (unlocked) and
//! new daemon versions concurrently. Never remove the persistent lock inode.

use rustix::fs::{FlockOperation, Mode, OFlags};
use std::fs::{self, File, Metadata};
use std::io;
use std::os::unix::fs::{FileTypeExt, MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::net::{UnixListener, UnixStream};

const PROBE_TIMEOUT: Duration = Duration::from_millis(300);

fn denied(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::PermissionDenied, message)
}

fn same_inode(a: &Metadata, b: &Metadata) -> bool {
    a.dev() == b.dev() && a.ino() == b.ino()
}

fn private_socket(m: &Metadata, uid: u32) -> bool {
    m.file_type().is_socket() && m.uid() == uid && m.mode() & 0o7777 == 0o600
}

fn lock_path(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(".lock");
    PathBuf::from(name)
}

struct SocketGuard {
    path: PathBuf,
    identity: Metadata,
    uid: u32,
    // Dropped after the cleanup body. The file itself is never unlinked.
    _lock: File,
}

impl Drop for SocketGuard {
    fn drop(&mut self) {
        if fs::symlink_metadata(&self.path).is_ok_and(|m| {
            m.file_type().is_socket() && m.uid() == self.uid && same_inode(&m, &self.identity)
        }) {
            let _ = fs::remove_file(&self.path);
        }
    }
}

pub(super) struct BoundAnchor {
    // Field drop order: close listener before removing the socket and
    // releasing the lock. Keep these fields together for the entire serve loop.
    listener: UnixListener,
    _guard: SocketGuard,
    uid: u32,
}

impl BoundAnchor {
    pub(super) fn uid(&self) -> u32 { self.uid }

    pub(super) async fn accept(&self) -> io::Result<UnixStream> {
        let (stream, _) = self.listener.accept().await?;
        Ok(stream)
    }
}

pub(super) async fn bind(path: PathBuf) -> io::Result<BoundAnchor> {
    if !path.is_absolute() {
        return Err(denied("anchor socket path must be absolute"));
    }
    let uid = rustix::process::geteuid().as_raw();
    let parent = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let meta = fs::symlink_metadata(parent)?;
    if !meta.file_type().is_dir() || meta.uid() != uid || meta.mode() & 0o077 != 0 {
        return Err(denied("anchor socket requires a private same-user runtime directory"));
    }
    let lock_name = lock_path(&path);
    let fd = rustix::fs::open(
        &lock_name,
        OFlags::CREATE | OFlags::RDWR | OFlags::NOFOLLOW | OFlags::CLOEXEC | OFlags::NONBLOCK,
        Mode::RUSR | Mode::WUSR,
    )?;
    let lock = File::from(fd);
    let lock_meta = lock.metadata()?;
    if !lock_meta.is_file() || lock_meta.uid() != uid || lock_meta.nlink() != 1
        || lock_meta.mode() & 0o7777 != 0o600
    {
        return Err(denied("unsafe anchor lock file"));
    }
    rustix::fs::flock(&lock, FlockOperation::NonBlockingLockExclusive)?;
    if !same_inode(&lock_meta, &fs::symlink_metadata(&lock_name)?) {
        return Err(denied("anchor lock path changed"));
    }

    match fs::symlink_metadata(&path) {
        Ok(old) => {
            if !private_socket(&old, uid) {
                return Err(denied("unsafe existing anchor socket"));
            }
            // A successful connect (even to an old, unlocked daemon), a busy
            // endpoint, or an ambiguous error must never cause an unlink.
            match tokio::time::timeout(PROBE_TIMEOUT, UnixStream::connect(&path)).await {
                Ok(Err(err)) if err.kind() == io::ErrorKind::ConnectionRefused => {
                    let current = fs::symlink_metadata(&path)?;
                    if !private_socket(&current, uid) || !same_inode(&old, &current) {
                        return Err(denied("anchor socket changed during stale probe"));
                    }
                    fs::remove_file(&path)?;
                    myna_core::dbg_log!("inject", "Recovered stale anchor socket");
                }
                Ok(Err(err)) => return Err(err),
                _ => return Err(io::Error::new(io::ErrorKind::AddrInUse, "anchor socket active or busy")),
            }
        }
        Err(err) if err.kind() == io::ErrorKind::NotFound => {}
        Err(err) => return Err(err),
    }
    let listener = UnixListener::bind(&path)?;
    let identity = fs::symlink_metadata(&path)?;
    let bound = BoundAnchor {
        listener,
        _guard: SocketGuard { path, identity, uid, _lock: lock },
        uid,
    };
    fs::set_permissions(&bound._guard.path, fs::Permissions::from_mode(0o600))?;
    Ok(bound)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::{symlink, DirBuilderExt};
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT: AtomicU64 = AtomicU64::new(0);
    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            loop {
                let path = std::env::temp_dir().join(format!("myna-anchor-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
                match fs::DirBuilder::new().mode(0o700).create(&path) {
                    Ok(()) => return Self(path),
                    Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                    Err(e) => panic!("fixture: {e}"),
                }
            }
        }
        fn socket(&self) -> PathBuf { self.0.join("anchor.sock") }
    }
    impl Drop for Fixture {
        fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
    }

    #[tokio::test]
    async fn clean_bind_lock_and_restart() {
        let d = Fixture::new();
        let p = d.socket();
        let bound = bind(p.clone()).await.unwrap();
        assert_eq!(fs::symlink_metadata(&p).unwrap().mode() & 0o777, 0o600);
        let lock = fs::metadata(lock_path(&p)).unwrap();
        assert!(bind(p.clone()).await.is_err());
        let _client = UnixStream::connect(&p).await.unwrap();
        let _accepted = bound.accept().await.unwrap();
        drop(bound);
        assert!(!p.exists());
        assert!(same_inode(&lock, &fs::metadata(lock_path(&p)).unwrap()));
        drop(bind(p.clone()).await.unwrap());
        assert!(!p.exists());
    }

    #[tokio::test]
    async fn stale_socket_recovers_and_live_legacy_socket_survives() {
        let d = Fixture::new();
        let p = d.socket();
        let old = std::os::unix::net::UnixListener::bind(&p).unwrap();
        fs::set_permissions(&p, fs::Permissions::from_mode(0o600)).unwrap();
        let identity = fs::symlink_metadata(&p).unwrap();
        assert!(bind(p.clone()).await.is_err());
        assert!(same_inode(&identity, &fs::symlink_metadata(&p).unwrap()));
        drop(old);
        let recovered = bind(p.clone()).await.unwrap();
        let _client = UnixStream::connect(&p).await.unwrap();
        let _accepted = recovered.accept().await.unwrap();
        drop(recovered);
        assert!(!p.exists());
    }

    #[tokio::test]
    async fn regular_file_and_symlink_are_not_removed() {
        let d = Fixture::new();
        let p = d.socket();
        fs::write(&p, b"preserve").unwrap();
        assert!(bind(p.clone()).await.is_err());
        assert_eq!(fs::read(&p).unwrap(), b"preserve");
        fs::remove_file(&p).unwrap();
        let target = d.0.join("target");
        fs::write(&target, b"preserve").unwrap();
        symlink(&target, &p).unwrap();
        assert!(bind(p.clone()).await.is_err());
        assert!(fs::symlink_metadata(&p).unwrap().file_type().is_symlink());
        fs::remove_file(&p).unwrap();
        fs::remove_file(lock_path(&p)).unwrap();
        symlink(&target, lock_path(&p)).unwrap();
        assert!(bind(p).await.is_err());
        assert_eq!(fs::read(target).unwrap(), b"preserve");
    }

    #[tokio::test]
    async fn rejects_public_directory_and_nonprivate_stale_socket() {
        let d = Fixture::new();
        let p = d.socket();
        fs::set_permissions(&d.0, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(bind(p.clone()).await.is_err());
        fs::set_permissions(&d.0, fs::Permissions::from_mode(0o700)).unwrap();
        drop(std::os::unix::net::UnixListener::bind(&p).unwrap());
        fs::set_permissions(&p, fs::Permissions::from_mode(0o660)).unwrap();
        assert!(bind(p.clone()).await.is_err());
        assert!(fs::symlink_metadata(&p).unwrap().file_type().is_socket());
    }

    #[tokio::test]
    async fn old_guard_does_not_remove_replacement_inode() {
        let d = Fixture::new();
        let p = d.socket();
        let old = bind(p.clone()).await.unwrap();
        fs::rename(&p, d.0.join("old.sock")).unwrap();
        let replacement = std::os::unix::net::UnixListener::bind(&p).unwrap();
        let identity = fs::symlink_metadata(&p).unwrap();
        drop(old);
        assert!(same_inode(&identity, &fs::symlink_metadata(&p).unwrap()));
        drop(replacement);
    }

    #[tokio::test]
    async fn aborting_serve_owner_releases_lock_and_socket() {
        let d = Fixture::new();
        let p = d.socket();
        let bound = bind(p.clone()).await.unwrap();
        let task = tokio::spawn(async move {
            let _bound = bound;
            std::future::pending::<()>().await;
        });
        task.abort();
        assert!(task.await.unwrap_err().is_cancelled());
        assert!(!p.exists());
        drop(bind(p.clone()).await.unwrap());
    }
}
