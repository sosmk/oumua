// Design system showcase page.
import { highlight } from "/ds/oumua-ui.js";
 const colors = { "--o-bg":"Background","--o-bg-2":"Secondary","--o-surface":"Surface","--o-primary":"Primary","--o-accent":"Accent","--o-lavender":"Lavender","--o-text":"Text","--o-muted":"Muted" };
 const cs = getComputedStyle(document.documentElement);
 document.getElementById("sw").innerHTML = Object.entries(colors).map(([v,n]) => `<div class="sw"><div style="background:var(${v})"></div><p>${n}<br>${cs.getPropertyValue(v).trim()}</p></div>`).join("");
 document.getElementById("code").innerHTML = highlight(`-- Native AI, typed results\nai task classify(message: String) -> Ticket {\n    instructions: "Turn this into a ticket"\n}\nmatch await classify("crash on login") {\n    Ok(t) => print(t.title),\n    Err(e) => print(e.message),\n}`);
