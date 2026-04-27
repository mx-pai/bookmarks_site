// Build a forgiving FTS5 query string.
// - split by whitespace
// - append '*' to each token for prefix match
// - quote tokens containing special chars
export function buildFtsQuery(raw: string) {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 12);

  const safe = tokens.map((t) => {
    const cleaned = t.replace(/["']/g, '');
    if (!cleaned) return '';
    // If token contains operators, wrap in quotes.
    const needsQuote = /[\-:()^*]/.test(cleaned);
    const base = needsQuote ? `"${cleaned}"` : cleaned;
    return `${base}*`;
  });

  return safe.filter(Boolean).join(' ');
}
