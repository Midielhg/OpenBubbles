// Shows an OpenBubbles account picker under login fields and fills the chosen account.
// Nothing is filled until the user clicks an account; the page never sees the list of accounts
// (it lives in a closed shadow root).

(() => {
  if (window.__openBubblesPasswords) return;
  window.__openBubblesPasswords = true;

  const USERNAME_HINT = /user|e-?mail|login|log-in|sign-?in|account|phone|identifier|correo|usuario/i;
  // names of a sign-in box that only show in its wording, e.g. "Member number"
  const MEMBER_HINT = /\b(member|customer|client|employee|subscriber|access|card ?holder|online|web)\b.{0,12}\b(id|number|no|code)\b/i;
  const LOOKUP_TTL_MS = 30000; // after this, answer from memory but ask OpenBubbles again
  const LOOKUP_STALE_MS = 10 * 60 * 1000; // after this, wait for the new answer
  const NEXT_STEP_MS = 2 * 60 * 1000;
  // inlined so the icon needn't be exposed to every website (web_accessible_resources)
  const ICON = "data:image/png;base64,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";

  let lookup = null; // the last good answer { at, res }
  let lookingUp = null; // the question on its way
  let host = null;
  let shadow = null;
  let list = null;
  let suppressUntil = 0;
  let suppressOnly = null; // when set, only this box is kept from reopening the menu until then
  const dismissed = new WeakSet();

  // ---------- web components ----------
  //
  // Many sites build their sign-in boxes as web components: the box sits in a shadow root, where
  // document.activeElement and querySelectorAll don't reach.

  let components = false; // set once a box in a shadow root was used; until then stay on the fast path
  const watchedRoots = new WeakSet();

  const isOurs = (el) => (el.localName || "").startsWith("openbubbles-");

  function shadowOf(el) {
    if (!(el instanceof HTMLElement) || isOurs(el)) return null;
    try {
      if (chrome.dom && chrome.dom.openOrClosedShadowRoot) return chrome.dom.openOrClosedShadowRoot(el);
    } catch (_) {}
    return el.openOrClosedShadowRoot || el.shadowRoot || null;
  }

  // focus moving inside one shadow root, and forms submitted there, can't be seen from the document
  function watchRoot(root) {
    components = true;
    if (watchedRoots.has(root)) return;
    watchedRoots.add(root);
    root.addEventListener("focusin", onFocus, true);
    root.addEventListener("focusout", onBlur, true);
    root.addEventListener("submit", onSubmit, true);
  }

  // the focused element, wherever it is
  function deepActive() {
    let el = document.activeElement;
    for (let s; el && (s = shadowOf(el)) && s.activeElement; el = s.activeElement) watchRoot(s);
    return el;
  }

  // what an event is really about (closed components only name themselves)
  function targetOf(e) {
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    if (!(el instanceof Element)) return el;
    const root = el.getRootNode();
    if (root instanceof ShadowRoot) watchRoot(root);
    const inner = shadowOf(el);
    return inner && inner.activeElement ? deepActive() : el;
  }

  // every input under [root], in page order
  function inputsIn(root) {
    if (!components) return [...root.querySelectorAll("input")];
    const found = [];
    const walk = (node) => {
      for (const el of node.querySelectorAll("*")) {
        if (el instanceof HTMLInputElement) {
          found.push(el);
          continue;
        }
        const inner = shadowOf(el);
        if (!inner) continue;
        watchRoot(inner);
        walk(inner);
      }
    };
    walk(root);
    return found;
  }

  // el.closest that also looks outside the component
  function closestAcross(el, selector) {
    for (let node = el; node; node = node.getRootNode().host) {
      const found = node.closest(selector);
      if (found) return found;
    }
    return null;
  }

  // ---------- field detection ----------

  function visible(el) {
    if (!el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0";
  }

  function usable(el) {
    // empty read-only boxes count: some sites keep them read-only until they're focused
    return el instanceof HTMLInputElement && !el.disabled && (!el.readOnly || !el.value) && visible(el);
  }

  // Password boxes with a "show password" eye turn into text boxes when revealed, so remember every
  // box that has been a password box, and recognize the usual password names and autocomplete hints.
  const seenPasswords = new WeakSet();

  function notePasswords(root = document) {
    for (const input of root.querySelectorAll('input[type="password"]')) seenPasswords.add(input);
  }

  function isPassword(el) {
    if (!(el instanceof HTMLInputElement)) return false;
    if (el.type === "password" || seenPasswords.has(el)) return true;
    if (el.type !== "text") return false;
    return /current-password|new-password/i.test(el.autocomplete || "") ||
      /^(pass(word)?|passwd|pwd|pw)$|password/i.test(`${el.name} ${el.id}`.trim());
  }

  function passwordInputs(root) {
    return inputsIn(root).filter(isPassword);
  }

  function isTextLike(el) {
    return el instanceof HTMLInputElement && ["text", "email", "tel"].includes(el.type) && !isPassword(el);
  }

  function isNewPassword(el) {
    return /new-password/i.test(el.autocomplete || "");
  }

  function scopeOf(el) {
    return el.form || closestAcross(el, "form") || (components ? document : el.getRootNode());
  }

  function follows(a, b) {
    // true when b comes after a in the document
    if (components && a.getRootNode() !== b.getRootNode()) {
      // in different components: compare the outermost parts that share a parent document
      const chain = (el) => {
        const out = [];
        for (let node = el; node; node = node.getRootNode().host) out.push(node);
        return out;
      };
      const others = chain(b);
      for (const x of chain(a)) {
        const y = others.find((o) => o.getRootNode() === x.getRootNode());
        if (y) return x !== y && !!(x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING);
      }
      return false;
    }
    return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  }

  // The box before the password is usually the user name, but some forms ask for something else in
  // between (branch, company code): among the last few, take the one that says it's the user name.
  function usernameFor(password) {
    const before = inputsIn(scopeOf(password)).filter((e) => isTextLike(e) && usable(e) && follows(e, password)).slice(-4);
    const rank = (e) => {
      if (/username/i.test(e.autocomplete || "")) return 3;
      if (isSearchLike(e)) return -1;
      if (e.type === "email" || /user|e-?mail|log-?in|identifier|correo|usuario/i.test(`${e.autocomplete} ${e.name} ${e.id}`)) return 2;
      return looksLikeUsername(e) ? 1 : 0;
    };
    let best = null;
    for (const e of before) if (!best || rank(e) >= rank(best)) best = e;
    return best;
  }

  // Search boxes, filters and pickers (e.g. Cloudflare's account switcher) aren't sign-in fields,
  // even when they mention "account"
  const SEARCH_HINT = /search|filter|find|query|lookup|jump to|go to|switch|select|choose|buscar/i;

  function isSearchLike(el) {
    if (el.type === "search") return true;
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (role === "combobox" || role === "searchbox") return true;
    if (el.getAttribute("aria-autocomplete") === "list" || el.hasAttribute("aria-activedescendant")) return true;
    if (el.closest('[role="search"], [role="combobox"], [role="listbox"], [role="menu"], [role="dialog"] [role="combobox"], search')) return true;
    return SEARCH_HINT.test([el.name, el.id, el.placeholder, el.getAttribute("aria-label")].join(" "));
  }

  function looksLikeUsername(el) {
    if (/username|email/i.test(el.autocomplete || "")) return true;
    if (isSearchLike(el)) return false;
    if (el.type === "email") return true;
    const own = [el.name, el.id, el.placeholder, el.getAttribute("aria-label")].join(" ");
    return USERNAME_HINT.test(own) || MEMBER_HINT.test(`${own} ${labelText(el)}`);
  }

  // Creating an account or setting a new password: offer a strong password instead of saved logins.
  const SIGNUP_HINT = /sign ?up|create (an |your )?account|register|join now|new password|choose (a )?password|set (a |your )?password|confirm password|crear (una )?cuenta|registr/i;

  function isCurrentPassword(el) {
    return /current-password/i.test(el.autocomplete || "") || /current|old|existing/i.test(`${el.name} ${el.id}`);
  }

  function isSignup(password) {
    if (isNewPassword(password)) return true;
    if (isCurrentPassword(password)) return false;
    if (/new|confirm|create|repeat|again|verify/i.test(`${password.name} ${password.id} ${password.placeholder} ${password.getAttribute("aria-label") || ""}`)) return true;
    // a new password and its confirmation (pages often keep hidden password boxes for other
    // steps, e.g. Microsoft's sign-in pages, so only count the ones shown)
    if (passwordInputs(scopeOf(password)).filter(usable).length >= 2) return true;
    // The form's own button and heading say what it is ("Log in" vs "Create account"). Page text is
    // a weaker hint, since sign-in pages link to "Create an account" and sign-up pages to "Log in",
    // so a sign-up judged only from it still offers saved logins first (see show).
    const own = formWording(password);
    if (SIGNUP_HINT.test(own)) return true;
    if (LOGIN_HINT.test(own)) return false;
    return SIGNUP_HINT.test(nearbyText(password).slice(0, 3000)) ? "guess" : false;
  }

  const LOGIN_HINT = /\blog ?in\b|\blogin\b|\bsign ?in\b|\bsign on\b|iniciar sesi[oó]n|entrar|acceder/i;

  // text of the form's submit button(s) and the closest heading above the password box
  function formWording(password) {
    const scope = scopeOf(password);
    const buttons = [...scope.querySelectorAll('button, input[type="submit"], [role="button"]')]
      .filter((b) => visible(b) && follows(password, b))
      .slice(0, 2)
      .map((b) => b.innerText || b.value || b.getAttribute("aria-label") || "");
    let heading = "";
    for (const h of document.querySelectorAll("h1, h2, h3, legend")) {
      if (visible(h) && follows(h, password)) heading = h.innerText || "";
    }
    return [...buttons, heading].join(" ");
  }

  // ---------- one-time code boxes ----------

  const CODE_HINT = /one.?time|otp|verification|verify|2fa|mfa|two.?factor|security.?code|passcode|auth.*code|totp|\bcode\b|c[oó]digo|token|pin\b/i;

  const NOT_CODE_HINT = /zip|postal|post.?code|promo|coupon|discount|gift|voucher|referral|invite|area.?code|country.?code|dial|product|tracking|sku/i;

  function labelText(el) {
    const ids = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
    const labelled = ids.map((id) => document.getElementById(id)?.innerText || "").join(" ");
    const label = el.labels && el.labels[0] ? el.labels[0].innerText : "";
    return `${label} ${labelled}`;
  }

  // a row of single-character boxes, one per digit (e.g. six boxes for a six-digit code)
  function digitBoxes(el) {
    if (el.maxLength !== 1) return null;
    let group = el.parentElement;
    for (let i = 0; group && i < 4; group = group.parentElement, i++) {
      const boxes = [...group.querySelectorAll("input")].filter((e) => e.maxLength === 1 && usable(e));
      if (boxes.length >= 4 && boxes.length <= 8) return boxes;
    }
    return null;
  }

  function isOneTimeCode(el) {
    if (!(el instanceof HTMLInputElement) || isPassword(el)) return false;
    if (!["text", "tel", "number", ""].includes(el.type)) return false;
    if (/one-time-code/i.test(el.autocomplete || "")) return true;
    if (/username|email/i.test(el.autocomplete || "") || el.type === "email") return false;
    if (digitBoxes(el)) return true;
    const words = [el.name, el.id, el.placeholder, el.getAttribute("aria-label"), labelText(el)].join(" ");
    if (!CODE_HINT.test(words) || NOT_CODE_HINT.test(words)) return false;
    // not a long free-text box
    return !(el.maxLength > 12);
  }

  function loginFieldsFor(el) {
    if (!usable(el)) return null;
    if (isOneTimeCode(el)) return { code: digitBoxes(el)?.[0] || el, boxes: digitBoxes(el) };
    if (isPassword(el)) {
      return { password: el, username: usernameFor(el), signup: isSignup(el) };
    }
    if (!isTextLike(el)) return null;
    const passwords = passwordInputs(scopeOf(el)).filter(
      (p) => usable(p) && !isNewPassword(p)
    );
    const next = passwords.find((p) => follows(el, p));
    if (next && usernameFor(next) === el) return { username: el, password: next };
    // username-only step (e.g. "enter your email" first, password on the next page)
    if (passwords.length === 0 && looksLikeUsername(el)) return { username: el, password: null };
    return null;
  }

  // ---------- which account is this sign-in for? ----------
  //
  // On a password-only step (e.g. Ring: the email is shown as text, with a "Change" link) the
  // account was picked a step earlier. Work out which one from a hidden user name field, the user
  // name typed on the previous step, or the address shown near the password box.

  const sameUser = (a, b) => (a || "").trim().toLowerCase() === (b || "").trim().toLowerCase();

  function hiddenUsername(fields) {
    const scope = scopeOf(fields.password || fields.username);
    const input = inputsIn(scope).find((e) =>
      e !== fields.password && e.value && e.type !== "password" &&
      (e.type === "hidden" || e.readOnly || !visible(e)) &&
      (/username|email/i.test(e.autocomplete || "") || /user|e-?mail|login|account|identifier/i.test(`${e.name} ${e.id}`)));
    return input ? input.value.trim() : "";
  }

  function nearbyText(el) {
    let text = "";
    for (let node = el.parentElement, i = 0; node && i < 6; node = node.parentElement, i++) {
      const t = node.innerText || "";
      if (t.length > 5000) break;
      text = t;
    }
    return text.toLowerCase();
  }

  async function chosenAccounts(fields, accounts) {
    const named = accounts.filter((a) => a.username);
    const pick = (name) => named.filter((a) => sameUser(a.username, name));
    const hidden = hiddenUsername(fields);
    if (hidden && pick(hidden).length) return pick(hidden);
    const remembered = await send({ type: "knownUsername" });
    if (remembered.ok && remembered.result && pick(remembered.result).length) return pick(remembered.result);
    // the address shown on the page; prefer the longest so "bob" doesn't also match "bob2@..."
    const text = nearbyText(fields.password || fields.username);
    const shown = named.filter((a) => text.includes(a.username.trim().toLowerCase()));
    return shown.filter((a) => !shown.some((b) => b !== a && b.username.length > a.username.length &&
      b.username.toLowerCase().includes(a.username.trim().toLowerCase())));
  }

  // ---------- talking to the extension ----------

  function send(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError || !res) resolve({ ok: false, error: "extension" });
          else resolve(res);
        });
      } catch (e) {
        resolve({ ok: false, error: "extension" }); // extension reloaded; page needs a refresh
      }
    });
  }

  function askAccounts() {
    if (lookingUp) return lookingUp;
    const asked = send({ type: "lookup" }).then((res) => {
      if (lookingUp === asked) {
        lookingUp = null;
        // only keep answers; after a failure (app closed, timed out) the next click asks again
        if (res.ok) lookup = { at: Date.now(), res };
      }
      return res;
    });
    lookingUp = asked;
    return asked;
  }

  // The site's saved logins. Answers from memory when it can, so the menu opens at once, and redraws
  // it if OpenBubbles then says something changed.
  function getAccounts() {
    const age = lookup ? Date.now() - lookup.at : Infinity;
    if (age < LOOKUP_TTL_MS) return Promise.resolve(lookup.res);
    const old = lookup && lookup.res;
    const asked = askAccounts();
    if (age > LOOKUP_STALE_MS || !(old.result?.accounts || []).length) return asked;
    asked.then((res) => {
      if (!res.ok || !field || field.code || JSON.stringify(res.result) === JSON.stringify(old.result)) return;
      const fields = loginFieldsFor(field.anchor);
      if (fields) show(fields);
    });
    return Promise.resolve(old);
  }

  function forgetAccounts() {
    lookup = null;
    lookingUp = null;
  }

  // Ask before the first click, as soon as the page has a sign-in box
  let warmed = false;

  function warm() {
    if (warmed || lookup || document.visibilityState === "hidden" || orphaned()) return;
    warmed = true;
    askAccounts();
  }

  function warmIfSignIn() {
    if (!warmed && document.querySelector('input[type="password"], input[autocomplete~="username" i]')) warm();
  }

  // After the extension is updated or reloaded, scripts left in open pages can't reach it anymore;
  // the extension puts a fresh copy into those pages (background.js), so the old one steps aside.
  function orphaned() {
    try {
      return !chrome.runtime?.id;
    } catch (_) {
      return true;
    }
  }

  // ---------- dropdown ----------
  //
  // The menu is always drawn in the top frame, so a small embedded sign-in frame (like Apple's)
  // can't clip it. A field inside a frame reports where it is up the chain of frames (position
  // only); the account list travels through the extension's background worker, and the chosen
  // password goes straight back to the frame that has the field.

  const IS_TOP = window.top === window;
  const FILL_FAILED = "Couldn't fill this password. Check that OpenBubbles is open.";

  let field = null; // this frame's focused login field: { username, password, anchor, accounts, active, nonce }
  let menu = null; // top frame: the menu on screen { nonce, accounts, note, active, local, rect }
  let showGen = 0;
  const offsets = new Map(); // top frame: nonce -> field position in top-frame coordinates
  const pendingMenus = new Map(); // top frame: nonce -> { accounts, note }, waiting for its position
  const fieldsByNonce = new Map(); // frames: nonce -> fields to fill when the top frame's menu is used

  // !important inside the shadow root beats anything the page's own styles say about the host, so a
  // page can't make the menu invisible or move it under something else
  const HOST_STYLE = `:host { all: initial !important; display: block !important; position: fixed !important;
      left: 0 !important; top: 0 !important; z-index: 2147483647 !important; }`;

  // Puts one of our elements above everything on the page. An open pop-up window (a modal <dialog>)
  // blocks clicks on everything outside it, so for a box in one ours goes in there too.
  function mount(el, dialog) {
    el.setAttribute("popover", "manual");
    (dialog || document.documentElement).appendChild(el);
    try {
      el.showPopover();
    } catch (_) {} // older browsers: the z-index has to do
  }

  function modalAround(el) {
    try {
      return closestAcross(el, "dialog:modal");
    } catch (_) {
      return null;
    }
  }

  function topModal() {
    try {
      return [...document.querySelectorAll("dialog:modal")].pop() || null;
    } catch (_) {
      return null;
    }
  }

  const STYLE = `
    ${HOST_STYLE}
    .menu {
      position: fixed; z-index: 2147483647; min-width: 240px; max-width: 360px;
      max-height: min(360px, calc(100vh - 16px)); overflow-y: auto;
      background: #fff; color: #1d1d1f; border: 1px solid rgba(0,0,0,.12); border-radius: 12px;
      box-shadow: 0 10px 30px rgba(0,0,0,.18); padding: 6px; box-sizing: border-box;
      font: 13px/1.3 -apple-system, "Segoe UI", system-ui, sans-serif;
    }
    .head { display: flex; align-items: center; gap: 6px; padding: 4px 8px 6px; color: #6e6e73; font-size: 11px; }
    .head img { width: 14px; height: 14px; border-radius: 3px; }
    .item {
      display: flex; align-items: center; gap: 10px; padding: 8px; border-radius: 8px; cursor: pointer;
    }
    .item.active, .item:hover { background: #0a84ff; color: #fff; }
    .item.active .site, .item:hover .site { color: rgba(255,255,255,.85); }
    .key {
      flex: none; width: 28px; height: 28px; border-radius: 50%; background: #34c759; color: #fff;
      display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 600;
    }
    .text { min-width: 0; }
    .user { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .site { color: #6e6e73; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .note { padding: 8px; color: #6e6e73; }
    .key.passkey { background: #5e5ce6; font-size: 14px; }
    .key.generate { background: #ff9f0a; font-size: 14px; }
    .key.texted { background: #34c759; font-size: 14px; }
    .key.totp { background: #0a84ff; font-size: 14px; }
    .site.mono { font-family: ui-monospace, "Cascadia Mono", Consolas, monospace; font-size: 12.5px; letter-spacing: .3px; }
    @media (prefers-color-scheme: dark) {
      .menu { background: #2c2c2e; color: #f5f5f7; border-color: rgba(255,255,255,.12); }
      .head, .site, .note { color: #a1a1a6; }
    }
  `;

  function rectOf(el) {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, bottom: r.bottom, width: r.width };
  }

  // ----- drawing (top frame) -----

  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement("openbubbles-passwords");
    shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = STYLE;
    list = document.createElement("div");
    list.className = "menu";
    shadow.append(style, list);
    const near = menu.local ? field && field.anchor : menu.frame;
    mount(host, near && modalAround(near));
  }

  function removeMenu() {
    menu = null;
    if (host) host.remove();
    host = null;
  }

  // where a field in a frame is now: its place in the frame, wherever the frame has moved to
  function rectInFrame(frame, r) {
    const fr = frame.getBoundingClientRect();
    const cs = getComputedStyle(frame);
    const dx = fr.left + frame.clientLeft + (parseFloat(cs.paddingLeft) || 0);
    const dy = fr.top + frame.clientTop + (parseFloat(cs.paddingTop) || 0);
    return { left: r.left + dx, top: r.top + dy, bottom: r.bottom + dy, width: r.width };
  }

  function position() {
    if (!menu || !list) return;
    let r;
    if (menu.local) {
      const anchor = field && field.anchor;
      if (!anchor || !anchor.isConnected || !visible(anchor)) return closeMenu();
      r = rectOf(anchor);
    } else {
      if (!menu.frame.isConnected) return removeMenu();
      r = rectInFrame(menu.frame, menu.rect);
    }
    const menuHeight = list.offsetHeight || 0;
    let top = r.bottom + 4;
    if (top + menuHeight > window.innerHeight && r.top - menuHeight - 4 > 0) top = r.top - menuHeight - 4;
    const left = Math.max(4, Math.min(r.left, window.innerWidth - list.offsetWidth - 4));
    const at = {
      top: `${Math.max(4, top)}px`,
      left: `${left}px`,
      minWidth: `${Math.max(240, Math.min(r.width, 360))}px`,
      // the box was scrolled out of sight
      visibility: r.bottom < 0 || r.top > window.innerHeight ? "hidden" : "visible",
    };
    for (const [name, value] of Object.entries(at)) if (list.style[name] !== value) list.style[name] = value;
  }

  // While a menu is open, keep it on its box when the page moves things around, and put it back if
  // the page's own scripts removed it.
  let following = 0;

  function follow() {
    if (!following) following = setInterval(followOnce, 100);
  }

  function followOnce() {
    if (IS_TOP ? !menu : !field) {
      clearInterval(following);
      following = 0;
    } else if (IS_TOP) {
      if (menu.local && field && !field.anchor.isConnected) {
        // the page swapped the box for a new one
        closeMenu();
        const el = deepActive();
        const fields = el && loginFieldsFor(el);
        if (fields) show(fields);
      } else if (host && !host.isConnected && (menu.revived || 0) < 5) {
        menu.revived = (menu.revived || 0) + 1;
        renderMenu();
      } else {
        position();
      }
    } else {
      reportPosition();
    }
  }

  // tells the page around this frame where the field is (position only)
  function reportPosition() {
    if (!field.anchor.isConnected) return closeMenu();
    const rect = rectOf(field.anchor);
    if (rect.bottom < 0 || rect.top > window.innerHeight) return closeMenu();
    const key = JSON.stringify(rect);
    if (key === field.reported) return;
    field.reported = key;
    window.parent.postMessage({ __openbubbles: "offset", nonce: field.nonce, rect }, "*");
  }

  function header() {
    const head = document.createElement("div");
    head.className = "head";
    const img = document.createElement("img");
    img.src = ICON;
    head.append(img, document.createTextNode("Passwords"));
    return head;
  }

  function renderMenu() {
    ensureHost();
    list.replaceChildren(header());
    if (menu.note) {
      const note = document.createElement("div");
      note.className = "note";
      note.textContent = menu.note;
      list.append(note);
    }
    menu.accounts.forEach((account, i) => {
      const item = document.createElement("div");
      item.className = "item" + (i === menu.active ? " active" : "");
      const key = document.createElement("div");
      key.className = "key";
      key.textContent = account.generate ? "\u{1F510}" : account.passkey ? "\u{1F511}" : account.code ? "\u{1F4AC}" :
        account.totp ? "\u{23F1}" : (account.username || "?").trim().charAt(0).toUpperCase() || "?";
      if (account.passkey) key.classList.add("passkey");
      if (account.generate) key.classList.add("generate");
      if (account.code || account.totp) key.classList.add(account.code ? "texted" : "totp");
      const text = document.createElement("div");
      text.className = "text";
      const user = document.createElement("div");
      user.className = "user";
      user.textContent = account.username || "(no username)";
      const site = document.createElement("div");
      site.className = "site";
      site.textContent = account.passkey ? `Passkey · ${account.site}` : account.site;
      if (account.generate) site.classList.add("mono");
      text.append(user, site);
      item.append(key, text);
      list.append(item);
    });
    position();
    const active = list.querySelector(".item.active");
    if (active) {
      if (active.offsetTop < list.scrollTop) list.scrollTop = active.offsetTop;
      else if (active.offsetTop + active.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = active.offsetTop + active.offsetHeight - list.clientHeight;
      }
    }
  }

  function openMenu(m) {
    menu = { active: -1, accounts: [], note: null, ...m, shownAt: performance.now() };
    follow();
    renderMenu();
  }

  function tryOpenRemote(nonce) {
    const at = offsets.get(nonce);
    const data = pendingMenus.get(nonce);
    if (!at || !data) return;
    offsets.delete(nonce);
    pendingMenus.delete(nonce);
    openMenu({ nonce, frame: at.frame, rect: at.rect, accounts: data.accounts || [], note: data.note || null, local: false });
  }

  // Clicks on the menu never reach the page: many pop-up sign-ins close themselves on any press
  // outside them. This listens on the window, before the page's own handlers.
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "touchstart", "touchend", "click", "dblclick"]) {
    window.addEventListener(type, (e) => {
      if (!host || !e.composedPath().includes(host)) return;
      e.stopImmediatePropagation();
      // keep focus in the page's field (even in another frame) while the menu is clicked
      if (type === "mousedown") e.preventDefault();
      if (type !== "click" || !e.isTrusted || !menu) return;
      const item = shadow.elementFromPoint(e.clientX, e.clientY)?.closest(".item");
      const i = item ? [...list.querySelectorAll(".item")].indexOf(item) : -1;
      if (i >= 0) pick(menu.accounts[i]);
    }, true);
  }

  // Only a click on a menu the user could see counts: not one faded out by the page, or one that
  // popped up under the pointer in the middle of a click.
  function shownFairly(m) {
    if (performance.now() - (m.shownAt || 0) < 150) return false;
    for (let el = host; el; el = el.parentElement || el.getRootNode().host) {
      const s = getComputedStyle(el);
      if (parseFloat(s.opacity) < 0.5 || s.visibility === "hidden") return false;
    }
    return true;
  }

  // a click on an account in the menu
  async function pick(account) {
    const m = menu;
    if (!m || !shownFairly(m)) return;
    removeMenu();
    if (account.passkey) return useConditionalPasskey(account);
    if (account.generate && m.local) return fillGenerated(field);
    if ((account.code || account.totp) && m.local) return useCodeItem(field, account);
    if (m.local) return fillFromApp(field, account.id);
    // the field is in another frame: OpenBubbles sends the password straight to that frame
    const res = await send({ type: "remoteChoose", nonce: m.nonce, credentialId: account.id });
    if (!res.ok && res.error !== "denied") openMenu({ ...m, accounts: [], note: FILL_FAILED });
  }

  // ----- the focused field (any frame) -----

  function closeMenu() {
    showGen++;
    if (IS_TOP) removeMenu();
    else if (field) send({ type: "remoteHide", nonce: field.nonce });
    field = null;
  }

  // opens the menu for [field], or asks the top frame to
  function openForField(note = null) {
    const { nonce, accounts } = field;
    if (IS_TOP) return openMenu({ nonce, accounts, note, local: true });
    fieldsByNonce.set(nonce, field);
    if (fieldsByNonce.size > 30) fieldsByNonce.delete(fieldsByNonce.keys().next().value);
    follow();
    reportPosition();
    if (field) send({ type: "remoteMenu", nonce, accounts, note });
  }

  function setActive(active) {
    field.active = active;
    if (IS_TOP) {
      if (menu) {
        menu.active = active;
        renderMenu();
      }
    } else {
      send({ type: "remoteActive", nonce: field.nonce, active });
    }
  }

  // Apple-style strong password: three groups of six, e.g. "kibgo2-Zuwmyx-qopxu7" (71+ bits)
  function strongPassword() {
    const letters = "abcdefghijkmnopqrstuvwxyz";
    const random = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
    const chars = Array.from({ length: 18 }, () => letters[random(letters.length)]);
    const digit = random(18);
    let upper = random(18);
    while (upper === digit) upper = random(18);
    chars[digit] = String(random(10));
    chars[upper] = chars[upper].toUpperCase();
    return [chars.slice(0, 6), chars.slice(6, 12), chars.slice(12)].map((g) => g.join("")).join("-");
  }

  // [saved]: the site's saved logins, listed first (a strong password is then the last option)
  function offerStrongPassword(fields, anchor, saved = []) {
    const generated = strongPassword();
    const accounts = [...saved, { generate: true, id: "__generate__", username: "Use Strong Password", site: generated }];
    field = { ...fields, anchor, accounts, active: -1, nonce: crypto.randomUUID(), generated };
    openForField();
  }

  // fills the strong password into the new-password boxes (password and its confirmation)
  function fillGenerated(fields) {
    if (!fields || !fields.generated) return;
    closeMenu();
    suppress();
    const targets = passwordInputs(scopeOf(fields.password)).filter((p) =>
      p === fields.password || (usable(p) && !isCurrentPassword(p)));
    for (const p of targets) setValue(p, fields.generated);
    fields.password.focus();
  }

  // Offers codes for the focused code box, and keeps looking for a few minutes: the text usually
  // arrives after the box was focused.
  let codeWatch = 0;

  async function showCodes(fields) {
    const watch = ++codeWatch;
    const until = Date.now() + 4 * 60 * 1000;
    let shown = "";
    while (watch === codeWatch && Date.now() < until) {
      if (document.visibilityState !== "hidden") {
        const res = await send({ type: "codes" });
        const anchor = deepActive();
        const boxes = fields.boxes || [fields.code];
        if (watch !== codeWatch || !boxes.includes(anchor) || dismissed.has(fields.code) || !res.ok) return;
        if (boxes.some((b) => b.value)) return;
        const accounts = [
          ...(res.result?.texted || []).map((c) => ({ code: c.code, id: c.id, username: c.code, site: `From Messages, ${c.from}` })),
          ...(res.result?.authenticator || []).map((t) => ({ totp: true, id: `__totp__${t.id}`, username: "Authenticator code", site: t.username })),
        ];
        const key = JSON.stringify(accounts);
        if (key !== shown) {
          shown = key;
          if (accounts.length) {
            field = { ...fields, anchor, accounts, active: -1, nonce: crypto.randomUUID() };
            openForField();
          } else {
            closeMenu();
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }

  // fills a code into its box, or one digit per box for split code boxes
  function fillCode(fields, code) {
    if (!fields || !code) return;
    codeWatch++;
    closeMenu();
    suppress();
    if (fields.boxes && fields.boxes.length >= code.length) {
      [...code].forEach((digit, i) => setValue(fields.boxes[i], digit));
      fields.boxes[Math.min(code.length, fields.boxes.length) - 1].focus();
    } else if (fields.code && fields.code.isConnected) {
      setValue(fields.code, code);
    }
  }

  async function fillAuthenticator(fields, account) {
    if (!fields) return;
    closeMenu();
    const res = await send({ type: "fillCode", credentialId: account.id.replace(/^__totp__/, "") });
    if (res.ok) return fillCode(fields, res.result?.code);
    if (res.error !== "denied" && IS_TOP) {
      field = fields;
      openMenu({ nonce: fields.nonce, note: FILL_FAILED, local: true });
    }
  }

  // a code item (texted or authenticator) was chosen for the focused field
  function useCodeItem(fields, account) {
    if (account.totp) return fillAuthenticator(fields, account);
    fillCode(fields, account.code);
    // Delete After Use: the app moves the code's text to Recently Deleted (if that's turned on)
    send({ type: "codeUsed", id: account.id });
  }

  const NOTES = {
    not_running: "Open OpenBubbles on this PC to fill passwords.",
    not_ready: "Passwords aren't ready yet. Open Passwords in OpenBubbles.",
    extension: "Passwords was updated. Reload this page to use it here.",
    timeout: "OpenBubbles didn't answer. Try again in a moment.",
    not_installed: "Set up the extension in OpenBubbles > Settings > Passwords.",
  };

  const typedIn = new WeakSet(); // user name boxes the user typed in

  async function show(fields) {
    const gen = ++showGen;
    codeWatch++;
    if (fields.code) return showCodes(fields);
    if (fields.signup && fields.password && deepActive() === fields.password) {
      if (dismissed.has(fields.password) || fields.password.value) return;
      // Sites often mark sign-in boxes as new passwords too (WatchGuard's does), so whenever this site
      // has saved logins, offer them first and a strong password after them
      const saved = await getAccounts();
      if (gen !== showGen || deepActive() !== fields.password) return;
      let savedAccounts = saved.ok ? saved.result?.accounts || [] : [];
      const typed = fields.username && fields.username.value;
      const forTyped = typed ? savedAccounts.filter((a) => sameUser(a.username, typed)) : [];
      if (forTyped.length) savedAccounts = forTyped;
      return offerStrongPassword(fields, fields.password, savedAccounts);
    }
    const res = await getAccounts();
    // the user may have typed, or moved on, while we waited
    if (gen !== showGen) return;
    const anchor = deepActive();
    if (anchor !== fields.username && anchor !== fields.password) return;
    if (dismissed.has(anchor)) return;
    let accounts = [];
    let note = null;
    if (!res.ok) {
      note = NOTES[res.error] || `Couldn't get your passwords (${res.error}).`;
    } else {
      accounts = res.result?.accounts || [];
      if (fields.username && fields.username.value && anchor === fields.password) {
        // the user name is already typed: offer just that login
        const only = accounts.filter((a) => sameUser(a.username, fields.username.value));
        if (only.length) accounts = only;
      } else if (!fields.username) {
        // password step after the account was chosen on an earlier step: offer just that login
        const only = await chosenAccounts(fields, accounts);
        if (gen !== showGen || deepActive() !== anchor) return;
        if (only.length) accounts = only;
      }
      if (anchor === fields.username && typedIn.has(anchor) && anchor.value.trim()) {
        // narrow the list to what's being typed; names that start with it come first
        const typed = anchor.value.trim().toLowerCase();
        const at = (a) => (a.username || "").toLowerCase().indexOf(typed);
        accounts = accounts.filter((a) => at(a) >= 0).sort((a, b) => (at(a) > 0) - (at(b) > 0));
      } else if (IS_TOP && conditional && conditional.passkeys.length && fields.username && anchor === fields.username) {
        accounts = [...conditional.passkeys, ...accounts];
      }
      if (!accounts.length) return closeMenu();
    }
    field = { ...fields, anchor, accounts, active: -1, nonce: crypto.randomUUID() };
    openForField(note);
  }

  // ---------- filling ----------

  function setValue(input, value) {
    input.focus();
    if (input.readOnly) return; // see settle()
    typedIn.delete(input); // the next click lists every account again
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    // some sites only notice key presses (and keep their button off until then)
    const key = (type) => input.dispatchEvent(new KeyboardEvent(type, { bubbles: true, composed: true, key: "Unidentified" }));
    key("keydown");
    setter.call(input, value);
    input.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertReplacementText", data: value }));
    key("keyup");
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // filling focuses the boxes; don't let that open the menu again
  function suppress(only = null) {
    suppressUntil = Date.now() + 1500;
    suppressOnly = only;
  }

  function applyFill(fields, result, credentialId) {
    const { username, password } = result || {};
    // on a user-name-only step the password box that comes next should still offer its login
    suppress(fields.password ? null : fields.username);
    const scope = fields.password && scopeOf(fields.password);
    if (fields.username && fields.username.isConnected && username) setValue(fields.username, username);
    if (fields.password && fields.password.isConnected && password) setValue(fields.password, password);
    settle(fields, username, password, scope);
    if (!fields.password && username && credentialId) expectPassword(credentialId, username, fields.username);
  }

  // Some sites clear the boxes or swap them for new ones just after they change. Look again a few
  // times and fill what's empty, until the user does something.
  let fillRun = 0;

  function settle(fields, username, password, scope) {
    const run = ++fillRun;
    for (const delay of [120, 400, 900, 1600]) {
      setTimeout(() => {
        if (run !== fillRun) return;
        let { username: user, password: pass } = fields;
        if (pass && !pass.isConnected) {
          // fill the box that's there now, if there's exactly one empty one
          const root = scope && scope.isConnected ? scope : document;
          const empty = passwordInputs(root).filter((p) => usable(p) && !isNewPassword(p) && !p.value);
          if (empty.length !== 1) return;
          pass = empty[0];
          user = usernameFor(pass);
        }
        const redoUser = user && user.isConnected && username && !user.value && usable(user);
        const redoPass = pass && password && !pass.value && usable(pass);
        if (!redoUser && !redoPass) return;
        suppress(fields.password ? null : fields.username);
        if (redoUser) setValue(user, username);
        if (redoPass || (pass && password && !pass.value)) setValue(pass, password);
      }, delay);
    }
  }

  // ----- the password step of a two-step sign-in -----
  //
  // The user picked an account for a page that only asked for the user name. When the password box
  // shows up within two minutes, in this page or the next one of the same site, fill that same
  // account's password, once. OpenBubbles still checks that it was saved for the site.

  let nextStep = null; // { credentialId, username, box, until }
  let steppingIn = false;

  function expectPassword(credentialId, username, box) {
    awaitNextStep({ credentialId, username, box });
    send({ type: "chosen", credentialId, username });
  }

  function dropNextStep() {
    nextStep = null;
    send({ type: "chosenDone" });
  }

  async function fillNextStep() {
    const step = nextStep;
    if (!step || steppingIn || document.visibilityState === "hidden") return;
    if (Date.now() > step.until) return void (nextStep = null);
    if (step.box && step.box.isConnected && !sameUser(step.box.value, step.username)) {
      // changed to another account (an emptied box is the page moving on)
      if (step.box.value) dropNextStep();
      return;
    }
    const shown = passwordInputs(document).filter(usable);
    if (shown.length !== 1 || shown[0].value) return;
    const password = shown[0];
    if (isSignup(password) === true) return;
    const user = usernameFor(password);
    const named = (user && user.value) || hiddenUsername({ password });
    if (named && named.includes("@") && step.username.includes("@") && !sameUser(named, step.username)) return dropNextStep();
    dropNextStep();
    steppingIn = true;
    const res = await send({ type: "fill", credentialId: step.credentialId });
    steppingIn = false;
    if (!password.isConnected || password.value || !usable(password)) return;
    if (res.ok) {
      closeMenu();
      applyFill({ username: user && !user.value ? user : null, password }, res.result);
    } else if (deepActive() === password) {
      show(loginFieldsFor(password));
    }
  }

  let stepTimer = 0;

  function awaitNextStep(step) {
    nextStep = { ...step, until: Date.now() + NEXT_STEP_MS };
    clearInterval(stepTimer);
    stepTimer = setInterval(() => {
      if (nextStep) fillNextStep();
      else clearInterval(stepTimer);
    }, 150);
    fillNextStep();
  }

  async function fillFromApp(fields, credentialId) {
    if (!fields) return;
    closeMenu();
    const res = await send({ type: "fill", credentialId });
    if (res.ok) return applyFill(fields, res.result, credentialId);
    if (res.error === "denied") return;
    forgetAccounts(); // it may have been changed or deleted since
    if (IS_TOP && fields.anchor) {
      field = fields;
      openMenu({ nonce: fields.nonce, note: res.error === "not_found" ? FILL_FAILED : NOTES[res.error] || FILL_FAILED, local: true });
    }
  }

  // The boxes to fill when an account is chosen in the toolbar popup: the focused one's, else the
  // page's sign-in form
  function bestFields() {
    const focused = deepActive();
    const fields = focused && loginFieldsFor(focused);
    if (fields && !fields.code) return fields;
    const boxes = inputsIn(document).filter(usable);
    const password = boxes.find((p) => isPassword(p) && isSignup(p) !== true);
    if (password) return loginFieldsFor(password);
    const user = boxes.find((e) => isTextLike(e) && looksLikeUsername(e));
    return user ? { username: user, password: null } : null;
  }

  // ---------- messages ----------

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === "popupFill" && typeof msg.credentialId === "string") {
      const fields = bestFields();
      if (!fields) return; // another frame may have them
      sendResponse({ ok: true });
      fillFromApp({ ...fields, anchor: fields.password || fields.username, nonce: crypto.randomUUID() }, msg.credentialId);
      return;
    }
    if (msg.type === "doFill") {
      const fields = fieldsByNonce.get(msg.nonce);
      if (fields && msg.generate) fillGenerated(fields);
      else if (fields && msg.codeId) {
        const item = (fields.accounts || []).find((a) => a.id === msg.codeId);
        if (item) fillCode(fields, item.code);
      } else if (fields && typeof msg.code === "string") fillCode(fields, msg.code);
      else if (fields) applyFill(fields, msg, msg.credentialId);
      return;
    }
    if (msg.type === "openMenu") {
      // the extension's keyboard shortcut: offer logins (or codes) for the focused box, even where
      // the menu didn't open by itself
      const el = deepActive();
      if (!document.hasFocus() || !(el instanceof HTMLInputElement) || !usable(el)) return;
      dismissed.delete(el);
      suppressUntil = 0;
      let fields = loginFieldsFor(el);
      if (!fields && isTextLike(el)) {
        const next = passwordInputs(scopeOf(el)).find((p) => usable(p) && follows(el, p));
        fields = { username: el, password: next || null };
      }
      if (fields) show(fields);
      return;
    }
    if (!IS_TOP) return;
    if (msg.type === "menu" && typeof msg.nonce === "string") {
      pendingMenus.set(msg.nonce, msg);
      tryOpenRemote(msg.nonce);
    } else if (msg.type === "menuHide") {
      if (menu && menu.nonce === msg.nonce) removeMenu();
      pendingMenus.delete(msg.nonce);
      offsets.delete(msg.nonce);
    } else if (msg.type === "menuActive") {
      if (menu && menu.nonce === msg.nonce) {
        menu.active = msg.active;
        renderMenu();
      }
    }
  });

  // positions of fields in frames, passed up one frame at a time
  window.addEventListener("message", (e) => {
    const d = e.data;
    if (!d || d.__openbubbles !== "offset" || typeof d.nonce !== "string" || !d.rect) return;
    const frame = [...document.querySelectorAll("iframe, frame")].find((f) => f.contentWindow === e.source);
    if (!frame) return;
    if (!IS_TOP) {
      window.parent.postMessage({ __openbubbles: "offset", nonce: d.nonce, rect: rectInFrame(frame, d.rect) }, "*");
    } else if (menu && menu.nonce === d.nonce) {
      menu.frame = frame;
      menu.rect = d.rect;
      position();
    } else {
      offsets.set(d.nonce, { frame, rect: d.rect });
      if (offsets.size > 30) offsets.delete(offsets.keys().next().value);
      tryOpenRemote(d.nonce);
    }
  });

  // ---------- events ----------

  // diagnostics for the popup: which frames this runs in, and what the last clicked box looked like
  try {
    chrome.runtime.sendMessage({ type: "frameHello" }, () => void chrome.runtime.lastError);
  } catch (_) {}

  function noteField(el, fields) {
    if (!(el instanceof HTMLInputElement)) return;
    const kind = !fields ? "not a login box" : fields.code ? "code box" : fields.password && deepActive() === fields.password ? "password box" : "user name box";
    try {
      chrome.runtime.sendMessage({ type: "fieldSeen", kind, field: `${el.type}#${el.id || el.name || "?"}` }, () => void chrome.runtime.lastError);
    } catch (_) {}
  }

  // The login box that got focus during the current mouse press. Pressing a label drawn over a box
  // focuses the box, but the click then lands on the label: that isn't a click elsewhere.
  let pressing = false;
  let pressFocused = null;

  const seenFocus = new WeakSet(); // the same event can arrive from the document and a component

  function onFocus(e) {
    if (orphaned() || seenFocus.has(e)) return;
    if (e.type === "focusin") seenFocus.add(e);
    notePasswords();
    const el = targetOf(e);
    if (el instanceof Element && isOurs(el)) return;
    const clicked = e.type === "click" && e.isTrusted;
    if (clicked) {
      // the user is asking for it, even right after a fill
      suppressUntil = 0;
      // clicking again in a box that already had focus also brings the menu back after Escape
      if (pressFocused !== el) dismissed.delete(el);
    }
    const suppressed = Date.now() < suppressUntil && (!suppressOnly || suppressOnly === el);
    if (suppressed) return;
    const fields = loginFieldsFor(el);
    noteField(el, fields);
    if (!fields) return closeMenu();
    if (pressing) pressFocused = el;
    if (steppingIn && el === fields.password) return; // its password is on the way
    show(fields);
  }

  // The menu can go away without the field knowing: the page's framework removes nodes it didn't
  // make, or (for a field in a frame) the top page scrolled. A frame can't tell, so it says no.
  function menuShowing() {
    return IS_TOP && !!menu && !!host && host.isConnected;
  }

  document.addEventListener("focusin", onFocus, true);
  document.addEventListener("pointerdown", (e) => {
    if (e.isTrusted) fillRun++; // the user took over
    pressing = true;
    pressFocused = null;
    notePasswords();
  }, true);
  document.addEventListener("click", (e) => {
    const el = targetOf(e);
    pressing = false;
    if (field && el === field.anchor && (menuShowing() || pressFocused === el)) return;
    if (el instanceof HTMLInputElement && el === deepActive()) return onFocus(e);
    if (pressFocused && pressFocused === deepActive()) return;
    closeMenu();
  }, true);
  function onBlur() {
    setTimeout(() => {
      if (field && deepActive() !== field.anchor) closeMenu();
    }, 150);
  }

  document.addEventListener("focusout", onBlur, true);
  // typing in the user name box narrows the menu
  document.addEventListener("input", (e) => {
    const el = targetOf(e);
    if (!e.isTrusted || !lookup || !isTextLike(el) || el !== deepActive()) return;
    typedIn.add(el);
    const fields = loginFieldsFor(el);
    if (fields && fields.username === el) show(fields);
  }, true);
  document.addEventListener("pointerover", (e) => {
    if (warmed || lookup) return;
    const el = e.composedPath()[0];
    if (el instanceof HTMLInputElement && loginFieldsFor(el)) warm();
  }, { capture: true, passive: true });
  document.addEventListener("keydown", (e) => {
    if (!e.isTrusted) return; // a page can't work the menu's keys
    fillRun++;
    if (!field || targetOf(e) !== field.anchor) {
      if ((e.key || "").length === 1) showGen++; // typing elsewhere: don't pop a menu up late
      return;
    }
    const n = field.accounts.length;
    if (e.key === "Escape") {
      dismissed.add(field.anchor);
      closeMenu();
      // only the menu: not also the pop-up window the box is in
      e.preventDefault();
      e.stopPropagation();
    } else if (n && e.key === "ArrowDown") {
      setActive((field.active + 1) % n);
      e.preventDefault();
    } else if (n && e.key === "ArrowUp") {
      setActive((field.active - 1 + n) % n);
      e.preventDefault();
    } else if (n && e.key === "Enter" && field.active >= 0) {
      e.preventDefault();
      e.stopPropagation();
      const account = field.accounts[field.active];
      if (account.generate) {
        fillGenerated(field);
      } else if (account.code || account.totp) {
        useCodeItem(field, account);
      } else if (account.passkey) {
        closeMenu();
        useConditionalPasskey(account);
      } else {
        fillFromApp(field, account.id);
      }
    } else if ((e.key || "").length === 1) {
      // the user is typing their own value (a user name narrows the list instead, see above)
      if (field.anchor !== field.username || !field.accounts.length) closeMenu();
    }
  }, true);
  const onMove = () => (IS_TOP ? position() : field && reportPosition());
  window.addEventListener("scroll", onMove, { capture: true, passive: true });
  window.addEventListener("resize", onMove);

  function onReady() {
    warmIfSignIn();
    // sign-in forms that scripts add later
    let queued = false;
    const observer = new MutationObserver(() => {
      if (warmed) return observer.disconnect();
      if (queued) return;
      queued = true;
      setTimeout(() => {
        queued = false;
        warmIfSignIn();
      }, 400);
    });
    if (!warmed) observer.observe(document.documentElement, { childList: true, subtree: true });
    // an account picked on the previous page of a two-step sign-in
    send({ type: "chosenBefore" }).then((res) => {
      if (res.ok && res.result && !nextStep) awaitNextStep({ ...res.result, box: null });
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", onReady, { once: true });
  else onReady();
  document.addEventListener("visibilitychange", warmIfSignIn);

  // ---------- offering to save ----------
  //
  // When a form with a password is submitted, the typed values go to the extension's background
  // worker, which asks OpenBubbles whether they're new or changed. The "Save password?" banner then
  // shows in the top frame (after the page navigates, if it does). Nothing is saved unless the user
  // clicks Save.

  let lastCapture = { key: "", at: 0 };

  function filledPasswords(root) {
    return passwordInputs(root).filter((p) => p.value && p.isConnected);
  }

  // the password being set: the new one on sign-up / change-password forms, else the only one
  function chosenPassword(passwords) {
    const fresh = passwords.filter(isNewPassword);
    if (fresh.length) return fresh[0];
    if (passwords.length >= 2) {
      const [a, b] = passwords.slice(-2);
      return a.value === b.value ? a : passwords[passwords.length - 1];
    }
    return passwords[0];
  }

  function capture(root) {
    const passwords = filledPasswords(root);
    if (!passwords.length) {
      // first step of a two-step sign-in: remember the user name for the password step
      const user = inputsIn(root).find((e) => isTextLike(e) && e.value && looksLikeUsername(e));
      if (user) send({ type: "rememberUsername", username: user.value.trim() });
      return;
    }
    const password = chosenPassword(passwords);
    const user = usernameFor(password);
    const username = user && user.value ? user.value.trim() : "";
    // change-password forms: the current password tells OpenBubbles which saved login this is
    const others = passwords.filter((p) => p !== password && p.value !== password.value);
    const old = others.find((p) => /current-password/i.test(p.autocomplete || "")) || others[0];
    // no user name box (signed in already): pass along user names shown on the page
    const hints = [];
    if (!username) {
      const hidden = hiddenUsername({ password, username: null });
      if (hidden) hints.push(hidden);
      hints.push(...(nearbyText(password).match(/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi) || []).slice(0, 5));
    }
    const key = `${username}\n${password.value}`;
    if (key === lastCapture.key && Date.now() - lastCapture.at < 3000) return;
    lastCapture = { key, at: Date.now() };
    send({ type: "capture", username, password: password.value, oldPassword: old ? old.value : "", hints });
  }

  function onSubmit(e) {
    if (e.target instanceof HTMLFormElement) capture(e.target);
  }

  document.addEventListener("submit", onSubmit, true);

  // sites that sign in with script instead of submitting a form
  document.addEventListener("click", (e) => {
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    const button = el instanceof Element ? el.closest('button, input[type="submit"], [role="button"]') : null;
    if (!button) return;
    const root = closestAcross(button, "form") || (filledPasswords(document).length ? document : null);
    if (root) capture(root);
  }, true);

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || (field && field.active >= 0)) return;
    const el = targetOf(e);
    if (el instanceof HTMLInputElement && (isPassword(el) || isTextLike(el))) capture(scopeOf(el));
  }, true);

  let banner = null;

  const BANNER_STYLE = `
    ${HOST_STYLE}
    .card {
      position: fixed; top: 16px; right: 16px; z-index: 2147483647; width: 340px; box-sizing: border-box;
      background: #fff; color: #1d1d1f; border: 1px solid rgba(0,0,0,.12); border-radius: 14px;
      box-shadow: 0 12px 36px rgba(0,0,0,.22); padding: 14px 16px 12px;
      font: 13px/1.35 -apple-system, "Segoe UI", system-ui, sans-serif;
      animation: in .18s ease-out;
    }
    @keyframes in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
    .top { display: flex; gap: 12px; align-items: center; }
    .top img { width: 36px; height: 36px; border-radius: 8px; flex: none; }
    .title { font-weight: 600; font-size: 14px; }
    .sub { color: #6e6e73; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .text { min-width: 0; }
    .buttons { display: flex; align-items: center; gap: 8px; margin-top: 12px; }
    .user-row { display: flex; align-items: center; gap: 8px; margin-top: 12px; }
    .user-row span { color: #6e6e73; flex: none; }
    .user-input { flex: 1; min-width: 0; font: inherit; color: inherit; background: rgba(0,0,0,.05);
      border: 1px solid rgba(0,0,0,.1); border-radius: 7px; padding: 5px 8px; outline: none; }
    .user-input:focus { border-color: #0a84ff; box-shadow: 0 0 0 3px rgba(10,132,255,.2); }
    .never { margin-right: auto; background: none; border: 0; padding: 4px 0; color: #6e6e73; cursor: pointer; font: inherit; }
    .never:hover { text-decoration: underline; }
    .as-new { display: block; margin: 8px 0 0; background: none; border: 0; padding: 0; color: #0a84ff;
      cursor: pointer; font: inherit; }
    .as-new:hover { text-decoration: underline; }
    .as-new[hidden] { display: none; }
    button.b:disabled { opacity: .45; cursor: default; }
    button.b { border: 0; border-radius: 8px; padding: 6px 14px; font: inherit; font-weight: 600; cursor: pointer; }
    .later { background: rgba(0,0,0,.06); color: inherit; }
    .save { background: #0a84ff; color: #fff; }
    @media (prefers-color-scheme: dark) {
      .card { background: #2c2c2e; color: #f5f5f7; border-color: rgba(255,255,255,.12); }
      .sub, .never { color: #a1a1a6; }
      .later { background: rgba(255,255,255,.1); }
      .user-row span { color: #a1a1a6; }
      .user-input { background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.14); }
    }
  `;

  function closeBanner() {
    if (banner) banner.remove();
    banner = null;
  }

  function showBanner(pending) {
    if (window.top !== window) return;
    closeBanner();
    banner = document.createElement("openbubbles-save");
    const root = banner.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = BANNER_STYLE;
    const card = document.createElement("div");
    card.className = "card";

    const top = document.createElement("div");
    top.className = "top";
    const img = document.createElement("img");
    img.src = ICON;
    const text = document.createElement("div");
    text.className = "text";
    const title = document.createElement("div");
    title.className = "title";
    // "update" changes the saved login for this user name; "new" saves another login for the site
    let state = pending.state;
    let asNew = !!pending.asNew;
    const titleFor = () => pending.failed
      ? "Couldn't save. Is OpenBubbles open?"
      : state === "update" ? "Update saved password?" : asNew ? "Save as new login?" : "Save password?";
    title.textContent = titleFor();
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = pending.site;
    text.append(title, sub);
    top.append(img, text);
    // the user name to save it under, editable (e.g. the account name instead of the email)
    const userRow = document.createElement("label");
    userRow.className = "user-row";
    const userLabel = document.createElement("span");
    userLabel.textContent = "User name";
    const userInput = document.createElement("input");
    userInput.className = "user-input";
    userInput.value = pending.username || "";
    userInput.placeholder = "No user name";
    userInput.spellcheck = false;
    userRow.append(userLabel, userInput);
    // keep typing here away from the page's own keyboard handlers
    for (const type of ["keydown", "keyup", "keypress", "input"]) {
      userRow.addEventListener(type, (e) => e.stopPropagation());
    }

    const buttons = document.createElement("div");
    buttons.className = "buttons";
    const never = document.createElement("button");
    never.className = "never";
    never.textContent = "Never for this site";
    const later = document.createElement("button");
    later.className = "b later";
    later.textContent = "Not now";
    const save = document.createElement("button");
    save.className = "b save";
    const refresh = () => {
      title.textContent = titleFor();
      save.textContent = pending.failed ? "Try again" : state === "update" ? "Update" : "Save";
      // a new login needs its own user name
      save.disabled = asNew && !userInput.value.trim();
      asNewLink.hidden = asNew || state !== "update";
    };
    buttons.append(never, later, save);

    // the password was for an account that isn't saved yet (a password reset, say): save it as a
    // new login under the user name typed here instead of changing the one OpenBubbles picked
    const asNewLink = document.createElement("button");
    asNewLink.className = "as-new";
    asNewLink.textContent = "Save as a new login instead";
    asNewLink.addEventListener("click", (e) => {
      if (!e.isTrusted) return;
      asNew = true;
      state = "new";
      userInput.value = "";
      userInput.placeholder = "User name for the new login";
      refresh();
      userInput.focus();
    });

    // editing the user name can turn an update into a new login (or the other way): ask again
    let recheckTimer = 0;
    userInput.addEventListener("input", () => {
      refresh();
      clearTimeout(recheckTimer);
      recheckTimer = setTimeout(async () => {
        const username = userInput.value.trim();
        if (asNew && !username) return;
        const res = await send({ type: "saveRecheck", id: pending.id, username });
        if (!res.ok || !res.result || userInput.value.trim() !== username) return;
        if (res.result.state === "update" || res.result.state === "new") state = res.result.state;
        else if (res.result.state === "same") state = "update";
        refresh();
      }, 350);
    });

    const decide = async (decision) => {
      const username = userInput.value.trim();
      closeBanner();
      const res = await send({ type: "saveDecision", id: pending.id, decision, username });
      if (decision === "save") forgetAccounts();
      if (decision === "save" && !res.ok) {
        showBanner({ ...pending, username, state, asNew, failed: true });
      }
    };
    // only real clicks count; scripts on the page can't reach into the closed shadow root
    never.addEventListener("click", (e) => e.isTrusted && decide("never"));
    later.addEventListener("click", (e) => e.isTrusted && decide("dismiss"));
    save.addEventListener("click", (e) => e.isTrusted && decide("save"));

    refresh();
    card.append(top, userRow, asNewLink, buttons);
    root.append(style, card);
    mount(banner, topModal());
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "showSave" && msg.pending) showBanner(msg.pending);
  });

  // a save offered just before this page loaded (the sign-in form navigated here)
  if (window.top === window) {
    send({ type: "pendingSave" }).then((res) => {
      if (res.ok && res.result) showBanner(res.result);
    });
  }

  // ---------- passkeys ----------
  //
  // passkeys_page.js (in the page's own world) hands navigator.credentials requests over with
  // window.postMessage. The user chooses in the extension's own cards (closed shadow root, real
  // clicks only); the background worker builds the client data from the address the browser
  // reports, and OpenBubbles signs.

  const PASSKEY_CHANNEL = "__openbubbles_passkeys";
  let conditional = null; // { id, payload, passkeys } waiting in the username box's menu
  let passkeyCard = null; // { id, el }

  function answer(id, message) {
    window.postMessage({ [PASSKEY_CHANNEL]: "response", id, ...message }, location.origin);
  }

  const PASSKEY_ERRORS = {
    exists: { name: "InvalidStateError", message: "A passkey for this account is already saved." },
    denied: { name: "NotAllowedError", message: "The operation either timed out or was not allowed." },
    no_windows_hello: { name: "NotAllowedError", message: "This site requires Windows Hello, which isn't set up." },
  };

  async function passkeysFor(payload) {
    if (!IS_TOP) return null;
    // Apple's own sign-in needs extra Apple data that only Apple devices provide
    if (payload.extensions && payload.extensions.includes("largeBlob")) {
      send({ type: "passkeySkipped", rpId: payload.rpId, reason: "Apple sign-in, which needs an Apple device" });
      return null;
    }
    const res = await send({ type: "passkeyList", rpId: payload.rpId, allow: payload.allow || [] });
    if (!res.ok) return null;
    return (res.result?.passkeys || []).map((p) => ({ ...p, passkey: true }));
  }

  async function sign(payload, passkey) {
    return send({
      type: "passkeyGet",
      rpId: payload.rpId,
      id: passkey.id,
      challenge: payload.challenge,
      userVerification: payload.userVerification,
    });
  }

  async function useConditionalPasskey(account) {
    const c = conditional;
    if (!c) return;
    const res = await sign(c.payload, account);
    if (res.ok) {
      conditional = null;
      answer(c.id, { result: res.result });
    }
  }

  function closePasskeyCard() {
    if (passkeyCard) passkeyCard.el.remove();
    passkeyCard = null;
  }

  // a card like the save banner, with a list of passkeys and buttons
  function showPasskeyCard(id, { title, subtitle, items, buttons }) {
    closePasskeyCard();
    const el = document.createElement("openbubbles-passkey");
    const root = el.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = BANNER_STYLE + PASSKEY_CARD_STYLE;
    const card = document.createElement("div");
    card.className = "card";
    const top = document.createElement("div");
    top.className = "top";
    const img = document.createElement("img");
    img.src = ICON;
    const text = document.createElement("div");
    text.className = "text";
    const t = document.createElement("div");
    t.className = "title";
    t.textContent = title;
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = subtitle;
    text.append(t, sub);
    top.append(img, text);
    card.append(top);
    if (items && items.length) {
      const list = document.createElement("div");
      list.className = "list";
      for (const item of items) {
        const row = document.createElement("div");
        row.className = "row";
        const key = document.createElement("div");
        key.className = "pk";
        key.textContent = "\u{1F511}";
        const name = document.createElement("div");
        name.className = "name";
        name.textContent = item.label;
        row.append(key, name);
        row.addEventListener("click", (e) => e.isTrusted && item.onClick());
        list.append(row);
      }
      card.append(list);
    }
    const row = document.createElement("div");
    row.className = "buttons";
    for (const b of buttons) {
      const button = document.createElement("button");
      button.className = b.kind === "link" ? "never" : `b ${b.kind === "primary" ? "save" : "later"}`;
      button.textContent = b.label;
      button.addEventListener("click", (e) => e.isTrusted && b.onClick());
      row.append(button);
    }
    card.append(row);
    root.append(style, card);
    mount(el, topModal());
    passkeyCard = { id, el };
  }

  const PASSKEY_CARD_STYLE = `
    .list { margin-top: 10px; display: flex; flex-direction: column; gap: 2px; max-height: 220px; overflow-y: auto; }
    .row { display: flex; align-items: center; gap: 10px; padding: 8px; border-radius: 8px; cursor: pointer; }
    .row:hover { background: #0a84ff; color: #fff; }
    .pk { width: 28px; height: 28px; border-radius: 50%; background: #5e5ce6; display: flex; align-items: center; justify-content: center; flex: none; }
    .name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  `;

  async function handleGet(id, payload) {
    const passkeys = await passkeysFor(payload);
    if (!passkeys || !passkeys.length) return answer(id, { fallback: true });
    const done = (message) => {
      closePasskeyCard();
      answer(id, message);
    };
    showPasskeyCard(id, {
      title: "Sign in with a passkey",
      subtitle: payload.rpId,
      items: passkeys.map((p) => ({
        label: p.username || "(no user name)",
        onClick: async () => {
          closePasskeyCard();
          const res = await sign(payload, p);
          answer(id, res.ok ? { result: res.result } : { error: PASSKEY_ERRORS[res.error] || PASSKEY_ERRORS.denied });
        },
      })),
      buttons: [
        { label: "Use another device", kind: "link", onClick: () => done({ fallback: true }) },
        { label: "Cancel", kind: "secondary", onClick: () => done({ error: PASSKEY_ERRORS.denied }) },
      ],
    });
  }

  async function handleCreate(id, payload) {
    if (!IS_TOP) return answer(id, { fallback: true });
    const status = await send({ type: "passkeyList", rpId: payload.rpId, allow: [] });
    if (!status.ok) return answer(id, { fallback: true }); // OpenBubbles isn't available
    const done = (message) => {
      closePasskeyCard();
      answer(id, message);
    };
    showPasskeyCard(id, {
      title: "Save a passkey?",
      subtitle: `${payload.user.name || payload.user.displayName || "Your account"} · ${payload.rpId}`,
      buttons: [
        { label: "Use another device", kind: "link", onClick: () => done({ fallback: true }) },
        { label: "Cancel", kind: "secondary", onClick: () => done({ error: PASSKEY_ERRORS.denied }) },
        {
          label: "Save",
          kind: "primary",
          onClick: async () => {
            closePasskeyCard();
            const res = await send({
              type: "passkeyCreate",
              rpId: payload.rpId,
              user: payload.user,
              challenge: payload.challenge,
              exclude: payload.exclude,
              userVerification: payload.userVerification,
            });
            answer(id, res.ok ? { result: res.result } : { error: PASSKEY_ERRORS[res.error] || PASSKEY_ERRORS.denied });
          },
        },
      ],
    });
  }

  window.addEventListener("message", async (e) => {
    const d = e.data;
    if (e.source !== window || !d || d[PASSKEY_CHANNEL] !== "request" || typeof d.id !== "string") return;
    const payload = d.payload || {};
    if (d.kind === "cancel") {
      if (passkeyCard && passkeyCard.id === d.id) closePasskeyCard();
      if (conditional && conditional.id === d.id) conditional = null;
    } else if (d.kind === "get") {
      handleGet(d.id, payload);
    } else if (d.kind === "create") {
      handleCreate(d.id, payload);
    } else if (d.kind === "conditional") {
      const passkeys = await passkeysFor(payload);
      if (passkeys && passkeys.length) conditional = { id: d.id, payload, passkeys };
    }
  });
})();
