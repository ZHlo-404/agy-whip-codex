import DOMPurify from "dompurify";
import { Marked, Renderer, type Tokens } from "marked";
import { escapeHtml } from "./html.ts";

const markdown = new Marked({
  gfm: true,
  breaks: true,
  tokenizer: {
    html() {
      // Let inline tokenization handle literal tags so they cannot consume later Markdown blocks.
      return undefined;
    },
  },
  renderer: {
    html(token: string | Tokens.HTML | Tokens.Tag) {
      const literal = escapeHtml(typeof token === "string" ? token : (token.raw ?? token.text ?? ""));
      return typeof token !== "string" && token.block ? `<div class="md-literal">${literal}</div>` : literal;
    },
    text(token) {
      // Marked treats text inside inline raw tags such as <code> as already escaped.
      return token.type === "text" && token.escaped ? escapeHtml(token.text) : false;
    },
    table(token) {
      return `<div class="md-table-wrap">${Renderer.prototype.table.call(this, token)}</div>`;
    },
    image(token) {
      return escapeHtml(token.raw);
    },
  },
});

const ALLOWED_LINK = /^(?:https?:|mailto:)/i;

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    const href = node.getAttribute("href");
    if (!href || !ALLOWED_LINK.test(href)) {
      node.removeAttribute("href");
      return;
    }
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  } else if (node.tagName === "INPUT") {
    node.setAttribute("type", "checkbox");
    node.setAttribute("disabled", "");
  }
});

export function renderMarkdown(text: string): string {
  if (!DOMPurify.isSupported) return escapeHtml(text);
  try {
    return DOMPurify.sanitize(markdown.parse(text, { async: false }), {
      ALLOWED_TAGS: [
        "a", "blockquote", "br", "code", "del", "div", "em", "h1", "h2", "h3", "h4", "h5", "h6",
        "hr", "input", "li", "ol", "p", "pre", "strong", "table", "tbody", "td", "th", "thead", "tr", "ul",
      ],
      ALLOWED_ATTR: ["align", "checked", "class", "disabled", "href", "start", "title", "type"],
      ADD_URI_SAFE_ATTR: ["align", "start"],
      ALLOWED_URI_REGEXP: ALLOWED_LINK,
      ALLOW_ARIA_ATTR: false,
      ALLOW_DATA_ATTR: false,
    });
  } catch {
    return `<div class="md-literal">${escapeHtml(text)}</div>`;
  }
}

export function setRichText(node: HTMLElement, text: string, markdownEnabled: boolean) {
  node.classList.toggle("md-body", markdownEnabled);
  if (markdownEnabled) node.innerHTML = renderMarkdown(text);
  else node.textContent = text;
}
