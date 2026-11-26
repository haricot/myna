/* An intentionally bounded DOM adapter for native, inline-rich contenteditable. */
(function (root) {
  "use strict";

  const MAX_TEXT = 100000;
  const MAX_NODES = 10000;
  const ALLOWED = new Set([
    "DIV", "P", "BR", "SPAN", "B", "STRONG", "I", "EM", "U", "S", "STRIKE",
    "CODE", "A", "MARK", "SUB", "SUP", "BLOCKQUOTE", "H1", "H2", "H3",
    "H4", "H5", "H6", "UL", "OL", "LI", "PRE",
  ]);
  const BLOCKS = new Set([
    "DIV", "P", "BLOCKQUOTE", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "PRE",
  ]);

  function editingHost(element) {
    let host = null;
    for (let node = element; node && node.nodeType === 1; node = node.parentElement) {
      const attr = node.getAttribute?.("contenteditable");
      if (attr === "false") return null;
      if (attr === "" || attr === "true" || attr === "plaintext-only") host = node;
    }
    if (!host || !host.isConnected || host.getAttribute("aria-readonly") === "true" ||
        host.getAttribute("role") === "password" ||
        /password|one-time-code|cc-/.test(host.getAttribute("autocomplete") || "")) return null;
    return host;
  }

  // The snapshot is a *logical* UTF-16 stream. A <br> and a block boundary
  // each occupy one newline, whereas inline markup occupies no characters.
  // DOM boundary points map to exact offsets; ambiguous positions are retained
  // as alternatives rather than guessed.
  // MYNA_R3_S2B1: the trailing break is a ProseMirror rendering aid,
  // not a hard break. Never generalize to ordinary BRs or protected nodes.
  function pmTrailingBreak(host, node) {
    const parent = node?.parentElement;
    return host.classList?.contains("ProseMirror") && node?.tagName === "BR" &&
      parent?.tagName === "P" && node === parent.lastChild &&
      node.getAttribute("class") === "ProseMirror-trailingBreak" &&
      Array.from(node.attributes || []).every(a => a.name === "class");
  }

  // MYNA_R3_S2B1_REV3: a blank paragraph is local to the captured caret.
  function isEmptyParagraph(host, p) {
    return host.classList?.contains("ProseMirror") && p?.tagName === "P" &&
      p.parentElement === host && !p.hasAttribute("contenteditable") &&
      p.getAttribute("aria-hidden") !== "true" &&
      Array.from(p.childNodes).every(n =>
        (n.nodeType === 3 && n.data === "") || pmTrailingBreak(host, n));
  }

  function emptyParagraph(host) {
    return host.childNodes.length === 1 && isEmptyParagraph(host, host.firstChild)
      ? host.firstChild : null;
  }

  function emptyParagraphAt(host, node, offset) {
    const p = node === host ? (host.childNodes[offset] ||
      (host.childNodes.length === 1 && offset === 1 ? host.firstChild : null)) :
      (node?.nodeType === 1 && node.tagName === "P" ? node : node?.parentElement);
    return isEmptyParagraph(host, p) ? p : null;
  }

  // MYNA_R3_S2C: the inline tool pill is an opaque, read-only atom.
  // Its visible label and SVG are never counted as editable characters.
  const ATOM = "\uFFFC";
  function pmAtom(host, node) {
    const p = node?.parentElement;
    return host.classList?.contains("ProseMirror") && node?.tagName === "SPAN" &&
      node.getAttribute("contenteditable") === "false" &&
      node.hasAttribute("data-inline-selection-pill") &&
      p?.tagName === "P" && p.parentElement === host &&
      node.getAttribute("aria-hidden") !== "true" &&
      !node.hasAttribute("hidden") && !node.hasAttribute("inert");
  }

  // Bound the opaque subtree, including attributes. No selection point is
  // exposed within it. The signature stays in memory; no page data is sent.
  function atomTree(node, budget = {nodes:0, chars:0}, depth = 0) {
    if (++budget.nodes > MAX_NODES || depth > 32) throw new Error("oversized-atom");
    const count = s => {
      budget.chars += s.length;
      if (budget.chars > MAX_TEXT) throw new Error("oversized-atom");
      return s;
    };
    if (node.nodeType === 3) return count(node.data);
    if (node.nodeType !== 1) throw new Error("unsupported-atom-node");
    const ce = node.getAttribute("contenteditable");
    if ((ce !== null && ce !== "false") ||
        /^(INPUT|TEXTAREA|SELECT|IFRAME|OBJECT|EMBED|SCRIPT|STYLE|FOREIGNOBJECT)$/i.test(node.tagName))
      throw new Error("unsafe-atom-child");
    const attrs = Array.from(node.attributes, a => [count(a.name), count(a.value)])
      .sort((a,b) => a[0].localeCompare(b[0]));
    return [count(node.namespaceURI || "") + ":" + count(node.tagName), attrs,
      Array.from(node.childNodes, n => atomTree(n,budget,depth+1))];
  }

  function sameAtomPayload(left, right, requireIdentity = false) {
    return left.length === right.length && left.every((a,i) =>
      a.signature === right[i].signature && (!requireIdentity || a.node === right[i].node));
  }

  function atomBoundary(host, point) {
    if (!point || point.node.tagName !== "P" || point.node.parentElement !== host) return false;
    const children = point.node.childNodes;
    return pmAtom(host, children[point.offset]) || pmAtom(host, children[point.offset-1]);
  }

  // A trailing PM BR is never an insertion destination, including a line
  // containing only a pill. A sole paragraph also has unambiguous host edges.
  function atomCaretPoint(host, point) {
    if (!point) return null;
    let {node,offset} = point;
    if (node === host && host.childNodes.length === 1 && (offset === 0 || offset === 1)) {
      node = host.firstChild;
      if (node.tagName !== "P") return null;
      offset = offset === 0 ? 0 : node.childNodes.length;
    } else if (pmTrailingBreak(host,node)) {
      node = node.parentElement; offset = node.childNodes.length-1;
    }
    if (node?.tagName !== "P" || node.parentElement !== host ||
        !Array.from(node.childNodes).some(n => pmAtom(host,n))) return null;
    if (offset > 0 && pmTrailingBreak(host,node.childNodes[offset-1])) offset--;
    return {node,offset};
  }

  function editTouchesAtom(previous, next, pending) {
    if (pending) return previous.slice(pending.start,pending.end).includes(ATOM) ||
      pending.replacement.includes(ATOM);
    if (previous === next) return false;
    let start=0, suffix=0;
    while(start<previous.length && start<next.length && previous[start]===next[start]) start++;
    while(suffix<previous.length-start && suffix<next.length-start &&
          previous[previous.length-1-suffix]===next[next.length-1-suffix]) suffix++;
    return previous.slice(start,previous.length-suffix).includes(ATOM) ||
      next.slice(start,next.length-suffix).includes(ATOM);
  }

  function scanRich(host, locations = []) {
    if (!host?.isConnected) return null;
    const offsets = locations.map(() => null);
    const points = [];
    const nodes = [];
    const atoms = [];
    const atomBudget = {nodes:0, chars:0};
    let value = "";

    function mark(node, offset) {
      for (let i = 0; i < locations.length; i++) {
        if (locations[i].node === node && locations[i].offset === offset) offsets[i] = value.length;
      }
      if (!points[value.length]) points[value.length] = [];
      points[value.length].push({ node, offset });
    }

    function walk(node) {
      if (nodes.length >= MAX_NODES) throw new Error("oversized-rich-dom");
      nodes.push(node);
      if (node.nodeType === 3) {
        // Reserve U+FFFC in PM logical streams; literal text must not alias atoms.
        if (host.classList?.contains("ProseMirror") && node.data.includes(ATOM))
          throw new Error("reserved-atom-character");
        for (let i = 0; i <= node.data.length; i++) {
          mark(node, i);
          if (i < node.data.length) {
            value += node.data[i];
            if (value.length > MAX_TEXT) throw new Error("oversized-rich-text");
          }
        }
        return;
      }
      if (node.nodeType !== 1 && node.nodeType !== 11) throw new Error("unsupported-rich-node");
      if (node.nodeType === 1) {
        if (pmAtom(host,node)) {
          const signature = JSON.stringify(atomTree(node,atomBudget));
          atoms.push({node,signature,offset:value.length});
          value += ATOM;
          if (value.length > MAX_TEXT || nodes.length + atomBudget.nodes > MAX_NODES)
            throw new Error("oversized-rich-dom");
          return;
        }
        if (!ALLOWED.has(node.tagName) ||
            (node !== host && node.getAttribute("contenteditable") !== null) ||
            node.getAttribute("aria-hidden") === "true") throw new Error("unsafe-rich-child");
        if (node.tagName === "BR") {
          if (pmTrailingBreak(host, node)) { mark(node, 0); return; }
          value += "\n";
          return;
        }
      }
      const children = node.childNodes;
      for (let i = 0; i < children.length; i++) {
        if (i > 0 && (BLOCKS.has(children[i - 1].tagName) || BLOCKS.has(children[i].tagName))) {
          value += "\n";
        }
        if (value.length > MAX_TEXT) throw new Error("oversized-rich-text");
        mark(node, i);
        walk(children[i]);
      }
      mark(node, children.length);
    }

    try { walk(host); } catch (_) { return null; }
    return { value, offsets, points, nodes, atoms };
  }

  function sameNodes(left, right) {
    return left.length === right.length && left.every((node, index) => node === right[index]);
  }

  // MYNA_R3_S2A: allow only equivalent DOM normalization after our own write.
  // Adjacent text nodes are one run; all element boundaries and attributes
  // remain significant. No page text or fingerprint is exported.
  // MYNA_R3_S2B1_REV5: the first insertion into an empty PM paragraph
  // changes UI decorations independently of the logical document.
  const BOOTSTRAP_UI = new Set([
    "data-placeholder", "data-empty", "data-is-empty", "data-editor-empty",
    "data-state", "data-focused", "data-focus", "aria-placeholder", "aria-describedby"
  ]);
  function canonicalTree(node, host, bootstrapParagraph = null) {
    if (node.nodeType === 3) return node.data;
    if (pmAtom(host,node)) return atomTree(node);
    let attrs = Array.from(node.attributes || [], a => [a.name, a.value]);
    if (bootstrapParagraph && node === host) {
      // The live host is the very same object, still checked by safe(). Its
      // layout/classes may change when the placeholder disappears. Do not
      // ignore role, editability, readonly, IDs, or arbitrary data attributes.
      attrs = attrs.filter(([name]) => name !== "class" && name !== "style" &&
        !BOOTSTRAP_UI.has(name));
    } else if (node === bootstrapParagraph) {
      // MYNA_R3_S2B1_REV6: ChatGPT toggles data-empty-paragraph on the
      // exact paragraph being bootstrapped. Treat it as a rendering marker
      // only here, not on the host, adjacent paragraphs, or later commits.
      // MYNA_R3_S2B1_REV7: the sole paragraph of a previously empty
      // document also changes its class attribute when the first text arrives.
      // Only the bootstrap fingerprint uses this exception. The strict
      // fingerprint remains unchanged and subsequent commits use it again.
      const soleParagraph = host.childNodes.length === 1 && host.firstChild === node;
      attrs = attrs.filter(([name]) => name !== "data-empty-paragraph" &&
        !(soleParagraph && name === "class") && !BOOTSTRAP_UI.has(name));
    }
    // Only known placeholder decorations on top-level PM paragraphs.
    // All other attributes and all real content remain significant.
    if (host.classList?.contains("ProseMirror") && node.tagName === "P" &&
        node.parentElement === host) {
      attrs = attrs.flatMap(([name, value]) => {
        if (name === "data-placeholder") return [];
        if (name === "class") {
          const rest = value.split(/\s+/).filter(c => c && !["is-empty", "is-editor-empty", "placeholder"].includes(c)).join(" ");
          return rest ? [[name, rest]] : [];
        }
        return [[name, value]];
      });
    }
    attrs.sort((a, b) => a[0].localeCompare(b[0]));
    const children = [];
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        if (!child.data.length) continue;
        if (typeof children[children.length - 1] === "string") {
          children[children.length - 1] += child.data;
        } else children.push(child.data);
      } else if (!pmTrailingBreak(host, child)) children.push(canonicalTree(child, host, bootstrapParagraph));
    }
    return [node.tagName, attrs, children];
  }

  function fingerprint(host, bootstrapPath = null) {
    const p = bootstrapPath?.length === 1 && host.classList?.contains("ProseMirror")
      ? host.children[bootstrapPath[0]] : null;
    return JSON.stringify(canonicalTree(host, host, p?.tagName === "P" ? p : null));
  }

  function recoveryMatches(host, recovery) {
    return fingerprint(host) === recovery.fingerprint ||
      (recovery.bootstrapFingerprint !== null && recovery.bootstrapFingerprint !== undefined &&
       fingerprint(host, recovery.path) === recovery.bootstrapFingerprint);
  }

  // Log only structural differences and booleans, never text or attribute values.
  function recoveryDetail(host, shot, expected, recovery) {
    const actual = shot?.value;
    let prefix = 0, suffix = 0;
    if (typeof actual === "string") {
      while (prefix < Math.min(expected.length,actual.length) && expected[prefix] === actual[prefix]) prefix++;
      while (suffix < Math.min(expected.length,actual.length)-prefix &&
          expected[expected.length-1-suffix] === actual[actual.length-1-suffix]) suffix++;
    }
    const changes = [];
    function compare(a,b,path) {
      if (changes.length >= 16) return;
      if (typeof a !== typeof b || (Array.isArray(a) && (!Array.isArray(b) || a[0] !== b[0]))) {
        changes.push({path,kind:"node-kind"}); return;
      }
      if (typeof a === "string") { if(a !== b) changes.push({path,kind:"text-run"}); return; }
      if (!Array.isArray(a) || !Array.isArray(b)) return;
      const left = new Map(a[1]), right = new Map(b[1]);
      const attrs = Array.from(new Set([...left.keys(),...right.keys()])).filter(k=>left.get(k)!==right.get(k))
        .slice(0,12).map(k=>/^[a-zA-Z0-9_:-]{1,64}$/.test(k)?k:"other");
      if (attrs.length) changes.push({path,kind:"attributes",names:attrs});
      if (a[2].length !== b[2].length) changes.push({path,kind:"child-count",expected:a[2].length,actual:b[2].length});
      for(let i=0;i<Math.min(a[2].length,b[2].length)&&changes.length<16;i++) compare(a[2][i],b[2][i],path+"/"+i);
    }
    try { compare(JSON.parse(recovery.fingerprint),canonicalTree(host,host),"root"); } catch (_) {}
    return {expectedLength:expected.length, actualLength:actual?.length ?? null,
      textEqual:actual===expected, strictTreeEqual:fingerprint(host)===recovery.fingerprint,
      bootstrap:typeof recovery.bootstrapFingerprint === "string", treeChanges:changes,
      commonPrefix:prefix, commonSuffix:suffix,
      equalIgnoringBoundaryWhitespace:typeof actual === "string" && actual.trim()===expected.trim(),
      equalWithSpaceNbsp:typeof actual === "string" && actual.replace(/\u00a0/g," ")===expected.replace(/\u00a0/g," ")};
  }

  function elementPath(host, node) {
    const path = [];
    for (let el = node; el !== host;) {
      const parent = el?.parentElement;
      if (!parent) return null;
      const index = Array.from(parent.children).indexOf(el);
      if (index < 0) return null;
      path.unshift(index);
      el = parent;
    }
    return path;
  }

  function recoveryPoint(host, shot, at, path) {
    let parent = host;
    for (const i of path) {
      parent = parent.children[i];
      if (!parent) return null;
    }
    const candidates = (shot.points[at] || []).filter(p =>
      p.node.nodeType === 3 && p.node.parentElement === parent);
    // At a split text-run boundary keep the left affinity of our own insertion.
    return candidates.find(p => p.offset > 0 && p.offset === p.node.data.length) ||
      (candidates.length === 1 ? candidates[0] : null);
  }

  function belongsTo(host, node) {
    return node === host || host.contains(node);
  }

  function selectionInfo(host) {
    const selection = document.getSelection();
    if (!selection || selection.rangeCount !== 1) return null;
    const range = selection.getRangeAt(0);
    if (!belongsTo(host, range.startContainer) || !belongsTo(host, range.endContainer)) return null;
    const shot = scanRich(host, [
      { node: range.startContainer, offset: range.startOffset },
      { node: range.endContainer, offset: range.endOffset },
    ]);
    if (!shot || shot.offsets.some((n) => n === null)) return null;
    return { selection, range, start: shot.offsets[0], end: shot.offsets[1] };
  }

  function positionAt(shot, index) {
    const positions = shot.points[index] || [];
    const texts = positions.filter((point) => point.node.nodeType === 3);
    if (texts.length && texts.every((point) => point.node === texts[0].node)) return texts[0];
    return positions.length === 1 ? positions[0] : null;
  }

  // MYNA_R3_LINE_PROBE: bounded metadata only, no text, URLs or HTML.
  function lineProbe(host, stage, reason = "", bookmark = null, detail = null) {
    try {
      const storage = globalThis.browser?.storage?.local;
      if (!storage || !host.classList?.contains("ProseMirror")) return;
      const sel = document.getSelection();
      const range = sel?.rangeCount === 1 ? sel.getRangeAt(0) : null;
      const node = bookmark?.startContainer || range?.startContainer;
      const offset = bookmark?.startOffset ?? range?.startOffset ?? null;
      const el = node?.nodeType === 1 ? node : node?.parentElement;
      const p = el?.closest?.("p") || (node === host ? host.childNodes[offset] : null);
      function describe(n) {
        if (n.nodeType === 3) {
          const counts = {space:0, nbsp:0, lf:0, cr:0, tab:0, zwsp:0, bom:0, other:0};
          const map = {32:"space",160:"nbsp",10:"lf",13:"cr",9:"tab",8203:"zwsp",65279:"bom"};
          for (let i=0;i<Math.min(n.data.length,1000);i++) counts[map[n.data.charCodeAt(i)] || "other"]++;
          return {tag:"#text", length:n.data.length, counts};
        }
        return {tag: /^[A-Z0-9-]{1,25}$/.test(n.nodeName) ? n.nodeName : "other",
          trailingBreak:n.classList?.contains("ProseMirror-trailingBreak") === true,
          trailingRecognized:pmTrailingBreak(host,n),
          atomicPill:pmAtom(host,n) === true,
          ariaHidden:n.getAttribute?.("aria-hidden") === "true",
          editableAttribute:n.hasAttribute?.("contenteditable") === true,
          attributes:n.attributes?.length || 0, children:n.childNodes?.length || 0};
      }
      const local = p?.tagName === "P" && host.contains(p) ? p : null;
      const data = {time:new Date().toISOString(), reason, focused:document.activeElement===host,
        collapsed:sel?.isCollapsed === true, rangeCount:sel?.rangeCount || 0,
        selectionInside:belongsTo(host,sel?.anchorNode), node:node?.nodeName || null, offset,
        hostChildren:host.childNodes.length, ...(detail ? {comparison:detail} : {}), paragraph:local ? {direct:local.parentElement===host,
          recognizedEmpty:isEmptyParagraph(host,local), childCount:local.childNodes.length,
          children:Array.from(local.childNodes).slice(0,12).map(describe)} : null};
      Promise.resolve(storage.set({["mynaR3Line_"+stage]:data})).catch(()=>{});
    } catch (_) { /* Diagnostic must never affect dictation. */ }
  }

  class RichAnchor {
    constructor(host) {
      lineProbe(host,"capture");
      let selection = selectionInfo(host);
      const shot = scanRich(host);
      if (!shot) {
        lineProbe(host,"failure","capture-snapshot-refused");
        throw new Error("Unsupported rich editor");
      }
      const live = document.getSelection();
      // Normalize a real collapsed caret in any empty direct paragraph to the
      // position BEFORE its trailing BR. A missing range is only recoverable
      // in a completely empty, focused single-paragraph host.
      let p = null;
      if (document.activeElement === host && live) {
        if (live.rangeCount === 1 && live.isCollapsed && belongsTo(host, live.anchorNode)) {
          const raw = live.getRangeAt(0);
          p = emptyParagraphAt(host, raw.startContainer, raw.startOffset);
        } else if (live.rangeCount === 0 && shot.value === "") {
          p = emptyParagraph(host);
        }
        if (p) {
          const offset = scanRich(host, [{node:p, offset:0}])?.offsets[0];
          // The paragraph identity is proven by the raw collapsed DOM range.
          // Both sides of a rendering-only marker represent its start.
          if (Number.isInteger(offset)) {
            const range = document.createRange();
            range.setStart(p, 0); range.collapse(true);
            selection = { selection: live, range, start: offset, end: offset };
          } else p = null;
        }
      }
      if (!selection || !selection.range.collapsed || selection.start !== selection.end) {
        lineProbe(host,"failure","capture-selection-refused");
        throw new Error("Select a collapsed rich caret");
      }
      this.host = host;
      this.anchor = new root.MynaTextAnchor(shot.value, selection.start);
      this.nodes = shot.nodes;
      this.atoms = shot.atoms;
      this.pending = null;
      this.sending = false;
      this.recovery = null;
      this.emptyBootstrap = p ? { fingerprint: fingerprint(host), path: elementPath(host,p) } : null;
      this.failureReason = null;
      this.bookmark = document.createRange();
      this.bookmark.setStart(selection.range.startContainer, selection.range.startOffset);
      this.bookmark.collapse(true);
    }

    safe() {
      return this.host.isConnected && editingHost(this.host) === this.host;
    }

    fail(reason, detail = null) {
      this.failureReason = reason;
      lineProbe(this.host,"failure",reason,this.bookmark,detail);
      return false;
    }

    beforeInput(event) {
      // Resolve any normalization of our previous commit before a real edit.
      if (this.recovery && !this.observe()) {
        this.anchor.invalidate(this.failureReason || "pre-input-recovery");
        return;
      }
      this.recovery = null;
      this.pending = null;
      if (event.isComposing || !["insertText", "insertReplacementText"].includes(event.inputType) ||
          typeof event.data !== "string") return;
      const ranges = typeof event.getTargetRanges === "function" ? event.getTargetRanges() : [];
      const range = ranges.length === 1 ? ranges[0] : selectionInfo(this.host)?.range;
      if (!range) return;
      const shot = scanRich(this.host, [
        { node: range.startContainer, offset: range.startOffset },
        { node: range.endContainer, offset: range.endOffset },
      ]);
      if (!shot || shot.offsets.some((n) => n === null)) return;
      this.pending = { start: shot.offsets[0], end: shot.offsets[1], replacement: event.data };
    }

    observe(fromInput = false) {
      if (!this.safe()) return this.fail("host-invalid");
      const shot = scanRich(this.host);
      if (!shot) return this.fail("snapshot-refused");
      const changed = !sameNodes(this.nodes, shot.nodes);
      // Equivalent atom recreation is only allowed by the existing verified
      // own-write recovery path, never by an untracked user/page mutation.
      if (this.atoms.length || shot.atoms.length) {
        const equivalentOwnWrite = this.recovery && shot.value === this.anchor.value &&
          recoveryMatches(this.host,this.recovery);
        if (!sameAtomPayload(this.atoms,shot.atoms,!equivalentOwnWrite))
          return this.fail("protected-atom-changed");
        if (editTouchesAtom(this.anchor.value,shot.value,this.pending))
          return this.fail("protected-atom-edit");
      }
      if (this.recovery) {
        if (shot.value === this.anchor.value && recoveryMatches(this.host,this.recovery)) {
          const saved = scanRich(this.host,[{node:this.bookmark.startContainer,offset:this.bookmark.startOffset}]);
          if (changed || saved?.offsets[0] !== this.anchor.offset) {
            const point = recoveryPoint(this.host, shot, this.anchor.offset, this.recovery.path);
            if (!point) return this.fail("recovery-position-ambiguous");
            this.bookmark.setStart(point.node, point.offset);
            this.bookmark.collapse(true);
          }
        } else if (!fromInput) return this.fail("recovery-document-changed",
          recoveryDetail(this.host,shot,this.anchor.value,this.recovery));
      } else if (changed && !fromInput) {
        const boot = this.emptyBootstrap;
        let p = null;
        if (boot?.path && shot.value === this.anchor.value &&
            fingerprint(this.host) === boot.fingerprint) {
          p = this.host;
          for (const i of boot.path) p = p?.children[i];
          if (!isEmptyParagraph(this.host,p) ||
              scanRich(this.host,[{node:p,offset:0}])?.offsets[0] !== this.anchor.offset) p = null;
        }
        if (!p) return this.fail("untracked-dom-change");
        this.bookmark.setStart(p, 0);
        this.bookmark.collapse(true);
      }
      const pending = this.pending;
      this.pending = null;
      if (!this.anchor.observe(shot.value, pending)) return this.fail(this.anchor.reason || "anchor-observe");
      if (fromInput && this.recovery && fingerprint(this.host) !== this.recovery.fingerprint) this.recovery = null;
      this.nodes = shot.nodes;
      this.atoms = shot.atoms;
      if (fromInput) this.emptyBootstrap = null;
      return true;
    }

    insert(text) {
      if (!this.lineProbeWritten) {
        this.lineProbeWritten = true;
        lineProbe(this.host,"write","",this.bookmark);
      }
      if (!this.observe()) return false;
      if (!text.length) return true;
      if (this.host.classList?.contains("ProseMirror") && text.includes(ATOM))
        return this.fail("reserved-atom-character");
      return this.anchor.insert(text, (value, at) => {
        const shot = scanRich(this.host, [
          { node: this.bookmark.startContainer, offset: this.bookmark.startOffset },
        ]);
        if (!shot) return this.fail("write-snapshot-refused");
        const previousPoint = shot.offsets[0] === at
          ? { node: this.bookmark.startContainer, offset: this.bookmark.startOffset } : null;
        const textPoint = positionAt(shot, at);
        // A caret at the boundary between two paragraphs belongs inside the
        // following paragraph, not as a new text node between block elements.
        const p = previousPoint && emptyParagraphAt(this.host, previousPoint.node, previousPoint.offset);
        const local = p && scanRich(this.host,[{node:p,offset:0}])?.offsets[0] === at;
        const candidate = atomCaretPoint(this.host,previousPoint);
        const atomicPoint = candidate && atomBoundary(this.host,candidate) &&
          scanRich(this.host,[candidate])?.offsets[0] === at ? candidate : null;
        const point = local ? { node: p, offset: 0 } : atomicPoint ||
          ((atomBoundary(this.host,previousPoint) || previousPoint?.node.nodeType === 3)
          ? previousPoint : (textPoint || previousPoint));
        if (!point) return this.fail("write-position-ambiguous");
        const current = selectionInfo(this.host);
        const focused = document.activeElement === this.host;
        const liveBefore = document.getSelection();
        const sameBlank = p && liveBefore?.rangeCount === 1 && liveBefore.isCollapsed &&
          emptyParagraphAt(this.host, liveBefore.anchorNode, liveBefore.anchorOffset) === p;
        const followCaret = focused && (current?.range.collapsed && current.start === at && current.end === at ||
          sameBlank || (p && liveBefore?.rangeCount === 0));
        const preserved = focused && current ? current.range.cloneRange() : null;
        const inserted = document.createTextNode(value);
        try {
          const range = document.createRange();
          range.setStart(point.node, point.offset);
          range.collapse(true);
          range.insertNode(inserted);
          const expected = shot.value.slice(0, at) + value + shot.value.slice(at);
          if (scanRich(this.host)?.value !== expected) {
            inserted.remove();
            return this.fail("write-text-mismatch");
          }
          const recoveryPath = elementPath(this.host, inserted.parentElement);
          const recovery = this.host.classList?.contains("ProseMirror") ? {
            fingerprint: fingerprint(this.host),
            path: recoveryPath,
            bootstrapFingerprint: local && recoveryPath?.length === 1
              ? fingerprint(this.host,recoveryPath) : null,
          } : null;
          const selection = document.getSelection();
          if (followCaret || preserved) {
            const replacement = document.createRange();
            if (followCaret) {
              replacement.setStart(inserted, inserted.data.length);
              replacement.collapse(true);
            }
            selection.removeAllRanges();
            selection.addRange(followCaret ? replacement : preserved);
          }
          this.sending = true;
          try {
            this.host.dispatchEvent(new InputEvent("input", {
              bubbles: true, composed: true, data: value, inputType: "insertText",
            }));
          } finally {
            this.sending = false;
          }
          const after = scanRich(this.host);
          if (after && !sameAtomPayload(shot.atoms,after.atoms))
            return this.fail("protected-atom-changed");
          if (!this.safe() || after?.value !== expected) return this.fail("post-input-text-mismatch",
            recovery && this.safe() ? recoveryDetail(this.host,after,expected,recovery) : null);
          let next = null;
          if (recovery) {
            if (!recovery.path || !recoveryMatches(this.host,recovery))
              return this.fail("post-input-structure-changed",recoveryDetail(this.host,after,expected,recovery));
            next = recoveryPoint(this.host, after, at + value.length, recovery.path);
          } else if (inserted.isConnected) next = { node: inserted, offset: inserted.data.length };
          if (!next) return this.fail("post-input-position-ambiguous");
          this.bookmark.setStart(next.node, next.offset);
          this.bookmark.collapse(true);
          // MYNA_R3_S2B1_REV2: normalization during input dispatch may
          // relocate the live selection to an element boundary. Restore the
          // verified text point only for a caret that was following our anchor.
          // Never move an independent caret or a selection in another field.
          const live = document.getSelection();
          if (recovery && followCaret && document.activeElement === this.host &&
              live && live.rangeCount === 1 && live.isCollapsed &&
              belongsTo(this.host, live.anchorNode)) {
            const caret = document.createRange();
            caret.setStart(next.node, next.offset);
            caret.collapse(true);
            live.removeAllRanges();
            live.addRange(caret);
          }
          this.recovery = recovery;
          this.emptyBootstrap = null;
          this.nodes = after.nodes;
          this.atoms = after.atoms;
          return true;
        } catch (_) {
          return this.fail("write-dom-exception");
        }
      });
    }
  }

  root.MynaRichAnchor = RichAnchor;
  root.MynaRichEditingHost = editingHost;
  if (typeof module === "object" && module.exports) module.exports = { scanRich, editingHost, RichAnchor };
})(globalThis);
