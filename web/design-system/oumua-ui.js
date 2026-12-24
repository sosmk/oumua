// OUMUA UI helpers shared by every web product: API client, toasts, dialogs, syntax highlighting, escaping.
// Plain ES module, no framework.

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** JSON API client. Session cookies are HttpOnly; state-changing requests carry the CSRF header. */
export async function api(path, { method = "GET", body, signal } = {}) {
  const headers = { accept: "application/json" };
  if (body !== undefined) headers["content-type"] = "application/json";
  if (method !== "GET") headers["x-oumua-csrf"] = "1";
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "same-origin", signal });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (!res.ok) {
    const err = new Error(data?.error ?? `Request failed (${res.status})`);
    err.status = res.status; err.data = data;
    throw err;
  }
  return data;
}

export function toast(message, kind = "info", ms = 4200) {
  let host = document.querySelector(".o-toasts");
  if (!host) { host = document.createElement("div"); host.className = "o-toasts"; host.setAttribute("role", "status"); host.setAttribute("aria-live", "polite"); document.body.append(host); }
  const t = document.createElement("div");
  t.className = `o-toast o-toast--${kind}`;
  t.textContent = message;
  host.append(t);
  setTimeout(() => t.remove(), ms);
}

/** Modal dialog. `content` is an element; resolves with the value passed to close(). Esc and backdrop click cancel. */
export function dialog(title, content, { actions = [] } = {}) {
  return new Promise((resolve) => {
    const back = document.createElement("div");
    back.className = "o-backdrop";
    const box = document.createElement("div");
    box.className = "o-dialog";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", title);
    const h = document.createElement("h2"); h.textContent = title;
    const foot = document.createElement("div"); foot.className = "o-row"; foot.style.justifyContent = "flex-end"; foot.style.marginTop = "20px";
    const close = (v) => { back.remove(); document.removeEventListener("keydown", onKey); resolve(v); };
    for (const a of actions) {
      const b = document.createElement("button");
      b.className = `o-btn ${a.primary ? "o-btn--primary" : a.danger ? "o-btn--danger" : ""}`;
      b.textContent = a.label;
      b.onclick = () => close(a.value ?? a.label);
      foot.append(b);
    }
    const onKey = (e) => { if (e.key === "Escape") close(null); };
    document.addEventListener("keydown", onKey);
    back.onclick = (e) => { if (e.target === back) close(null); };
    box.append(h, content, foot);
    back.append(box);
    document.body.append(back);
    (box.querySelector("input, textarea, select, button") ?? box).focus();
    box.close = close;
  });
}

const KW = new Set("let var function return if else while for in break continue true false class interface implements init self import export as match async await fn extend namespace native".split(" "));
const CTX = new Set(["ai", "task", "agent", "tool", "test", "from"]);
const TYPES = new Set("Integer Float String Boolean Void Never List Map Set Optional Result Task".split(" "));

/** Token-level OUMUA highlighter for static code blocks (the editor uses the language service). */
export function highlight(src) {
  const re = /(--\[[\s\S]*?\]--|--[^\n]*)|("(?:[^"\\\n]|\\.)*"?)|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?\b|\b0x[\da-fA-F_]+\b)|([A-Za-z_]\w*)|(->|=>|==|!=|<=|>=|&&|\|\||\?\?|[-+*/%=<>!?.:,;(){}\[\]])/g;
  let out = "", last = 0, m;
  while ((m = re.exec(src))) {
    out += esc(src.slice(last, m.index));
    const [t, com, str, num, id, op] = m;
    if (com) out += `<span class="tk-com">${esc(t)}</span>`;
    else if (str) out += `<span class="tk-str">${esc(t)}</span>`;
    else if (num) out += `<span class="tk-num">${esc(t)}</span>`;
    else if (id) out += KW.has(id) || CTX.has(id) ? `<span class="tk-kw">${id}</span>` : TYPES.has(id) || /^[A-Z]/.test(id) ? `<span class="tk-ty">${id}</span>` : id;
    else if (op) out += `<span class="tk-op">${esc(t)}</span>`;
    last = re.lastIndex;
  }
  return out + esc(src.slice(last));
}

const MAC = /Mac/.test(navigator.platform ?? "");
/** Shortcut text for this computer: "Ctrl+Shift+P" becomes "⇧⌘P" on a Mac. Ctrl+` and Ctrl+Space really are Ctrl there. */
export function keyLabel(s) {
  return MAC ? s.replace(/Ctrl\+Shift\+/g, "⇧⌘").replace(/Ctrl\+(?!`|Space)/g, "⌘").replace(/Shift\+Alt\+/g, "⇧⌥").replace(/Shift\+/g, "⇧") : s;
}
