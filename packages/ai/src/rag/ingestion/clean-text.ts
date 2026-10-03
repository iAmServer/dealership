/**
 * Normalizes extracted text: Unicode NFC (so "é" is one character), no control
 * characters, single spaces, trimmed lines, at most one blank line in a row.
 */
export function cleanText(text: string): string {
  return (
    text
      .normalize('NFC')
      .replace(/\r\n?/g, '\n')
      // Stripping control characters is the point of this regex.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad]/g, '')
      .replace(/[\t\u00a0\u2000-\u200b\u202f\u205f\u3000]+/g, ' ')
      .split('\n')
      .map((line) => line.replace(/ {2,}/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}
