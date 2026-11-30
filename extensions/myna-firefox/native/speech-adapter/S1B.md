# Firefox S1B — Notification Configuration UI

S1A baseline 6778c46f. The sidebar contains a global section for local receipt
notifications, independently controlling visual and Rust speech outputs.
Settings use two boolean keys in browser.storage.local (not sync):
myna.delivery.visual and myna.delivery.speech. Missing keys retain S1A
behavior; malformed values disable that output; unavailable storage suppresses
both outputs without invalidating the queue ACK. Each admitted fresh event
reads current settings; no replay, no cancellation of already queued speech.
A separate explicit button requests the existing optional notifications
permission. A visual permission refusal never blocks speech. Other manual
watch/sequence notifications and dictation are unchanged. No new permission,
native binary, dependency or ASR/TTS model is required.

The speech adapter already uses Rust. The Python response bridge remains a
temporary queue/router and will be replaced separately in Router S0.
Ensure the installed myna.response_bridge host actually runs the updated
S1A script rather than an older installed copy, to avoid legacy audio offers.

Qualification from extensions/myna-firefox:
```sh
node --test test/*.test.cjs
python3 -m unittest discover -s native -p test_audio_notification.py
python3 native/test_response_bridge.py
```

Reload the temporary extension (do not remove it) and refresh the ChatGPT
tab. Verify all four output combinations with fresh admitted responses,
permission denied, duplicate ACK, persistence after reload and dictation.
Settings are profile-wide, not per conversation or site. Existing S1A host
and Haricot Speech service must already be installed for actual audio.
