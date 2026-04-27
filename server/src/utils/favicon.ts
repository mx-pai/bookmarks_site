import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { getDb, resolveDataPath, type BookmarkRow } from '../db';

const USER_AGENT = 'Mozilla/5.0 (compatible; BookmarksSite/5.2; +https://bookmarks.local)';
const FETCH_TIMEOUT_MS = 4000;
const FETCH_RETRIES = 1;
const CURL_CONNECT_TIMEOUT_SECONDS = 2;
const MIN_VALID_ICON_BYTES = 200;
const FAVICONS_SUBDIR = 'favicons';
const FAILED_RETRY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const GOOGLE_S2_PLACEHOLDER_SIGNATURES = new Set(['726:b8a0bf372c762e966cc99ede8682bc71']);
const CANDIDATE_FETCH_CONCURRENCY = 8;
const execFileAsync = promisify(execFile);
const CURL_TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bookmarks-favicon-'));

export type FaviconSource = 'direct' | 'html-link' | 'apple-touch' | 'manifest' | 'browserconfig' | 'msapplication' | 'og-image' | 'duckduckgo' | 'google-s2';

type CandidateReference = {
  url: string;
  source: FaviconSource;
  declaredSize: number | null;
  mimeHint: string | null;
};

type DetectedDimensions = {
  width: number;
  height: number;
};

type ResolvedCandidate = {
  buffer: Buffer;
  bytes: number;
  mimeType: string | null;
  score: number;
  size: number;
  source: FaviconSource;
  url: string;
};

type DomainCacheRow = {
  domain: string;
  favicon_path: string | null;
  source: FaviconSource | null;
  fetched_at: string;
  failed_at: string | null;
};

type BookmarkFaviconState = Pick<BookmarkRow, 'id' | 'url'> & {
  favicon_failed_at: string | null;
  favicon_path: string | null;
};

export type FaviconBinaryResult = {
  buffer: Buffer;
  mimeType: string | null;
  source: FaviconSource;
};

type CurlResponse = {
  body: Buffer;
  contentType: string | null;
  ok: boolean;
  status: number;
  url: string;
};

export type RefreshBookmarkFaviconDetailedResult =
  | {
      status: 'success';
      relativePath: string;
      source: FaviconSource;
      usedDomainCache: boolean;
    }
  | {
      status: 'failed' | 'skipped-recent-failure' | 'skipped-domain-failure';
      relativePath: null;
      source: null;
      usedDomainCache: false;
    };

function mimeFromExtension(ext: string): string {
  switch (ext) {
    case '.ico':
      return 'image/x-icon';
    case '.svg':
      return 'image/svg+xml';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.gif':
      return 'image/gif';
    case '.webp':
      return 'image/webp';
    case '.png':
    default:
      return 'image/png';
  }
}

function normalizeMimeType(value: string | null): string | null {
  if (!value) return null;
  return value.split(';')[0]?.trim().toLowerCase() ?? null;
}

function inferExtensionFromMime(mimeType: string | null): string {
  const normalized = normalizeMimeType(mimeType);
  if (!normalized) return '.png';
  if (normalized.includes('svg')) return '.svg';
  if (normalized.includes('jpeg') || normalized.includes('jpg')) return '.jpg';
  if (normalized.includes('gif')) return '.gif';
  if (normalized.includes('webp')) return '.webp';
  if (normalized.includes('x-icon') || normalized.includes('vnd.microsoft.icon')) return '.ico';
  if (normalized.includes('png')) return '.png';
  return '.png';
}

function inferExtensionFromUrl(rawUrl: string): string | null {
  try {
    const pathname = new URL(rawUrl).pathname.toLowerCase();
    if (pathname.endsWith('.svg')) return '.svg';
    if (pathname.endsWith('.png')) return '.png';
    if (pathname.endsWith('.ico')) return '.ico';
    if (pathname.endsWith('.jpg') || pathname.endsWith('.jpeg')) return '.jpg';
    if (pathname.endsWith('.gif')) return '.gif';
    if (pathname.endsWith('.webp')) return '.webp';
    return null;
  } catch {
    return null;
  }
}

function inferExtension(mimeType: string | null, rawUrl: string): string {
  const byMime = inferExtensionFromMime(mimeType);
  if (byMime !== '.png' || normalizeMimeType(mimeType)?.includes('png')) return byMime;
  return inferExtensionFromUrl(rawUrl) ?? byMime;
}

