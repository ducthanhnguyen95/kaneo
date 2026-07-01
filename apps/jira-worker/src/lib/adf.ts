/**
 * Normalize Kaneo's rich-text markup before syncing it as a Jira description.
 *
 * Kaneo stores several things as inline markup that mean nothing to Jira:
 * - images: `![alt](url)` and file cards `<kaneo-attachment ... />` — the files
 *   are uploaded to Jira as real attachments, so the raw markup would duplicate
 *   them as stray text;
 * - link/video embeds `<kaneo-embed url="..." />` and internal issue links
 *   `<kaneo-issue-link url="..." />` — collapse to their bare URL so the link is
 *   preserved once instead of leaking raw markup;
 * - mentions `<mention id="...">@name</mention>` — collapse to the `@name` text.
 *
 * Leaving these tags untouched dumped raw markup (and duplicate links) into the
 * Jira description; this strips/collapses them and tidies the whitespace left
 * behind.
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
      // Embeds / internal issue links: keep just the URL so it stays clickable.
      .replace(
        /<kaneo-(?:embed|issue-link)\b[^>]*\burl="([^"]*)"[^>]*\/?>/g,
        (_match, url) => url,
      )
      // Any remaining embed/issue-link tags without a URL: drop entirely.
      .replace(/<kaneo-(?:embed|issue-link)\b[^>]*\/?>/g, "")
      // Mentions: `<mention id="...">@name</mention>` → `@name`.
      .replace(/<mention\b[^>]*>(@?[^<]*)<\/mention>/g, "$1")
      // Collapse runs of blank lines the removals leave behind.
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/^\n+|\n+$/g, "")
  );
}

type AdfNode = Record<string, unknown>;

/**
 * Convert a single line into ADF inline nodes, turning markdown links
 * `[text](url)` into proper ADF link marks. A bare `[url](url)` (Kaneo serializes
 * autolinks this way) would otherwise render the URL twice as plain text in Jira;
 * emitting a single linked text node fixes that duplication and keeps it
 * clickable.
 */
function lineToInlineNodes(line: string): AdfNode[] {
  const nodes: AdfNode[] = [];
  const linkPattern = /\[([^\]]*)\]\(([^)\s]+)\)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = linkPattern.exec(line);

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push({ type: "text", text: line.slice(lastIndex, match.index) });
    }

    const href = match[2];
    const label = match[1] || href;
    nodes.push({
      type: "text",
      text: label,
      marks: [{ type: "link", attrs: { href } }],
    });

    lastIndex = linkPattern.lastIndex;
    match = linkPattern.exec(line);
  }

  if (lastIndex < line.length) {
    nodes.push({ type: "text", text: line.slice(lastIndex) });
  }

  // Drop any empty text nodes — ADF rejects text nodes with an empty string.
  return nodes.filter(
    (node) => typeof node.text !== "string" || node.text.length > 0,
  );
}

/**
 * Minimal plain-text → Atlassian Document Format (ADF) conversion. Jira Cloud
 * REST v3 requires rich-text fields (`description`) and comment bodies to be
 * ADF documents, not raw strings. Each line becomes its own paragraph; markdown
 * links within a line become ADF link marks; an empty string yields an empty
 * doc (which clears a field).
 */
export function textToAdf(text: string): Record<string, unknown> {
  if (!text) {
    return { type: "doc", version: 1, content: [] };
  }

  const content = text.split("\n").map((line) => {
    const inline = lineToInlineNodes(line);
    return inline.length > 0
      ? { type: "paragraph", content: inline }
      : { type: "paragraph", content: [] };
  });

  return { type: "doc", version: 1, content };
}
