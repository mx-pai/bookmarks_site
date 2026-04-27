export function slugify(raw: string) {
  const s = raw.trim().toLowerCase();
  const cleaned = s
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || encodeURIComponent(raw.trim()).replace(/%/g, '').toLowerCase();
}