function parseSqliteDate(value: string | null): number | null {
  if (!value) return null;
  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  const withZone = /[zZ]|[+-]\d\d:?\d\d$/.test(normalized) ? normalized : `${normalized}Z`;
  const timestamp = Date.parse(withZone);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function isRecentFaviconFailure(value: string | null): boolean {
  const timestamp = parseSqliteDate(value);
  if (!timestamp) return false;
  return Date.now() - timestamp < FAILED_RETRY_WINDOW_MS;
}

function ensureFaviconsDir(): string {
  const dir = resolveDataPath(FAVICONS_SUBDIR);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function removeStemFiles(stem: string) {
  const dir = ensureFaviconsDir();
  for (const entry of fs.readdirSync(dir)) {
    if (!entry.startsWith(`${stem}.`)) continue;
    fs.rmSync(path.resolve(dir, entry), { force: true });
  }
}

function writeFaviconFile(stem: string, buffer: Buffer, mimeType: string | null, sourceUrl: string): string {
  const dir = ensureFaviconsDir();
  removeStemFiles(stem);
  const ext = inferExtension(mimeType, sourceUrl);
  const fileName = `${stem}${ext}`;
  const filePath = path.resolve(dir, fileName);
  fs.writeFileSync(filePath, buffer);
  return `${FAVICONS_SUBDIR}/${fileName}`;
}

function saveBookmarkFaviconFile(bookmarkId: number, buffer: Buffer, mimeType: string | null, sourceUrl: string): string {
  return writeFaviconFile(String(bookmarkId), buffer, mimeType, sourceUrl);
}

function domainCacheStem(domain: string): string {
  const hash = crypto.createHash('md5').update(domain).digest('hex').slice(0, 16);
  return `domain-${hash}`;
}

function saveDomainCacheFaviconFile(domain: string, buffer: Buffer, mimeType: string | null, sourceUrl: string): string {
  return writeFaviconFile(domainCacheStem(domain), buffer, mimeType, sourceUrl);
}

export function readFaviconFile(relativePath: string): { buffer: Buffer; mimeType: string } | null {
  const fullPath = resolveDataPath(relativePath);
  if (!fs.existsSync(fullPath)) return null;
  const ext = path.extname(fullPath).toLowerCase();
  const mimeType = mimeFromExtension(ext);
  const buffer = fs.readFileSync(fullPath);
  if (!buffer.length) return null;
  return { buffer, mimeType };
}

function copyCacheFileToBookmark(bookmarkId: number, cacheRelativePath: string, source: FaviconSource): string | null {
  const cacheFile = readFaviconFile(cacheRelativePath);
  if (!cacheFile) return null;
  const relativePath = saveBookmarkFaviconFile(bookmarkId, cacheFile.buffer, cacheFile.mimeType, `https://${source}.cache.local/`);
  return relativePath;
}

async function fetchWithTimeout(url: string, init: { headers?: Record<string, string> } = {}, timeoutMs = FETCH_TIMEOUT_MS): Promise<CurlResponse> {
  const bodyPath = path.join(CURL_TEMP_DIR, `${crypto.randomUUID()}.bin`);
  const args = [
    '-sSL',
    '--connect-timeout',
    String(CURL_CONNECT_TIMEOUT_SECONDS),
    '--max-time',
    String(Math.max(1, Math.ceil(timeoutMs / 1000))),
    '-A',
    USER_AGENT,
    '-o',
    bodyPath,
    '-w',
    '%{http_code}\n%{content_type}\n%{url_effective}',
  ];

  for (const [key, value] of Object.entries(init.headers ?? {})) {
    args.push('-H', `${key}: ${value}`);
  }

  args.push(url);

  try {
    const { stdout } = await execFileAsync('curl', args, { encoding: 'utf8' });
    const [statusLine = '0', contentTypeLine = '', urlLine = url] = stdout.trim().split('\n');
    const body = fs.existsSync(bodyPath) ? fs.readFileSync(bodyPath) : Buffer.alloc(0);
    const status = Number(statusLine);
    return {
      body,
      contentType: normalizeMimeType(contentTypeLine || null),
      ok: status >= 200 && status < 300,
      status,
      url: urlLine || url,
    };
  } finally {
    fs.rmSync(bodyPath, { force: true });
  }
}

async function fetchWithRetry(url: string, init: { headers?: Record<string, string> } = {}, timeoutMs = FETCH_TIMEOUT_MS, retries = FETCH_RETRIES) {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fetchWithTimeout(url, init, timeoutMs);
    } catch (error) {
      lastError = error;
      if (attempt >= retries) break;
      await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
    }
  }
  throw lastError ?? new Error(`fetch failed: ${url}`);
}

