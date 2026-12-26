import { mountShell } from "/ds/shell.js";
import { highlight } from "/ds/oumua-ui.js";
mountShell("core");
document.querySelectorAll("[data-oum]").forEach((x) => (x.innerHTML = highlight(x.textContent)));
