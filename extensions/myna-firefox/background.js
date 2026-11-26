"use strict";

// GNOME owns the global shortcut. The native port lets Myna ask Firefox to
// capture the current caret *before* acquiring a dictation text target.
const HOST_NAME = "myna.firefox_anchor";
let active = null;
let port = null;
let reconnectTimer = null;

async function badge(tabId, label, color) {
  await browser.action.setBadgeText({ tabId, text: label });
  await browser.action.setBadgeBackgroundColor({ tabId, color });
}

function send(message) {
  if (!port) return false;
  try { port.postMessage(message); return true; } catch (_) { return false; }
}

function connect() {
  if (port) return;
  try {
    const connected = browser.runtime.connectNative(HOST_NAME);
    port = connected;
    connected.onMessage.addListener((message) => { void onNativeMessage(message); });
    connected.onDisconnect.addListener(() => {
      if (port !== connected) return;
      void r3Trace("native-disconnect", connected.error?.message || "NATIVE_PORT_DISCONNECTED");
      port = null;
      void stop(false);
      if (reconnectTimer === null) {
        reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, 2000);
      }
    });
    connected.postMessage({ type: "ready", protocol: 1 });
  } catch (_) {
    port = null;
    if (reconnectTimer === null) {
      reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, 2000);
    }
  }
}

async function stop(notifyDaemon = true) {
  if (!active) return;
  const old = active;
  void r3Trace("disarmed", notifyDaemon ? "notified" : "local");
  active = null;
  if (notifyDaemon) send({ type: "disarm", protocol: 1 });
  try { await browser.tabs.sendMessage(old.tabId, { type: "myna.anchor.stop", session_id: old.sessionId }); } catch (_) { /* tab gone */ }
  try { if (active?.tabId !== old.tabId) await badge(old.tabId, "", "#555555"); } catch (_) { /* tab gone */ }
}

function sitePattern(urlString) {
  try {
    const url = new URL(urlString);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    // A site-specific optional grant; never request a wildcard domain.
    return `${url.protocol}//${url.hostname}/*`;
  } catch (_) { return null; }
}

// MYNA_R3_S1: metadata only, never dictation or page text.
let r3TraceQueue = Promise.resolve();
function r3Trace(stage, detail = "", meta = null) {
  const entry = { time: new Date().toISOString(), stage,
    message: String(detail || "").replace(/https?:\/\/[^\s]+/g,"[url]").slice(0,200),
    ...(meta ? {meta} : {}) };
  r3TraceQueue = r3TraceQueue.then(async () => {
    const storage = browser.storage?.local;
    if (!storage) return;
    const previous = await storage.get("mynaAnchorTraceR3");
    const history = Array.isArray(previous.mynaAnchorTraceR3) ? previous.mynaAnchorTraceR3 : [];
    await storage.set({mynaAnchorTraceR3:[...history,entry].slice(-40)});
  }).catch(() => {});
  return r3TraceQueue;
}

async function arm(tab, automatic = false) {
  void r3Trace("arm-start", automatic ? "automatic" : "manual");
  if (!Number.isInteger(tab?.id)) {
    void r3Trace("arm-refused", "INVALID_TAB");
    return false;
  }
  connect();
  if (!port) {
    void r3Trace("native-unavailable", "NATIVE_PORT_UNAVAILABLE");
    return false;
  }
  const sessionId = crypto.randomUUID();
  let stage = "stop-previous";
  try {
    if (active) await stop(!automatic);
    stage = "injection";
    void r3Trace(stage, "start");
    await browser.scripting.executeScript({ target: { tabId: tab.id }, files: ["anchor.js", "rich.js", "content.js"] });
    stage = "capture";
    void r3Trace(stage, "start");
    const result = await browser.tabs.sendMessage(tab.id, { type: "myna.anchor.arm", session_id: sessionId });
    if (!result?.ok) {
      let meta = result?.diagnostic;
      if (!meta) {
        try { meta = await browser.tabs.sendMessage(tab.id, { type: "myna.anchor.diagnostic" }); }
        catch (_) { /* original failure is still reported */ }
      }
      // Content script returns bounded enums/counts; do not store arbitrary objects.
      const safeMeta = meta && typeof meta === "object" ? {
        tag: typeof meta.tag === "string" && /^[A-Z0-9-]{1,25}$/.test(meta.tag) ? meta.tag : "unknown",
        editable: meta.editable === true,
        collapsed: meta.collapsed === true,
        selectionInside: meta.selectionInside === true,
        richAdapter: meta.richAdapter === true,
        nonEditableCount: Number.isInteger(meta.nonEditableCount) ? Math.max(0,Math.min(meta.nonEditableCount,1000)) : 0,
        proseMirror: meta.proseMirror === true
      } : null;
      void r3Trace("capture-refused", result?.error || "NO_CONTENT_RESPONSE", safeMeta);
      throw new Error("ARM_REFUSED: " + (result?.error || "No writable text field"));
    }
    active = { tabId: tab.id, sessionId, pinned: !automatic };
    stage = "native-send";
    if (!send({ type: "arm", protocol: 1, session_id: sessionId })) throw new Error("Native host disconnected");
    stage = "badge";
    await badge(tab.id, "ARM", "#367c55");
    void r3Trace("armed", automatic ? "automatic" : "manual");
    return true;
  } catch (err) {
    void r3Trace("arm-failed:" + stage, err?.message || "UNKNOWN_ERROR");
    await stop();
    if (automatic) send({ type: "disarm", protocol: 1 });
    await badge(tab.id, "ERR", "#b33838").catch(() => {});
    return false;
  }
}