export async function fetchPageWithFaviconClient(
  url: string,
  init: { headers?: Record<string, string> } = {},
  timeoutMs = FETCH_TIMEOUT_MS,
) {
  return fetchWithRetry(url, init, timeoutMs, FETCH_RETRIES);
}

function extractDomain(pageUrl: string): string | null {
  try {
    return new URL(pageUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function resolveUrl(baseUrl: string, rawHref: string | null | undefined): string | null {
  const trimmed = rawHref?.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) return null;
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (!['http:', 'https:'].includes(resolved.protocol)) return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function parseAttributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {};
  const attrRegex = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tag)) !== null) {
    const key = match[1]?.toLowerCase();
    if (!key) continue;
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    result[key] = value;
  }
  return result;
}

function parseSizesValue(rawValue: string | null | undefined): number | null {
  if (!rawValue) return null;
  const trimmed = rawValue.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed === 'any') return 512;

  let maxSize = 0;
  for (const part of trimmed.split(/\s+/)) {
    const match = part.match(/(\d+)x(\d+)/i);
    if (!match) continue;
    const width = Number(match[1]);
    const height = Number(match[2]);
    if (!Number.isFinite(width) || !Number.isFinite(height)) continue;
    maxSize = Math.max(maxSize, Math.min(width, height));
  }

  return maxSize > 0 ? maxSize : null;
}

function sourceScore(source: FaviconSource): number {
  switch (source) {
    case 'manifest':
      return 20;
    case 'browserconfig':
      return 18;
    case 'msapplication':
      return 16;
    case 'apple-touch':
      return 15;
    case 'html-link':
      return 10;
    case 'direct':
      return 8;
    case 'og-image':
      return 6;
    case 'duckduckgo':
      return 3;
    case 'google-s2':
    default:
      return 0;
  }
}

function formatScore(format: string): number {
  switch (format) {
    case 'svg':
      return 30;
    case 'png':
      return 20;
    case 'ico':
      return 10;
    case 'jpg':
    case 'jpeg':
      return 5;
    default:
      return 0;
  }
}

function sizeScore(size: number): number {
  if (size >= 512) return 100;
  if (size >= 192) return 70;
  if (size >= 64) return 40;
  if (size >= 32) return 20;
  return 10;
}

function preliminaryCandidateScore(candidate: CandidateReference): number {
  return sizeScore(candidate.declaredSize ?? 32) + formatScore(inferExtension(candidate.mimeHint, candidate.url).slice(1)) + sourceScore(candidate.source);
}

function mergeCandidate(candidateMap: Map<string, CandidateReference>, candidate: CandidateReference) {
  const existing = candidateMap.get(candidate.url);
  if (!existing || preliminaryCandidateScore(candidate) > preliminaryCandidateScore(existing)) {
    candidateMap.set(candidate.url, candidate);
  }
}

