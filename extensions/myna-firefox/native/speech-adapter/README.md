# Firefox S1A — Rust Native Speech Adapter

Baseline Myna 21628a7c. The new one-shot Native Messaging host is independent
of myna.firefox_anchor. The Python response bridge remains authoritative for
queue admission; its former audio datagram offer is removed to avoid double
playback. The legacy notifier remains only for rollback to the baseline.
Only a fixed French title and event ID are sent after explicit fresh ACK.
Visual notification and speech admission run independently. Duplicate,
unknown or rejected receipt never triggers speech; speech failure does not
invalidate receipt. No automatic retry. Accepted means queued, not played.

The standalone crate pins speech-protocol and speech-client at S4B a8f55d63.
No daemon/backend/ASR dependency. The private GitHub dependency requires
configured local Git credentials or SSH URL rewrite. Generate and review
the initial Cargo.lock during local qualification.

From the Myna repository root:

```sh
cd extensions/myna-firefox/native/speech-adapter
CARGO_NET_GIT_FETCH_WITH_CLI=true cargo generate-lockfile
CARGO_NET_GIT_FETCH_WITH_CLI=true cargo test --locked
CARGO_NET_GIT_FETCH_WITH_CLI=true cargo build --locked --release
install -Dm755 target/release/myna-firefox-speech-host ~/.local/bin/myna-firefox-speech-host
~/.local/bin/myna-firefox-speech-host --install
cd ../..
node --test test/r3-s4-delivery-notification.test.cjs
python3 -m unittest discover -s native -p test_audio_notification.py
```

Ensure haricot-speech is running and the existing myna.response_bridge
manifest points to the updated Python bridge (or reinstall its copy).
Stop the legacy audio notifier if running. Reload the existing temporary
Firefox extension. Do not change the anchor host or restart myna-desktop.
Verify a fresh response, duplicate, offline service, visual notification,
dictation and newline. Installing the new host enables speech; S1B will
provide configuration UI. Disable S1A via the host's --uninstall command.
No automatic fallback to the legacy notifier.
