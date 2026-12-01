# Haricot Firefox repository boundary — S1C

The browser extension is maintained exclusively in
https://github.com/haricot/haricot-firefox under extension/.
The qualified reference is beb0730062d88bb26d7a0e967de2a375463c347a
(S1B.2, manifest 0.1.4; user reported 310/310 JavaScript tests and
audible "Attendre + notifier"). Load extension/manifest.json from that
repository, not baseline/extension/ and not this Myna checkout.

Myna retains client/myna-desktop/src/bin/myna-firefox-host.rs,
client/myna-desktop/src/inject/firefox.rs and the desktop anchor protocol.
Do not uninstall myna.firefox_anchor or remove the Firefox injector,
GNOME Shell extension, Noctalia integration, or upstream inference code.
The extension ID firefox-anchor@myna.local and all installed host names
remain unchanged.

| Native host | Binary owner | Socket owner |
| --- | --- | --- |
| myna.firefox_anchor | Myna / myna-firefox-host | Myna Desktop / myna-firefox-anchor.sock |
| myna.response_bridge | Haricot Router / haricot-router | systemd / haricot-router/response.sock |
| myna.speech_adapter | Haricot Firefox / myna-firefox-speech-host | Haricot Speech / haricot-speech/speech.sock |

The former Python response bridge and notifier are not part of the active
runtime. Their history is retained in Git and the separate frozen Firefox
baseline. No service, manifest or installed binary is modified by this
source-only cleanup.

Qualification: inspect the diff against the parent; verify the entire
client tree is unchanged, and audit remaining tracked build/install
references with git grep. Rebuild/test the existing Rust anchor host if
needed, without replacing the installed binary or restarting dictation.
Confirm Firefox uses the separate checkout and all three manifests refer
to their installed Rust binaries before retiring any local Python files.
Never stop a router with a volatile queue containing needed entries.

This cleanup is not an upstream merge. Keep the parent commit
7a87ec6781dd2b104158dfafc8cc7a76f820dbab for rollback. The upstream
Python inference code is outside S1C.