function parseHtmlCandidates(html: string, baseUrl: string): { candidates: CandidateReference[]; manifests: string[]; browserConfigs: string[] } {
  const candidateMap = new Map<string, CandidateReference>();
  const manifests = new Set<string>();
  const browserConfigs = new Set<string>();

  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const attrs = parseAttributes(tag);
    const href = attrs.href;
    const rel = attrs.rel?.toLowerCase() ?? '';
    const relTokens = rel.split(/\s+/).filter(Boolean);
    const resolvedUrl = resolveUrl(baseUrl, href);
    if (!resolvedUrl) continue;

    if (relTokens.includes('manifest')) {
      manifests.add(resolvedUrl);
      continue;
    }

    const declaredSize = parseSizesValue(attrs.sizes);
    const mimeHint = normalizeMimeType(attrs.type ?? null);
    const isAppleTouch = rel.includes('apple-touch-icon');
    const isIcon = rel.includes('icon') || rel.includes('mask-icon');
    if (!isIcon && !isAppleTouch) continue;

    mergeCandidate(candidateMap, {
      url: resolvedUrl,
      source: isAppleTouch ? 'apple-touch' : 'html-link',
      declaredSize,
      mimeHint,
    });
  }

  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = parseAttributes(match[0]);
    const property = attrs.property?.toLowerCase() ?? '';
    const name = attrs.name?.toLowerCase() ?? '';
    const content = attrs.content;

    if (name === 'msapplication-config') {
      const resolvedUrl = resolveUrl(baseUrl, content);
      if (resolvedUrl) browserConfigs.add(resolvedUrl);
      continue;
    }

    if (name === 'msapplication-tileimage') {
      const resolvedUrl = resolveUrl(baseUrl, content);
      if (!resolvedUrl) continue;
      mergeCandidate(candidateMap, {
        url: resolvedUrl,
        source: 'msapplication',
        declaredSize: 150,
        mimeHint: null,
      });
      continue;
    }

    if (![property, name].includes('og:image') && ![property, name].includes('twitter:image')) continue;
    const resolvedUrl = resolveUrl(baseUrl, content);
    if (!resolvedUrl) continue;

    mergeCandidate(candidateMap, {
      url: resolvedUrl,
      source: 'og-image',
      declaredSize: null,
      mimeHint: null,
    });
  }

  return { candidates: [...candidateMap.values()], manifests: [...manifests], browserConfigs: [...browserConfigs] };
}

function defaultManifestUrls(pageUrl: string, domain: string): string[] {
  const urls = new Set<string>();
  for (const origin of rootOrigins(pageUrl, domain)) {
    urls.add(`${origin}/site.webmanifest`);
    urls.add(`${origin}/manifest.webmanifest`);
    urls.add(`${origin}/manifest.json`);
  }
  return [...urls];
}

function defaultBrowserConfigUrls(pageUrl: string, domain: string): string[] {
  const urls = new Set<string>();
  for (const origin of rootOrigins(pageUrl, domain)) {
    urls.add(`${origin}/browserconfig.xml`);
  }
  return [...urls];
}

