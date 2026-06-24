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
