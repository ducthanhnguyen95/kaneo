/**
 * Strip embedded media tokens from a Kaneo rich-text value before syncing it as
 * a Jira description. Kaneo stores uploads inline in the markdown — images as
 * `![alt](url)` and other files as a custom `<kaneo-attachment ... />` tag — but
 * the worker already uploads those files as real Jira attachments. Leaving the
 * raw tokens in the text would dump a redundant link/markup into the Jira
 * description, so we remove them and collapse the whitespace they leave behind.
 */
export function stripEmbeddedMedia(text: string): string {
  if (!text) {
    return "";
  }

  return (
    text
      // Markdown images: `![alt](url)` (optionally with a title).
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      // Kaneo attachment cards: `<kaneo-attachment ... />`.
      .replace(/<kaneo-attachment\b[^>]*\/?>/g, "")
      // Collapse runs of blank lines the removals leave behind.
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/^\n+|\n+$/g, "")
  );
}

/**
 * Minimal plain-text → Atlassian Document Format (ADF) conversion. Jira Cloud
 * REST v3 requires rich-text fields (`description`) and comment bodies to be
 * ADF documents, not raw strings. Each line becomes its own paragraph; an empty
 * string yields an empty doc (which clears a field).
 */
export function textToAdf(text: string): Record<string, unknown> {
  if (!text) {
    return { type: "doc", version: 1, content: [] };
  }

  const content = text.split("\n").map((line) =>
    line.length > 0
      ? {
          type: "paragraph",
          content: [{ type: "text", text: line }],
        }
      : { type: "paragraph", content: [] },
  );

  return { type: "doc", version: 1, content };
}