async function tryHtmlParse(pageUrl: string): Promise<CandidateReference[]> {
  try {
    const response = await fetchWithRetry(
      pageUrl,
      {
        headers: {
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
      },
      FETCH_TIMEOUT_MS,
      FETCH_RETRIES,
    );
    if (!response.ok) return [];
    const contentType = response.contentType ?? '';
    if (!contentType.includes('html')) return [];
    const html = response.body.toString('utf8');
    const baseUrl = response.url || pageUrl;
    const domain = extractDomain(baseUrl) ?? extractDomain(pageUrl);
    const { candidates, manifests, browserConfigs } = parseHtmlCandidates(html, baseUrl);
    const manifestUrls = domain && manifests.length === 0 ? [...manifests, ...defaultManifestUrls(baseUrl, domain)] : manifests;
    const browserConfigUrls = domain && browserConfigs.length === 0 ? [...browserConfigs, ...defaultBrowserConfigUrls(baseUrl, domain)] : browserConfigs;
    const manifestCandidates = await Promise.all(manifestUrls.map((manifestUrl) => fetchManifestCandidates(manifestUrl)));
    const browserConfigCandidates = await Promise.all(browserConfigUrls.map((configUrl) => fetchBrowserConfigCandidates(configUrl)));
    const candidateMap = new Map<string, CandidateReference>();
    for (const candidate of [...candidates, ...manifestCandidates.flat(), ...browserConfigCandidates.flat()]) {
      mergeCandidate(candidateMap, candidate);
    }
    return [...candidateMap.values()];
  } catch {
    return [];
  }
}

async function fetchManifestCandidates(manifestUrl: string): Promise<CandidateReference[]> {
  try {
    const response = await fetchWithRetry(
      manifestUrl,
      {
        headers: {
          Accept: 'application/manifest+json,application/json,text/plain,*/*;q=0.8',
        },
      },
      FETCH_TIMEOUT_MS,
      FETCH_RETRIES,
    );
    if (!response.ok) return [];
    const raw = response.body.toString('utf8');
    const parsed = JSON.parse(raw) as { icons?: Array<{ src?: string; sizes?: string; type?: string }> };
    if (!Array.isArray(parsed.icons)) return [];
    const candidateMap = new Map<string, CandidateReference>();
    for (const icon of parsed.icons) {
      const resolvedUrl = resolveUrl(response.url || manifestUrl, icon.src);
      if (!resolvedUrl) continue;
      mergeCandidate(candidateMap, {
        url: resolvedUrl,
        source: 'manifest',
        declaredSize: parseSizesValue(icon.sizes),
        mimeHint: normalizeMimeType(icon.type ?? null),
      });
    }
    return [...candidateMap.values()];
  } catch {
    return [];
  }
}

async function fetchBrowserConfigCandidates(browserConfigUrl: string): Promise<CandidateReference[]> {
  try {
    const response = await fetchWithRetry(
      browserConfigUrl,
      {
        headers: {
          Accept: 'application/xml,text/xml;q=0.9,*/*;q=0.8',
        },
      },
      FETCH_TIMEOUT_MS,
      FETCH_RETRIES,
    );
    if (!response.ok) return [];
    const raw = response.body.toString('utf8');
    const candidateMap = new Map<string, CandidateReference>();
    for (const match of raw.matchAll(/<square(?:70x70|150x150|310x310)logo\s+src=["']([^"']+)["']/gi)) {
      const resolvedUrl = resolveUrl(response.url || browserConfigUrl, match[1]);
      if (!resolvedUrl) continue;
      const sizeMatch = match[0].match(/square(70x70|150x150|310x310)logo/i);
      const declaredSize = sizeMatch ? Number(sizeMatch[1].split('x')[0]) : null;
      mergeCandidate(candidateMap, {
        url: resolvedUrl,
        source: 'browserconfig',
        declaredSize,
        mimeHint: null,
      });
    }
    return [...candidateMap.values()];
  } catch {
    return [];
  }
}

function rootOrigins(pageUrl: string, domain: string): string[] {
  const origins = new Set<string>();
  try {
    const parsed = new URL(pageUrl);
    origins.add(`${parsed.protocol}//${domain}`);
  } catch {
    // ignore invalid url
  }
  origins.add(`https://${domain}`);
  origins.add(`http://${domain}`);
  return [...origins];
}

function tryRootProbes(pageUrl: string, domain: string): CandidateReference[] {
  const candidates: CandidateReference[] = [];
  for (const origin of rootOrigins(pageUrl, domain)) {
    candidates.push(
      { url: `${origin}/favicon.ico`, source: 'direct', declaredSize: 32, mimeHint: 'image/x-icon' },
      { url: `${origin}/favicon.png`, source: 'direct', declaredSize: 64, mimeHint: 'image/png' },
      { url: `${origin}/icon.png`, source: 'direct', declaredSize: 64, mimeHint: 'image/png' },
      { url: `${origin}/android-chrome-192x192.png`, source: 'manifest', declaredSize: 192, mimeHint: 'image/png' },
      { url: `${origin}/android-chrome-512x512.png`, source: 'manifest', declaredSize: 512, mimeHint: 'image/png' },
      { url: `${origin}/mstile-150x150.png`, source: 'msapplication', declaredSize: 150, mimeHint: 'image/png' },
      { url: `${origin}/apple-touch-icon.png`, source: 'apple-touch', declaredSize: 180, mimeHint: 'image/png' },
      {
        url: `${origin}/apple-touch-icon-precomposed.png`,
        source: 'apple-touch',
        declaredSize: 180,
        mimeHint: 'image/png',
      },
      {
        url: `${origin}/apple-touch-icon-180x180.png`,
        source: 'apple-touch',
        declaredSize: 180,
        mimeHint: 'image/png',
      },
    );
  }
  return candidates;
}

function tryDuckDuckGo(domain: string): CandidateReference[] {
  return [
    {
      url: `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`,
      source: 'duckduckgo',
      declaredSize: 64,
      mimeHint: 'image/x-icon',
    },
  ];
}

function tryGoogleS2(domain: string): CandidateReference[] {
  return [
    {
      url: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
      source: 'google-s2',
      declaredSize: 128,
      mimeHint: 'image/png',
    },
  ];
}

function detectPngDimensions(buffer: Buffer): DetectedDimensions | null {
  const signature = '89504e470d0a1a0a';
  if (buffer.length < 24 || buffer.subarray(0, 8).toString('hex') !== signature) return null;
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function detectGifDimensions(buffer: Buffer): DetectedDimensions | null {
  if (buffer.length < 10) return null;
  const header = buffer.subarray(0, 6).toString('ascii');
  if (!header.startsWith('GIF')) return null;
  return {
    width: buffer.readUInt16LE(6),
    height: buffer.readUInt16LE(8),
  };
}

function detectJpegDimensions(buffer: Buffer): DetectedDimensions | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9) continue;
    if (offset + 2 > buffer.length) break;
    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) break;
    const isSofMarker =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSofMarker && offset + 7 < buffer.length) {
      return {
        width: buffer.readUInt16BE(offset + 5),
        height: buffer.readUInt16BE(offset + 3),
      };
    }
    offset += segmentLength;
  }
  return null;
}

