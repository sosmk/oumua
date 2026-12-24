# Helper used by learn/*.py authoring scripts to write lesson Markdown files in a fixed structure.
# The Learning Center build (scripts/build-learn.mjs) and tests/learn.test.ts read these files.
import json, os, textwrap
ROOT = os.path.dirname(os.path.abspath(__file__))

def code(src, lang="oumua"):
    return f"```{lang}\n{textwrap.dedent(src).strip()}\n```"

def lesson(id, title, level, minutes, intro, objectives, prerequisites, steps, program, output, mistakes, exercises, solutions, docs, related, fixtures=None, tags=()):
    num = int(id.split("-")[1])
    meta = {"id": id, "title": title, "level": level, "order": num, "minutes": minutes, "tags": list(tags), "related": list(related), "docs": [p for _, p in docs], "ai": fixtures is not None}
    out = [f"# {title}", f"<!-- lesson: {json.dumps(meta)} -->", "", textwrap.dedent(intro).strip(), "", "## Objectives", ""]
    out += [f"- {o}" for o in objectives]
    out += ["", "## Prerequisites", ""] + [f"- {p}" for p in prerequisites]
    out += ["", "## Steps", ""]
    for i, (h, body) in enumerate(steps, 1):
        out += [f"### {i}. {h}", "", textwrap.dedent(body).strip(), ""]
    if fixtures is not None:
        out += ["## AI fixtures", "", "The offline mock provider uses these scripted answers (save them as `tests/ai-fixtures.json` to use them in tests):", "", code(json.dumps(fixtures, indent=2), "json"), ""]
    out += ["## The complete program", "", code(program), "", "## Expected output", ""]
    if fixtures is not None: out += ["With the offline mock provider and the fixtures above:", ""]
    out += [code(output, "text"), "", "## Common mistakes", ""] + [f"- {m}" for m in mistakes]
    out += ["", "## Exercises", ""] + [f"{i}. {e}" for i, e in enumerate(exercises, 1)]
    out += ["", "## Solutions", ""]
    for i, s in enumerate(solutions, 1):
        src, sout = s if isinstance(s, tuple) else (s, None)
        out += [f"### Exercise {i}", "", code(src), ""]
        if sout is not None: out += ["Output:", "", code(sout, "text"), ""]
    out += ["## Learn more", ""] + [f"- [{t}](/docs/#/{p})" for t, p in docs]
    out += ["", "## Related tutorials", ""] + [f"- [{r}](#/{r})" for r in related]
    path = os.path.join(ROOT, "lessons", level, f"{id}.md")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, "w").write("\n".join(out).rstrip() + "\n")
