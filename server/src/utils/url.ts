export function safeUrlHost(input: string): string | null {
  try {
    const u = new URL(input);
    return u.host;
  } catch {
    return null;
  }
}

export function safeUrlDomain(input: string): string | null {
  const host = safeUrlHost(input);
  if (!host) return null;
  return host.toLowerCase();
}
