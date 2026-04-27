import { cn } from '../../lib/cn';

type LetterAvatarProps = {
  className?: string;
  domain: string | null | undefined;
  size?: number;
};

function hashString(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function extractDomain(rawUrl: string | null | undefined): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return rawUrl.replace(/^https?:\/\//i, '').split('/')[0]?.toLowerCase() ?? '';
  }
}

function firstAvatarLetter(domain: string) {
  const normalized = domain.replace(/^www\./, '');
  const match = Array.from(normalized).find((char) => /[\p{L}\p{N}]/u.test(char));
  return (match ?? '?').toUpperCase();
}

function avatarGradient(domain: string) {
  const normalized = domain || 'bookmark';
  const hash = hashString(normalized);
  const hueA = hash % 360;
  const hueB = (hueA + 22 + (hash % 21)) % 360;
  const saturationA = 35 + (hash % 9);
  const saturationB = 42 + (hash % 11);
  const lightnessA = 63 + (hash % 6);
  const lightnessB = 56 + (hash % 7);

  return {
    backgroundImage: `linear-gradient(135deg, hsl(${hueA} ${clamp(saturationA, 35, 55)}% ${clamp(lightnessA, 58, 70)}%) 0%, hsl(${hueB} ${clamp(
      saturationB,
      38,
      55,
    )}% ${clamp(lightnessB, 55, 66)}%) 100%)`,
  };
}

export function LetterAvatar({ className, domain, size = 40 }: LetterAvatarProps) {
  const normalizedDomain = extractDomain(domain ?? '');
  const letter = firstAvatarLetter(normalizedDomain || 'bookmark');
  const fontSize = clamp(Math.round(size * 0.42), 12, 22);

  return (
    <div
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-xl border border-white/20 font-semibold tracking-[0.02em] text-white shadow-sm',
        className,
      )}
      style={{
        ...avatarGradient(normalizedDomain || 'bookmark'),
        fontSize,
        height: size,
        width: size,
      }}
    >
      <span style={{ lineHeight: 1 }}>{letter}</span>
    </div>
  );
}
