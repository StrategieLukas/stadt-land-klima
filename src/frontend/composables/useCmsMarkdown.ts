import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({ html: false, linkify: true, typographer: true, breaks: true });

/** Render through the same asset rewriting and sanitization as other CMS prose. */
export function useCmsMarkdown() {
  const renderHtml = useCmsHtml();
  return (value?: string | null) => (value ? renderHtml(markdown.render(value)) : "");
}
