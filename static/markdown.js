/* Markdown: builds DOM nodes with textContent only, so nothing an AI writes can run as HTML. */
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) k in n ? n[k] = v : n.setAttribute(k, v);
  n.append(...kids.filter(k => k != null));
  return n;
}

export async function copyText(button, text) {
  const label = button.dataset.label || (button.dataset.label = button.textContent);
  try { await navigator.clipboard.writeText(text); button.textContent = "คัดลอกแล้ว"; }
  catch (e) { button.textContent = "คัดลอกไม่ได้"; }
  setTimeout(() => { button.textContent = label; }, 2000);
}

function inline(text, into) {
  const re = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0, m;
  while ((m = re.exec(text))) {
    into.append(text.slice(at, m.index));
    if (m[1]) into.append(el("code", { textContent: m[1] }));
    else if (m[2]) inline(m[2], into.appendChild(el("strong")));
    else if (/^https?:\/\//.test(m[4])) into.append(el("a", { href: m[4], textContent: m[3], target: "_blank", rel: "noreferrer noopener" }));
    else into.append(el("code", { textContent: m[3], title: m[4] }));
    at = re.lastIndex;
  }
  into.append(text.slice(at));
  return into;
}

function codeBlock(text) {
  const button = el("button", { type: "button", className: "btn codeCopy", textContent: "คัดลอก" });
  button.onclick = () => copyText(button, text);
  return el("div", { className: "code" }, el("pre", { tabIndex: 0 }, el("code", { textContent: text })), button);
}

export function markdown(src) {
  const root = el("div", { className: "md" }), L = src.replace(/\r/g, "").split("\n");
  const cells = r => r.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
  const item = /^\s*([-*]|\d+[.)])\s+(.*)/;
  for (let i = 0; i < L.length;) {
    if (/^\s*```/.test(L[i])) {
      const code = [];
      for (i++; i < L.length && !/^\s*```/.test(L[i]); i++) code.push(L[i]);
      i++;
      root.append(codeBlock(code.join("\n")));
    } else if (/^\s*\|/.test(L[i]) && /^\s*\|?[\s:|-]+$/.test(L[i + 1] || "x")) {
      const t = el("table"), row = (r, tag) => t.append(el("tr", {}, ...cells(r).map(c => inline(c, el(tag)))));
      row(L[i], "th");
      for (i += 2; i < L.length && /^\s*\|/.test(L[i]); i++) row(L[i], "td");
      root.append(el("div", { className: "scroll", tabIndex: 0 }, t));
    } else if (/^#{1,6}\s/.test(L[i])) {
      root.append(inline(L[i++].replace(/^#+\s+/, ""), el("h3")));
    } else if (item.test(L[i])) {
      const list = el(/^\s*\d/.test(L[i]) ? "ol" : "ul");
      for (; i < L.length && item.test(L[i]); i++) {
        const m = item.exec(L[i]), n = parseInt(m[1], 10);
        list.append(inline(m[2], el("li", n >= 0 ? { value: n } : null)));      // keep the number that was written
      }
      root.append(list);
    } else if (!L[i].trim()) i++;
    else {
      const p = el("p");
      do { if (p.childNodes.length) p.append(el("br")); inline(L[i++], p); }
      while (i < L.length && L[i].trim() && !/^\s*(```|\||#{1,6}\s)/.test(L[i]) && !item.test(L[i]));
      root.append(p);
    }
  }
  return root;
}
