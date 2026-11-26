(() => {
  "use strict";
  if (globalThis.__mynaFirefoxAnchorInstalled) return;
  globalThis.__mynaFirefoxAnchorInstalled = true;

  let session = null;
  let lastR3Capture = null;

  function safeField(element) {
    if (!element || element.disabled || element.readOnly || !element.isConnected) return false;
    if (element instanceof HTMLTextAreaElement) return true;
    if (!(element instanceof HTMLInputElement)) return false;
    if (!new Set(["text", "search", "url", "tel", "email"]).has(element.type)) return false;
    if (/password|one-time-code|cc-/.test(element.autocomplete || "")) return false;
    return true;
  }

  function end() {
    if (session) {
      session.element.removeEventListener("beforeinput", onBeforeInput, true);
      session.element.removeEventListener("input", onInput, true);
      session = null;
    }
  }

  function onBeforeInput(event) {
    if (!session || session.sending || session.rich?.sending || event.target !== session.element) return;
    if (session.rich) {
      session.rich.beforeInput(event);
      return;
    }
    const el = session.element;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    // For an insertion with actual supplied data, we can verify the exact edit.
    // For deletion, paste with hidden payload, and IME composition, diff conservatively.
    if (!event.isComposing && (event.inputType === "insertText" || event.inputType === "insertReplacementText") &&
        typeof event.data === "string") {
      session.pending = { start, end, replacement: event.data };
    } else {
      session.pending = null;
    }
  }

  function onInput(event) {
    if (!session || session.sending || session.rich?.sending || event.target !== session.element) return;
    if (session.rich) {
      if (!session.rich.observe(true)) end();
      return;
    }
    const next = session.element.value;
    const pending = session.pending;
    session.pending = null;
    if (!session.anchor.observe(next, pending)) end();
  }

  // MYNA_R3_S1: expose structural metadata on a refused arm, no text.
  function r3CaptureDiagnostic() {
    const el = document.activeElement;
    const selection = typeof document.getSelection === "function" ? document.getSelection() : null;
    return {
      tag: el?.tagName || "unknown",
      editable: el?.isContentEditable === true,
      collapsed: selection ? selection.isCollapsed === true :
        Number.isInteger(el?.selectionStart) && el.selectionStart === el.selectionEnd,
      selectionInside: !!(el && selection?.anchorNode && el.contains?.(selection.anchorNode)),
      richAdapter: typeof globalThis.MynaRichAnchor === "function" && typeof globalThis.MynaRichEditingHost === "function",
      nonEditableCount: el?.querySelectorAll?.('[contenteditable="false"]').length || 0,
      proseMirror: el?.classList?.contains("ProseMirror") === true
    };
  }

  function arm(sessionId) {
    end();
    const element = document.activeElement;
    const richHost = !safeField(element) && typeof globalThis.MynaRichAnchor === "function" &&
      typeof globalThis.MynaRichEditingHost === "function"
      ? globalThis.MynaRichEditingHost(element) : null;
    if (richHost) {
      try {
        const rich = new globalThis.MynaRichAnchor(richHost);
        session = { id: sessionId, element: richHost, rich, nextSequence: 0, sending: false };
        richHost.addEventListener("beforeinput", onBeforeInput, true);
        richHost.addEventListener("input", onInput, true);
        return { ok: true };
      } catch (_) {
        return { ok: false, error: "Select a supported rich editor and a collapsed caret" };
      }
    }
    if (!safeField(element) || !Number.isInteger(element.selectionStart) || element.selectionStart !== element.selectionEnd) {
      return { ok: false, error: "Select one writable text input and position a collapsed caret" };
    }
    const anchor = new globalThis.MynaTextAnchor(element.value, element.selectionStart);
    session = { id: sessionId, element, anchor, nextSequence: 0, pending: null, sending: false };
    element.addEventListener("beforeinput", onBeforeInput, true);
    element.addEventListener("input", onInput, true);
    return { ok: true };
  }

  function insert(message) {
    if (!session || message.session_id !== session.id || message.sequence !== session.nextSequence) {
      return { ok: false, error: "session-or-sequence-mismatch" };
    }
    if (typeof message.text !== "string" || message.text.length > 4096 ||
        (session.rich ? !session.rich.safe() : !safeField(session.element))) {
      end();
      return { ok: false, error: "unsafe-target-or-payload" };
    }
    if (session.rich) {
      if (!session.rich.insert(message.text)) {
        const reason = session.rich.failureReason || "unspecified";
        end();
        return { ok: false, error: "rich-anchor-invalidated-or-write-failed:" + reason };
      }
      session.nextSequence++;
      return { ok: true, sequence: message.sequence };
    }
    const el = session.element;
    if (!session.anchor.observe(el.value, session.pending)) {
      end();
      return { ok: false, error: "anchor-invalidated" };
    }
    session.pending = null;
    const succeeded = session.anchor.insert(message.text, (text, at) => {
      try {
        const originalStart = el.selectionStart;
        const originalEnd = el.selectionEnd;
        // When the user's live caret coincides with the dictation anchor,
        // they are editing one stream: advance it as normal typing would.
        // A moved caret or selection remains independent of the anchor.
        const followCaret = document.activeElement === el && originalStart === at && originalEnd === at;
        el.setRangeText(text, at, at, "preserve");
        if (el.value !== session.anchor.value.slice(0, at) + text + session.anchor.value.slice(at)) return false;
        if (followCaret) el.setSelectionRange(at + text.length, at + text.length);
        // Notify page frameworks, without claiming universal compatibility.
        session.sending = true;
        try {
          el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, data: text, inputType: "insertText" }));
        } finally {
          session.sending = false;
        }
        // Outside the co-located caret case, preserve an independent caret.
        if (followCaret && (el.selectionStart !== at + text.length || el.selectionEnd !== at + text.length)) return false;
        if (!followCaret && originalEnd <= at && (el.selectionStart !== originalStart || el.selectionEnd !== originalEnd)) return false;
        return true;
      } catch (_) {
        return false;
      }
    });
    if (!succeeded) {
      end();
      return { ok: false, error: "write-or-caret-failed" };
    }
    session.nextSequence++;
    return { ok: true, sequence: message.sequence };
  }

  // Firefox's runtime.onMessage only delivers a response when the listener
  // returns a Promise or calls sendResponse; returning a plain object results
  // in tabs.sendMessage resolving to undefined in the background script.
  browser.runtime.onMessage.addListener((message) => {
    if (!message || typeof message.type !== "string") return false;
    if (message.type === "myna.anchor.arm") {
      const result = arm(message.session_id);
      // MYNA_R3_LINE_PROBE: report even when no rich adapter was constructed.
      try {
        const storage = browser.storage?.local;
        if (storage) Promise.resolve(storage.set({mynaR3Line_arm:{
          time:new Date().toISOString(), ok:result?.ok === true, ...r3CaptureDiagnostic()
        }})).catch(()=>{});
      } catch (_) { /* diagnostics must never alter the response */ }
      lastR3Capture = null;
      if (!result?.ok) {
        try { lastR3Capture = r3CaptureDiagnostic(); } catch (_) { /* metadata is optional */ }
      }
      return Promise.resolve(result);
    }
    if (message.type === "myna.anchor.diagnostic") return Promise.resolve(lastR3Capture);
    if (message.type === "myna.anchor.stop") {
      // MYNA_R3_S2B: a delayed stop for a previous lease cannot clear this one.
      if (message.session_id === undefined || session?.id === message.session_id) end();
      return Promise.resolve({ ok: true });
    }
    if (message.type === "myna.anchor.commit") return Promise.resolve(insert(message));
    return false;
  });
  addEventListener("pagehide", end);
})();