async function prepare() {
  try {
    // The daemon already holds this manual arm token. Acknowledge the lease
    // without recapturing the cursor, even when Firefox lost focus.
    if (active?.pinned) return true;
    const window = await browser.windows.getLastFocused();
    if (!window?.focused || window.type !== "normal") return false;
    const [tab] = await browser.tabs.query({ active: true, windowId: window.id });
    const origin = sitePattern(tab?.url);
    if (!origin || !await browser.permissions.contains({ origins: [origin] })) {
      // Firefox is foreground but this page is not authorized. Do not leak
      // the preceding tab's anchor into a new dictation session.
      await stop();
      return false;
    }
    return await arm(tab, true);
  } catch (_) { return false; }
}

async function onNativeMessage(message) {
  // MYNA_R3_S2B: only release the exact utterance lease. A manual pin survives.
  if (message?.type === "release" && message.protocol === 1 &&
      typeof message.session_id === "string") {
    const id = message.session_id;
    const state = active;
    let retained = false;
    if (state?.sessionId === id) {
      if (state.pinned) retained = true;
      else await stop(false);
    }
    send({ type: "release-result", protocol: 1, session_id: id, retained });
    void r3Trace("release-result", retained ? "PINNED" : "FREE");
    return;
  }

  if (message?.type === "prepare-cancel" && message.protocol === 1) {
    void r3Trace("prepare-cancel", "DAEMON_CANCEL");
    await stop();
    return;
  }
  if (message?.type === "prepare" && message.protocol === 1) {
    // MYNA_R3_COMMIT_TRACE
    void r3Trace("prepare-start", active?.pinned ? "PINNED" : "AUTO");
    const ok = await prepare();
    const sent = send({ type: "prepare-result", protocol: 1, ok });
    void r3Trace("prepare-result", !sent ? "SEND_FAILED" : ok ? "OK" : "REFUSED");
    return;
  }
  if (message?.type !== "commit" || !active || message.session_id !== active.sessionId || typeof message.text !== "string") return;
  const state = active;
  void r3Trace("commit-start", "DOM_WRITE");
  let ok = false;
  let code = "NO_CONTENT_RESPONSE";
  try {
    const response = await browser.tabs.sendMessage(state.tabId, {
      type: "myna.anchor.commit",
      session_id: state.sessionId,
      sequence: message.sequence,
      text: message.text,
    });
    ok = response?.ok === true;
    const allowed = new Set(["session-or-sequence-mismatch", "unsafe-target-or-payload", "rich-anchor-invalidated-or-write-failed", "anchor-invalidated", "write-or-caret-failed"]);
    // MYNA_R3_S2A: accept only enumerated structural refusal reasons.
    const richReasons = new Set(["host-invalid", "snapshot-refused", "recovery-position-ambiguous",
      "recovery-document-changed", "untracked-dom-change", "anchor-observe", "bad-edit-metadata",
      "edit-mismatch", "ambiguous-untracked-edit", "anchor-overwritten", "write-refused",
      "pre-input-recovery", "write-snapshot-refused", "write-position-ambiguous", "write-text-mismatch",
      "post-input-text-mismatch", "post-input-structure-changed", "post-input-position-ambiguous",
      "write-dom-exception", "unspecified"]);
    const prefix = "rich-anchor-invalidated-or-write-failed:";
    const err = response?.error;
    const detailed = typeof err === "string" && err.startsWith(prefix) && richReasons.has(err.slice(prefix.length));
    code = ok ? "OK" : (allowed.has(err) || detailed) ? err : "NO_OR_UNKNOWN_RESPONSE";
  } catch (_) { code = "TAB_MESSAGE_FAILED"; }
  const sent = send({ type: "commit-result", protocol: 1, session_id: state.sessionId, sequence: message.sequence, ok });
  void r3Trace("commit-result", code + (sent ? "" : " / SEND_FAILED"));
  if (!ok) await stop();
}

browser.action.onClicked.addListener(async (tab) => {
  void r3Trace("toolbar-activation");
  if (!Number.isInteger(tab.id)) return;
  if (active) {
    const sameTab = active.tabId === tab.id;
    await stop();
    if (sameTab) return;
  }
  // Only a Firefox user gesture may request a site's permission.
  // The GNOME shortcut must never open a permission prompt.
  const origin = sitePattern(tab.url);
  if (origin) {
    try {
      if (!await browser.permissions.contains({ origins: [origin] })) {
        await browser.permissions.request({ origins: [origin] });
      }
    } catch (_) { /* explicit arm still works through activeTab */ }
  }
  await arm(tab);
});

browser.tabs.onRemoved.addListener((tabId) => { if (active?.tabId === tabId) { void r3Trace("anchor-revoked", "TAB_REMOVED"); void stop(); } });
browser.tabs.onUpdated.addListener((tabId, info) => {
  if (active?.tabId === tabId && (info.status === "loading" || info.url)) { void r3Trace("anchor-revoked", info.url ? "URL_CHANGED" : "TAB_LOADING"); void stop(); }
});

void r3Trace("background-ready", "MYNA_R3_S1");
connect();


// Separate user gesture for browser navigation. The existing toolbar action
// remains exclusively for dictation anchoring. This menu only grants one
// HTTP(S) site; it never reads page content or changes Myna's native protocol.
if (browser.menus?.create) {
  const NAV_GRANT_ID = "myna-nav-authorize-site";
  browser.menus.create({
    id: NAV_GRANT_ID, title: "Myna Navigation — autoriser ce site",
    contexts: ["page"],
  });
  browser.menus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== NAV_GRANT_ID) return;
    const origin = sitePattern(tab?.url);
    if (!origin) return;
    // Selecting this extension menu item is a Firefox user gesture and grants
    // activeTab, including the tab URL, for this explicit permission request.
    void browser.permissions.request({ origins: [origin] }).catch(() => {});
  });
}
