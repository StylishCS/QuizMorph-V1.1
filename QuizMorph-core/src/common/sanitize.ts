/**
 * Google Forms rejects newlines in single-line displayed fields (titles,
 * options, answers) and has length limits. Sanitize EVERY string we send to the
 * Forms API. Use {@link sanitizeFormText}/{@link sanitizeTitle}/
 * {@link sanitizeOption} for single-line fields, and {@link sanitizeFormBody}
 * for multi-line bodies (item descriptions / passages) where newlines are kept.
 * See CLAUDE.md §11.
 */

/** Collapse all whitespace (incl. newlines) to single spaces and trim. */
export function collapseWhitespace(input: string | null | undefined): string {
  if (!input) return '';
  return input.replace(/\s+/g, ' ').trim();
}

/**
 * Sanitize a single-line displayed string for the Forms API.
 * @param maxLen hard cap (Forms titles ~ a few thousand chars; we keep it safe)
 */
export function sanitizeFormText(
  input: string | null | undefined,
  maxLen = 4000,
): string {
  const collapsed = collapseWhitespace(input);
  if (collapsed.length <= maxLen) return collapsed;
  return collapsed.slice(0, maxLen - 1).trimEnd() + '…';
}

/** Form/section titles are more tightly limited. */
export function sanitizeTitle(input: string | null | undefined): string {
  return sanitizeFormText(input, 300) || 'Untitled';
}

/** Choice option text must be non-empty and single-line. */
export function sanitizeOption(input: string | null | undefined): string {
  return sanitizeFormText(input, 1000) || ' ';
}

// Control chars to strip, EXCEPT newline (\n) and tab (\t).
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

/**
 * Sanitize a MULTI-LINE body string (e.g. a passage rendered as an item
 * description). Unlike {@link sanitizeFormText}, this PRESERVES paragraph
 * structure: newlines are kept so the passage reads the same as on the PDF and
 * the dashboard. We only normalize line endings, collapse runs of spaces/tabs
 * within a line, cap blank-line runs, strip other control chars, and
 * length-limit. Item descriptions in the Forms API accept newlines.
 */
export function sanitizeFormBody(
  input: string | null | undefined,
  maxLen = 4000,
): string {
  if (!input) return '';
  let s = input.replace(/\r\n?/g, '\n'); // normalize CRLF/CR → LF
  s = s.replace(CONTROL_CHARS, ''); // drop control chars, keep \n and \t
  s = s.replace(/[ \t]+/g, ' '); // collapse intra-line whitespace
  s = s.replace(/ *\n */g, '\n'); // trim spaces around newlines
  s = s.replace(/\n{3,}/g, '\n\n'); // at most one blank line between paragraphs
  s = s.trim();
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen - 1).trimEnd() + '…';
}
