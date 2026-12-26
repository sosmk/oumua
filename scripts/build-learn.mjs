// Builds the Learning Center content from learn/lessons/<level>/*.md into web/hub/learn/content:
// index.json (lesson metadata, summaries and search text) and lessons/<id>.md. Run by `npm run build`.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "learn", "lessons");
const OUT = path.join(ROOT, "web", "hub", "learn", "content");
const LEVELS = [
  { id: "beginner", title: "Beginner", description: "From your first line of code to a small tested project." },
  { id: "intermediate", title: "Intermediate", description: "Optionals, errors, classes, interfaces, pipelines, modules, JSON and testing." },
  { id: "advanced", title: "Advanced", description: "Generics, async, AI tasks and agents, HTTP, Cloud apps, persistent data and performance." },
  { id: "core", title: "Studio and Core", description: "Use the desktop editor, read sensors and move things with device, and put your programs inside your own projects." },
];
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, "lessons"), { recursive: true });
const lessons = [];
for (const level of LEVELS) {
  for (const f of fs.readdirSync(path.join(SRC, level.id)).filter((x) => x.endsWith(".md")).sort()) {
    const md = fs.readFileSync(path.join(SRC, level.id, f), "utf8");
    const meta = JSON.parse(/<!-- lesson: (\{.*\}) -->/.exec(md)[1]);
    const summary = md.split("\n").slice(2).join("\n").trim().split("\n\n")[0];
    const objectives = (/## Objectives\n\n([\s\S]*?)\n\n## /.exec(md)?.[1] ?? "").split("\n").map((l) => l.replace(/^- /, "")).filter(Boolean);
    lessons.push({ ...meta, summary, objectives, text: md.replace(/```[\s\S]*?```/g, " ").replace(/[#*`|>\[\]()_-]+/g, " ").replace(/\s+/g, " ").toLowerCase().slice(0, 20000) });
    fs.writeFileSync(path.join(OUT, "lessons", `${meta.id}.md`), md.replace(/<!-- lesson: .* -->\n/, ""));
  }
}
fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify({ levels: LEVELS, lessons }));
console.log(`built ${lessons.length} lessons into web/hub/learn/content`);
