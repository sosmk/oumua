// Sign-in, registration, password reset, email verification, invitations and unsubscribe pages.
import { api, esc, toast } from "/ds/oumua-ui.js";
import { mountShell } from "/ds/shell.js";

const main = document.getElementById("main");
const q = new URLSearchParams(location.search);
const safeNext = () => { const n = q.get("next") ?? "/studio/"; return n.startsWith("/") && !n.startsWith("//") ? n : "/studio/"; };
const card = (title, inner) => `<div class="o-card" style="padding:28px"><h1 style="font-size:24px;margin:0 0 16px">${title}</h1>${inner}</div>`;
const field = (name, label, type = "text", extra = "") => `<div class="o-field"><label class="o-label" for="f-${name}">${label}</label><input class="o-input" id="f-${name}" name="${name}" type="${type}" ${extra}></div>`;
const done = (title, msg, href, label) => { main.innerHTML = card(title, `<p class="o-muted">${msg}</p>${href ? `<a class="o-btn o-btn--primary" href="${href}">${label}</a>` : ""}`); };
const fail = (title, msg) => { main.innerHTML = card(title, `<div class="o-alert o-alert--error">${esc(msg)}</div><p style="margin-top:16px"><a href="/signin/">Back to sign in</a></p>`); };

function form(el, onSubmit) {
  el.onsubmit = async (e) => {
    e.preventDefault();
    const btn = el.querySelector("button[type=submit]");
    btn.disabled = true;
    const err = el.querySelector(".o-error-text"); if (err) err.textContent = "";
    try { await onSubmit(Object.fromEntries(new FormData(el))); } catch (x) { if (err) err.textContent = x.message; else toast(x.message, "error"); } finally { btn.disabled = false; }
  };
}

const PAGES = {
  async signin() {
    const mode = q.get("mode") ?? "signin";
    if (mode === "register") {
      main.innerHTML = card("Create your OUMUA account", `<form id="f" class="o-stack">${field("email", "Email", "email", 'required autocomplete="email"')}${field("username", "Username", "text", 'required minlength="1" maxlength="39" pattern="[a-z0-9\\-]+" autocomplete="username"')}<p class="o-help" style="margin-top:-8px">Lowercase letters, digits and '-'. This is your public handle.</p>${field("password", "Password", "password", 'required minlength="10" autocomplete="new-password"')}<p class="o-help" style="margin-top:-8px">At least 10 characters.</p><p class="o-error-text" role="alert"></p><button class="o-btn o-btn--primary" type="submit">Create account</button><p class="o-muted">Already have an account? <a href="/signin/?next=${encodeURIComponent(safeNext())}">Sign in</a></p><p class="o-help">By creating an account you agree to the <a href="/docs/#/legal/terms">terms</a> and <a href="/docs/#/legal/privacy">privacy notice</a>.</p></form>`);
      form(main.querySelector("#f"), async (d) => { let ref = null, source = null; try { ref = sessionStorage.getItem("oumua.ref"); source = sessionStorage.getItem("oumua.source"); } catch { /* none */ }
        await api("/api/auth/register", { method: "POST", body: { email: d.email, username: d.username, password: d.password, ...(ref ? { ref } : {}), ...(source ? { source } : {}) } }); done("Check your email", `We sent a verification link to <b>${esc(d.email)}</b>. You can start using Studio now; verifying unlocks publishing, the assistant and Cloud.`, safeNext(), "Continue"); });
      return;
    }
    if (mode === "forgot") {
      main.innerHTML = card("Reset your password", `<form id="f" class="o-stack">${field("email", "Account email", "email", "required")}<p class="o-error-text" role="alert"></p><button class="o-btn o-btn--primary" type="submit">Send reset link</button><p><a href="/signin/">Back to sign in</a></p></form>`);
      form(main.querySelector("#f"), async (d) => { await api("/api/auth/forgot", { method: "POST", body: { email: d.email } }); done("Check your email", "If an account uses that address, a reset link is on its way. It expires in 1 hour."); });
      return;
    }
    main.innerHTML = card("Sign in to OUMUA", `<form id="f" class="o-stack">${field("login", "Email or username", "text", 'required autocomplete="username"')}${field("password", "Password", "password", 'required autocomplete="current-password"')}<p class="o-error-text" role="alert"></p><button class="o-btn o-btn--primary" type="submit">Sign in</button><p class="o-muted"><a href="/signin/?mode=forgot">Forgot your password?</a> · <a href="/signin/?mode=register&next=${encodeURIComponent(safeNext())}">Create an account</a></p></form>`);
    form(main.querySelector("#f"), async (d) => { await api("/api/auth/login", { method: "POST", body: d }); location.href = safeNext(); });
  },

  async verify() {
    const token = q.get("token");
    if (!token) return fail("Verify email", "This link is missing its token.");
    try { await api("/api/auth/verify", { method: "POST", body: { token } }); done("Email verified", "Thanks! Your email address is confirmed.", "/studio/", "Open Studio"); }
    catch (e) { fail("Verify email", e.message); }
  },

  async reset() {
    const token = q.get("token");
    if (!token) return fail("Reset password", "This link is missing its token.");
    main.innerHTML = card("Choose a new password", `<form id="f" class="o-stack">${field("password", "New password", "password", 'required minlength="10" autocomplete="new-password"')}<p class="o-error-text" role="alert"></p><button class="o-btn o-btn--primary" type="submit">Save password</button></form>`);
    form(main.querySelector("#f"), async (d) => { await api("/api/auth/reset", { method: "POST", body: { token, password: d.password } }); done("Password changed", "All sessions were signed out. Sign in with your new password.", "/signin/", "Sign in"); });
  },

  async invite() {
    const token = q.get("token");
    if (!token) return fail("Invitation", "This link is missing its token.");
    const user = await mountShell().then((u) => u);
    if (!user) { main.innerHTML = card("Accept invitation", `<p class="o-muted">Sign in or create an account with the email address the invitation was sent to.</p><div class="o-row"><a class="o-btn o-btn--primary" href="/signin/?next=${encodeURIComponent(location.pathname + location.search)}">Sign in</a><a class="o-btn" href="/signin/?mode=register&next=${encodeURIComponent(location.pathname + location.search)}">Create account</a></div>`); return; }
    main.innerHTML = card("Accept invitation", `<p class="o-muted">Signed in as <b>${esc(user.username)}</b>.</p><button class="o-btn o-btn--primary" id="go">Join organization</button>`);
    main.querySelector("#go").onclick = async () => { try { const r = await api("/api/invites/accept", { method: "POST", body: { token } }); done("You're in", `You joined <b>${esc(r.org)}</b> as ${esc(r.role)}.`, "/studio/", "Open Studio"); } catch (e) { fail("Invitation", e.message); } };
  },

  async unsubscribe() {
    const u = q.get("u"), t = q.get("t");
    main.innerHTML = card("Unsubscribe", `<p class="o-muted">Stop receiving OUMUA product news and announcements? Account and security emails will still be sent.</p><button class="o-btn o-btn--primary" id="go">Unsubscribe</button>`);
    main.querySelector("#go").onclick = async () => { try { await api("/api/mail/unsubscribe", { method: "POST", body: { u, t } }); done("Unsubscribed", "You won't receive product news anymore. You can opt in again from your account settings.", "/account/", "Account settings"); } catch (e) { fail("Unsubscribe", e.message); } };
  },
};

const page = document.body.dataset.page;
if (page !== "invite") await mountShell();
PAGES[page]();
