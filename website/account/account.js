import { toast } from "/ds/oumua-ui.js";
import { mountShell } from "/ds/shell.js";
import { appPath, apps, deleteAccount, enabled, finishSignIn, me, projects, signIn, signOut } from "/account/api.js";
const main = document.getElementById("main");
const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const button = (text, onclick, cls = "") => h("button", { type: "button", className: `o-btn ${cls}`, textContent: text, onclick });
const busy = (fn) => async (ev) => { const b = ev.currentTarget; b.disabled = true; try { await fn(); } catch (x) { toast(x.message, "error"); if (x.signedOut) render(); } b.disabled = false; };
const when = (t) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

function signedOut(problem) {
  main.replaceChildren(h("img", { className: "rock", src: "/ds/brand/mascot.svg", alt: "" }), h("h1", { textContent: "Sign in to Oumua" }), ...(problem ? [h("p", { className: "bad", role: "alert", textContent: problem })] : []),
    h("p", { textContent: "Save your projects, open them on any computer, and publish apps with their own page." }),
    h("p", {}, button("Sign in with GitHub", busy(() => signIn()), "o-btn--primary big")),
    h("p", { className: "small" }, "You need to be 13 or older. ", h("a", { href: "/privacy/", textContent: "What we store" }), "."),
    h("p", { className: "small" }, "The ", h("a", { href: "/playground/", textContent: "Playground" }), " and lessons work without an account."));
}
function list(title, empty, rows) {
  return h("section", {}, h("h2", { textContent: title }), rows.length ? h("ul", { className: "rows" }, ...rows) : h("p", { className: "small", textContent: empty }));
}
const row = (x, href, what, remove) => {
  const li = h("li", {}, h("a", { href }, h("b", { textContent: x.title }), h("span", { textContent: when(x.updated_at) })));
  let armed = false; const b = button(what, busy(async () => { if (!armed) { armed = true; b.textContent = "Sure?"; b.classList.add("o-btn--danger"); setTimeout(() => { armed = false; b.textContent = what; b.classList.remove("o-btn--danger"); }, 4000); return; } await remove(); li.remove(); toast(`${x.title}: done`, "success"); }), "quiet");
  b.setAttribute("aria-label", `${what} ${x.title}`); li.append(b); return li;
};
async function render(problem) {
  await mountShell("account");
  if (!enabled) return main.replaceChildren(h("h1", { textContent: "Accounts are off" }));
  if (!me()) return signedOut(problem);
  const name = me(); main.replaceChildren(h("h1", { textContent: `Hi, ${name}` }), h("p", { textContent: "Loading your projects…" }));
  let mine, live;
  try { [mine, live] = await Promise.all([projects.list(), apps.mine()]); }
  catch (x) { if (x.signedOut) return render(x.message); return main.replaceChildren(h("h1", { textContent: `Hi, ${name}` }), h("p", { className: "bad", role: "alert", textContent: x.message }), button("Try again", () => render())); }
  const typed = h("input", { className: "o-input", id: "confirm", autocomplete: "off", spellcheck: false });
  main.replaceChildren(h("div", { className: "top" }, h("h1", { textContent: `Hi, ${name}` }), h("a", { className: "o-btn o-btn--primary", href: "/playground/", textContent: "New project" })),
    list("Projects", "Nothing saved yet. Press Save in the Playground.", mine.map((x) => row(x, `/playground/?project=${x.id}`, "Delete", () => projects.remove(x.id)))),
    list("Published apps", "Nothing published yet. Press Publish in the Playground.", live.map((x) => row(x, appPath(name, x.slug), "Unpublish", () => apps.remove(x.slug)))),
    h("section", {}, h("h2", { textContent: "Account" }), h("p", {}, button("Sign out", busy(async () => { await signOut(); await render(); }))),
      h("details", {}, h("summary", { textContent: "Delete my account" }), h("p", { textContent: "This deletes your account, every project and every published app. It can't be undone." }), h("label", { htmlFor: "confirm", textContent: `Type ${name} to confirm` }), typed,
        button("Delete everything", busy(async () => { if (typed.value.trim().toLowerCase() !== name) throw new Error(`Type ${name} first.`); await deleteAccount(); toast("Your account is deleted.", "success"); await render(); }), "o-btn--danger"))));
}
try { const next = enabled ? await finishSignIn() : null; if (next && next !== "/account/") location.replace(next); else await render(); } catch (x) { await render(x.message); }
