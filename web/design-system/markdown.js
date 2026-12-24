// Safe Markdown renderer for docs and package READMEs: everything is escaped first; only
// http(s), mailto and relative links are allowed. Supports headings (with anchors), paragraphs,
// lists, fenced code (OUMUA highlighting), inline code, bold/italic, links, tables, quotes, rules.
import { esc, highlight } from "/ds/oumua-ui.js";

export const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");

function inline(s, linkBase = "") {
  const codes = [];
  let out = esc(s).replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) => {
    const h = href.replace(/&amp;/g, "&");
    const ok = /^(https?:|mailto:|#|\/)/.test(h) || !/^[a-z][a-z0-9+.-]*:/i.test(h);
    if (!ok) return text;
    const url = /^(https?:|mailto:|#|\/)/.test(h) ? h : linkBase + h;
    const ext = /^https?:/.test(h);
    return `<a href="${esc(url)}"${ext ? ' rel="noopener noreferrer" target="_blank"' : ""}>${text}</a>`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>").replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, "$1<em>$2</em>");
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[Number(i)])}</code>`);
}

/** Renders markdown to HTML. Returns {html, toc} where toc lists h2/h3 headings. */
export function renderMarkdown(md, { linkBase = "" } = {}) {
  const lines = String(md ?? "").replace(/\r\n/g, "\n").split("\n");
  const html = [], toc = [];
  let i = 0;
  const isBlockStart = (l) => /^(#{1,6}\s|```|>\s?|\s*[-*+]\s|\s*\d+\.\s|\|.*\||---+\s*$|\*\*\*+\s*$)/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^```\s*([\w-]*)\s*$/.exec(l))) {
      const lang = m[1]; const buf = []; i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++;
      const code = buf.join("\n");
      html.push(`<pre class="o-code md-code" data-lang="${esc(lang)}"><code>${!lang || lang === "oumua" || lang === "oum" ? highlight(code) : esc(code)}</code></pre>`);
      continue;
    }
    if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l))) {
      const level = m[1].length, text = inline(m[2], linkBase), id = slug(m[2]);
      if (level === 2 || level === 3) toc.push({ level, id, text: m[2].replace(/`/g, "") });
      html.push(`<h${level} id="${id}">${text}</h${level}>`); i++; continue;
    }
    if (/^(---+|\*\*\*+)\s*$/.test(l)) { html.push("<hr>"); i++; continue; }
    if (/^>\s?/.test(l)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ""));
      html.push(`<blockquote>${renderMarkdown(buf.join("\n"), { linkBase }).html}</blockquote>`); continue;
    }
    if (/^\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const row = (s) => s.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = row(l); i += 2;
      const body = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) body.push(row(lines[i++]));
      html.push(`<div class="md-table"><table class="o-table"><thead><tr>${head.map((h) => `<th>${inline(h, linkBase)}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c, linkBase)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      continue;
    }
    if (/^\s*([-*+]|\d+\.)\s/.test(l)) {
      const ordered = /^\s*\d+\./.test(l);
      const items = [];
      while (i < lines.length && (/^\s*([-*+]|\d+\.)\s/.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        if (/^\s*([-*+]|\d+\.)\s/.test(lines[i]) && !/^\s{2,}/.test(lines[i])) items.push(lines[i].replace(/^\s*([-*+]|\d+\.)\s+/, ""));
        else if (/^\s{2,}([-*+]|\d+\.)\s/.test(lines[i])) items[items.length - 1] += "\n" + lines[i].replace(/^\s{2}/, "");
        else items[items.length - 1] += " " + lines[i].trim();
        i++;
      }
      const tag = ordered ? "ol" : "ul";
      html.push(`<${tag}>${items.map((it) => { const [first, ...rest] = it.split("\n"); return `<li>${inline(first, linkBase)}${rest.length ? renderMarkdown(rest.join("\n"), { linkBase }).html : ""}</li>`; }).join("")}</${tag}>`);
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !(buf.length && isBlockStart(lines[i]))) buf.push(lines[i++]);
    html.push(`<p>${inline(buf.join(" "), linkBase)}</p>`);
  }
  return { html: html.join("\n"), toc };
}