function detectIcoDimensions(buffer: Buffer): DetectedDimensions | null {
  if (buffer.length < 6) return null;
  const reserved = buffer.readUInt16LE(0);
  const type = buffer.readUInt16LE(2);
  const count = buffer.readUInt16LE(4);
  if (reserved !== 0 || type !== 1 || count < 1 || buffer.length < 6 + count * 16) return null;

  let maxSize = 0;
  for (let index = 0; index < count; index += 1) {
    const offset = 6 + index * 16;
    const width = buffer[offset] === 0 ? 256 : buffer[offset];
    const height = buffer[offset + 1] === 0 ? 256 : buffer[offset + 1];
    maxSize = Math.max(maxSize, Math.min(width, height));
  }

  return maxSize > 0 ? { width: maxSize, height: maxSize } : null;
}

function detectSvgDimensions(buffer: Buffer): DetectedDimensions | null {
  const snippet = buffer.toString('utf8', 0, Math.min(buffer.length, 4096));
  if (!snippet.includes('<svg')) return null;

  const widthMatch = snippet.match(/\bwidth=["']([0-9.]+)(?:px)?["']/i);
  const heightMatch = snippet.match(/\bheight=["']([0-9.]+)(?:px)?["']/i);
  if (widthMatch && heightMatch) {
    return {
      width: Math.round(Number(widthMatch[1])),
      height: Math.round(Number(heightMatch[1])),
    };
  }

  const viewBoxMatch = snippet.match(/\bviewBox=["']\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)\s*["']/i);
  if (viewBoxMatch) {
    return {
      width: Math.round(Number(viewBoxMatch[3])),
      height: Math.round(Number(viewBoxMatch[4])),
    };
  }

  return { width: 512, height: 512 };
}

function detectDimensions(buffer: Buffer, format: string): DetectedDimensions | null {
  switch (format) {
    case 'png':
      return detectPngDimensions(buffer);
    case 'gif':
      return detectGifDimensions(buffer);
    case 'jpg':
    case 'jpeg':
      return detectJpegDimensions(buffer);
    case 'ico':
      return detectIcoDimensions(buffer);
    case 'svg':
      return detectSvgDimensions(buffer);
    default:
      return null;
  }
}

function detectFormat(mimeType: string | null, rawUrl: string): string {
  const normalized = normalizeMimeType(mimeType);
  if (normalized?.includes('svg')) return 'svg';
  if (normalized?.includes('png')) return 'png';
  if (normalized?.includes('x-icon') || normalized?.includes('vnd.microsoft.icon')) return 'ico';
  if (normalized?.includes('jpeg') || normalized?.includes('jpg')) return 'jpg';
  if (normalized?.includes('gif')) return 'gif';
  if (normalized?.includes('webp')) return 'webp';
  const ext = inferExtensionFromUrl(rawUrl);
  return ext ? ext.slice(1) : 'unknown';
}

function candidateEffectiveSize(dimensions: DetectedDimensions | null, declaredSize: number | null, format: string): number {
  if (dimensions) return Math.max(1, Math.min(dimensions.width, dimensions.height));
  if (declaredSize) return declaredSize;
  if (format === 'svg') return 512;
  return 32;
}

function isLikelyPlaceholder(buffer: Buffer, source: FaviconSource): boolean {
  if (source !== 'google-s2') return false;
  const md5 = crypto.createHash('md5').update(buffer).digest('hex');
  return GOOGLE_S2_PLACEHOLDER_SIGNATURES.has(`${buffer.length}:${md5}`);
}

function aspectRatioPenalty(dimensions: DetectedDimensions | null, source: FaviconSource): number {
  if (!dimensions) return 0;
  const longEdge = Math.max(dimensions.width, dimensions.height);
  const shortEdge = Math.max(1, Math.min(dimensions.width, dimensions.height));
  const ratio = longEdge / shortEdge;
  if (ratio <= 1.15) return 0;
  if (source === 'og-image' && ratio >= 1.4) return 90;
  if (ratio >= 1.6) return 40;
  return 15;
}

function scoreCandidate(size: number, format: string, source: FaviconSource, dimensions: DetectedDimensions | null): number {
  return sizeScore(size) + formatScore(format) + sourceScore(source) - aspectRatioPenalty(dimensions, source);
}

async function resolveCandidate(candidate: CandidateReference): Promise<ResolvedCandidate | null> {
  try {
    const response = await fetchWithRetry(candidate.url, {}, FETCH_TIMEOUT_MS, FETCH_RETRIES);
    const mimeType = response.contentType;
    const resolvedUrl = response.url || candidate.url;
    const hintMimeType = mimeType === 'application/octet-stream' ? candidate.mimeHint : mimeType;
    const isImageLike = mimeType?.startsWith('image/') || mimeType === 'application/octet-stream';
    if (!response.ok && !isImageLike) return null;
    if (mimeType && mimeType !== 'application/octet-stream' && !mimeType.startsWith('image/')) return null;

    const buffer = response.body;
    if (buffer.length < MIN_VALID_ICON_BYTES) return null;
    if (isLikelyPlaceholder(buffer, candidate.source)) return null;

    const format = detectFormat(hintMimeType, resolvedUrl);
    const dimensions = detectDimensions(buffer, format);
    const size = candidateEffectiveSize(dimensions, candidate.declaredSize, format);

    return {
      buffer,
      bytes: buffer.length,
      mimeType,
      score: scoreCandidate(size, format, candidate.source, dimensions),
      size,
      source: candidate.source,
      url: resolvedUrl,
    };
  } catch {
    return null;
  }
}

async function mapWithConcurrency<T, R>(items: T[], concurrency: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const current = cursor;
      cursor += 1;
      results[current] = await mapper(items[current]);
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

function sortCandidates(candidates: ResolvedCandidate[]): ResolvedCandidate[] {
  return [...candidates].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    if (right.size !== left.size) return right.size - left.size;
    if (right.bytes !== left.bytes) return right.bytes - left.bytes;
    return left.url.localeCompare(right.url);
  });
}

async function fetchBestCandidate(pageUrl: string): Promise<ResolvedCandidate | null> {
  const domain = extractDomain(pageUrl);
  if (!domain) return null;

  const candidateMap = new Map<string, CandidateReference>();
  for (const candidate of await tryHtmlParse(pageUrl)) {
    mergeCandidate(candidateMap, candidate);
  }
  for (const candidate of tryRootProbes(pageUrl, domain)) {
    mergeCandidate(candidateMap, candidate);
  }
  for (const candidate of tryDuckDuckGo(domain)) {
    mergeCandidate(candidateMap, candidate);
  }
  for (const candidate of tryGoogleS2(domain)) {
    mergeCandidate(candidateMap, candidate);
  }

  const resolved = (await mapWithConcurrency([...candidateMap.values()], CANDIDATE_FETCH_CONCURRENCY, resolveCandidate)).filter(
    (candidate): candidate is ResolvedCandidate => Boolean(candidate),
  );

  return sortCandidates(resolved)[0] ?? null;
}

export async function fetchBestFaviconBinary(pageUrl: string): Promise<FaviconBinaryResult | null> {
  const best = await fetchBestCandidate(pageUrl);
  if (!best) return null;
  return {
    buffer: best.buffer,
    mimeType: best.mimeType,
    source: best.source,
  };
}

function getBookmarkFaviconState(bookmarkId: number): BookmarkFaviconState | null {
  const db = getDb();
  return (
    (db
      .prepare('SELECT id, url, favicon_path, favicon_failed_at FROM bookmarks WHERE id = ? LIMIT 1')
      .get(bookmarkId) as BookmarkFaviconState | undefined) ?? null
  );
}

function getDomainCache(domain: string): DomainCacheRow | null {
  const db = getDb();
  return (
    (db
      .prepare('SELECT domain, favicon_path, source, fetched_at, failed_at FROM favicon_domain_cache WHERE domain = ? LIMIT 1')
      .get(domain) as DomainCacheRow | undefined) ?? null
  );
}

function clearDomainCache(domain: string) {
  const db = getDb();
  db.prepare('DELETE FROM favicon_domain_cache WHERE domain = ?').run(domain);
}

function upsertDomainCacheSuccess(domain: string, faviconPath: string, source: FaviconSource) {
  const db = getDb();
  db.prepare(`
    INSERT INTO favicon_domain_cache (domain, favicon_path, source, fetched_at, failed_at)
    VALUES (?, ?, ?, datetime('now'), NULL)
    ON CONFLICT(domain) DO UPDATE SET
      favicon_path = excluded.favicon_path,
      source = excluded.source,
      fetched_at = excluded.fetched_at,
      failed_at = NULL
  `).run(domain, faviconPath, source);
}

function upsertDomainCacheFailure(domain: string) {
  const db = getDb();
  db.prepare(`
    INSERT INTO favicon_domain_cache (domain, favicon_path, source, fetched_at, failed_at)
    VALUES (?, NULL, NULL, datetime('now'), datetime('now'))
    ON CONFLICT(domain) DO UPDATE SET
      favicon_path = NULL,
      source = NULL,
      fetched_at = excluded.fetched_at,
      failed_at = excluded.failed_at
  `).run(domain);
}

function persistBookmarkSuccess(bookmarkId: number, faviconPath: string, source: FaviconSource) {
  const db = getDb();
  db.prepare(
    `UPDATE bookmarks
      SET favicon_path = ?,
          favicon_failed_at = NULL,
          favicon_source = ?,
          updated_at = datetime('now')
      WHERE id = ?`,
  ).run(faviconPath, source, bookmarkId);
}

function persistBookmarkFailure(bookmarkId: number) {
  removeStemFiles(String(bookmarkId));
  const db = getDb();
  db.prepare(
    `UPDATE bookmarks
      SET favicon_path = NULL,
          favicon_failed_at = datetime('now'),
          favicon_source = NULL,
          updated_at = datetime('now')
      WHERE id = ?`,
  ).run(bookmarkId);
}

export async function refreshBookmarkFaviconDetailed(
  input: Pick<BookmarkRow, 'id' | 'url'>,
  options: { force?: boolean } = {},
): Promise<RefreshBookmarkFaviconDetailedResult> {
  const current = getBookmarkFaviconState(input.id);
  if (!current) {
    return { status: 'failed', relativePath: null, source: null, usedDomainCache: false };
  }

  if (!options.force && isRecentFaviconFailure(current.favicon_failed_at)) {
    return { status: 'skipped-recent-failure', relativePath: null, source: null, usedDomainCache: false };
  }

  const domain = extractDomain(current.url);
  if (!domain) {
    persistBookmarkFailure(current.id);
    return { status: 'failed', relativePath: null, source: null, usedDomainCache: false };
  }

  const cache = getDomainCache(domain);
  if (cache?.favicon_path) {
    const copiedPath = copyCacheFileToBookmark(current.id, cache.favicon_path, cache.source ?? 'direct');
    if (copiedPath) {
      const source = cache.source ?? 'direct';
      persistBookmarkSuccess(current.id, copiedPath, source);
      return { status: 'success', relativePath: copiedPath, source, usedDomainCache: true };
    }
    clearDomainCache(domain);
  }

  if (!options.force && isRecentFaviconFailure(cache?.failed_at ?? null)) {
    persistBookmarkFailure(current.id);
    return { status: 'skipped-domain-failure', relativePath: null, source: null, usedDomainCache: false };
  }

  const best = await fetchBestCandidate(current.url);
  if (!best) {
    upsertDomainCacheFailure(domain);
    persistBookmarkFailure(current.id);
    return { status: 'failed', relativePath: null, source: null, usedDomainCache: false };
  }

  const domainCachePath = saveDomainCacheFaviconFile(domain, best.buffer, best.mimeType, best.url);
  const bookmarkPath = saveBookmarkFaviconFile(current.id, best.buffer, best.mimeType, best.url);
  upsertDomainCacheSuccess(domain, domainCachePath, best.source);
  persistBookmarkSuccess(current.id, bookmarkPath, best.source);
  return { status: 'success', relativePath: bookmarkPath, source: best.source, usedDomainCache: false };
}

export async function refreshBookmarkFavicon(
  input: Pick<BookmarkRow, 'id' | 'url'>,
  options: { force?: boolean } = {},
): Promise<string | null> {
  const result = await refreshBookmarkFaviconDetailed(input, options);
  return result.status === 'success' ? result.relativePath : null;
}
