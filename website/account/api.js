// Accounts, saved projects and published apps, kept in Supabase (rules: supabase/setup.sql in the repository).
import { SUPABASE_URL, SUPABASE_KEY } from "/site-config.js";
const SESSION = "oumua.session", PENDING = "oumua.signin";
export const enabled = !!(SUPABASE_URL && SUPABASE_KEY);
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
export const me = () => (enabled ? read(SESSION)?.username ?? null : null);

async function send(path, { method = "GET", body, token, headers = {} } = {}) {
  let r;
  try { r = await fetch(SUPABASE_URL + path, { method, headers: { apikey: SUPABASE_KEY, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new Error("Can't reach Oumua accounts right now. Check your connection and try again."); }
  const text = await r.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!r.ok) throw Object.assign(new Error(data?.code === "P0001" ? data.message : `Something went wrong (${data?.code ?? data?.error_code ?? r.status}). Try again.`), { status: r.status, code: data?.code });
  return data;
}

// ---------- signing in (GitHub, through Supabase, with PKCE) ----------
const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export async function signIn(next = "/account/") {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  if (!write(PENDING, { verifier, next, at: Date.now() })) throw new Error("Your browser is blocking storage, so sign-in can't work. Turn off private browsing and try again.");
  location.href = `${SUPABASE_URL}/auth/v1/authorize?${new URLSearchParams({ provider: "github", redirect_to: `${location.origin}/account/`, code_challenge: challenge, code_challenge_method: "s256" })}`;
}
const keep = (t, username) => { const s = { access: t.access_token, refresh: t.refresh_token, until: Date.now() + (t.expires_in - 60) * 1000, username }; write(SESSION, s); return s; };
/** Finishes a sign-in when GitHub sends the visitor back. Returns the page to go to, or null if there was nothing to finish. */
export async function finishSignIn() {
  const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1)), p = read(PENDING), error = q.get("error_description") ?? h.get("error_description") ?? q.get("error");
  if (!error && !q.get("code")) return null;
  write(PENDING, null); history.replaceState(null, "", location.pathname); // the code works once; don't leave it in the address bar
  if (error) throw new Error(/denied/i.test(error) ? "Sign-in was cancelled." : `GitHub sign-in didn't work: ${error}`);
  if (!p || Date.now() - p.at > 15 * 60_000) throw new Error("That sign-in link expired. Try again.");
  const t = await send("/auth/v1/token?grant_type=pkce", { method: "POST", body: { auth_code: q.get("code"), code_verifier: p.verifier } });
  keep(t, await send("/rest/v1/rpc/sync_profile", { method: "POST", body: {}, token: t.access_token }));
  return /^\/(?![/\\])/.test(p.next) ? p.next : "/account/";
}
const locked = (fn) => (navigator.locks ? navigator.locks.request("oumua.session", fn) : fn());
async function token() {
  if (!read(SESSION)) throw Object.assign(new Error("Sign in first."), { signedOut: true });
  if (read(SESSION).until > Date.now()) return read(SESSION).access;
  return locked(async () => { // one tab renews at a time: each renewal key works once
    const s = read(SESSION); if (!s) throw Object.assign(new Error("Sign in first."), { signedOut: true });
    if (s.until > Date.now()) return s.access;
    try { return keep(await send("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: s.refresh } }), s.username).access; }
    catch (e) { if (e.status >= 400 && e.status < 500 && e.status !== 429) { write(SESSION, null); throw Object.assign(new Error("You've been signed out. Sign in again."), { signedOut: true }); } throw e; }
  });
}
export async function signOut() { const s = read(SESSION); write(SESSION, null); if (s) await send("/auth/v1/logout?scope=local", { method: "POST", token: s.access }).catch(() => {}); }
export async function deleteAccount() { await send("/rest/v1/rpc/delete_account", { method: "POST", body: {}, token: await token() }); write(SESSION, null); }

// ---------- projects and apps ----------
const rest = async (path, o = {}) => send(`/rest/v1/${path}`, { ...o, token: await token() });
const back = { prefer: "return=representation" }, e = encodeURIComponent;
const one = (rows) => { if (!rows?.length) throw Object.assign(new Error("That isn't there any more."), { missing: true }); return rows[0]; };
export const projects = {
  list: () => rest("projects?select=id,title,updated_at&order=updated_at.desc"),
  get: async (id) => one(await rest(`projects?select=id,title,code&id=eq.${e(id)}`)),
  create: async (title, code) => one(await rest("projects?select=id,title", { method: "POST", body: { title, code }, headers: back })),
  save: async (id, change) => one(await rest(`projects?select=id,title&id=eq.${e(id)}`, { method: "PATCH", body: change, headers: back })),
  remove: (id) => rest(`projects?id=eq.${e(id)}`, { method: "DELETE" }),
};
export const slugOf = (title) => title.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
export const appPath = (username, slug) => `/a/${username}/${slug}/`;
const by = (username) => `profiles.username=eq.${e(username)}`;
export const apps = {
  mine: () => rest(`apps?select=slug,title,updated_at,profiles!inner(username)&${by(me())}&order=updated_at.desc`),
  publish: (slug, title, code) => rest("apps?on_conflict=owner,slug", { method: "POST", body: { slug, title, code }, headers: { prefer: "resolution=merge-duplicates,return=minimal" } }),
  // Row rules already limit this to the signed-in person's own app.
  remove: (slug) => rest(`apps?slug=eq.${e(slug)}`, { method: "DELETE" }),
  open: async (username, slug) => one(await send(`/rest/v1/apps?select=title,code,updated_at,profiles!inner(username)&slug=eq.${e(slug)}&${by(username)}`)),
};
