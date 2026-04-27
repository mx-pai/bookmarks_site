const RESERVED_SOCIAL_PATHS = new Set(['home', 'explore', 'i', 'intent', 'search', 'share', 'notifications', 'messages']);

export const BLOGGER_COLLECTION_NAME = '博主';
export const BLOGGER_COLLECTION_ICON = '🧑‍💻';
export const BLOCKED_HOSTS = new Set([
  'github.com',
  'docs.github.com',
  'developer.mozilla.org',
  'vercel.com',
  'www.vercel.com',
  'figma.com',
  'www.figma.com',
  'react.dev',
  'vite.dev',
  'nodejs.org',
  'openai.com',
  'www.openai.com',
  'linear.app',
  'www.linear.app',
  'notion.so',
  'www.notion.so',
  'www.notion.so',
]);
export const BLOCKED_KEYWORDS = /(docs?|documentation|developer|api|reference|pricing|download|product|platform|cloud|console|official|publisher|journals?|forum|navigation|官网|文档|帮助中心|工具|组件库|导航|论坛|资源站|资源网)/i;
export const BLOGGER_HINT_KEYWORDS = /(blog|博客|notes|笔记|newsletter|essays|writing|journal|thoughts|portfolio|作品集|个人网站|独立开发|创作者|作者|substack)/i;
export const PERSONAL_TITLE_PATTERN = /([A-Z][\w.-]+(?:\s+[A-Z][\w.-]+){0,2}'s\s+(?:blog|notes|newsletter|portfolio)|[\u4e00-\u9fa5]{2,8}的(?:博客|个人网站|官方网站))/i;
export const ROOTISH_PATH_PATTERN = /^\/(?:|blog\/?|notes\/?|writing\/?|journal\/?|archive\/?|archives\/?|newsletter\/?|about\/?|home\/?|index\.html?)$/i;
export const FEED_SUFFIX_PATTERN = /\/(?:feed|rss|rss\.xml|atom\.xml|feed\.xml|index\.xml)$/i;

export type BloggerClassificationInput = {
  description?: string | null;
  title?: string | null;
  url: string;
};

export type BloggerClassificationOptions = {
  explicitCanonicalUrls?: Set<string>;
  explicitHosts?: Set<string>;
};

export function normalizeUrl(input: string): string {
  const url = new URL(input);
  url.hash = '';
  if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) {
    url.port = '';
  }
  if (url.pathname !== '/') {
    url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  }
  return url.toString();
}

export function canonicalizeSourceUrl(input: string): string {
  const url = new URL(input);
  if (FEED_SUFFIX_PATTERN.test(url.pathname)) {
    url.pathname = url.pathname.replace(FEED_SUFFIX_PATTERN, '/') || '/';
    url.search = '';
  }
  if (url.pathname === '') url.pathname = '/';
  return normalizeUrl(url.toString());
}

export function isRootishPath(pathname: string): boolean {
  return ROOTISH_PATH_PATTERN.test(pathname);
}

export function isFeedLikeUrl(input: string): boolean {
  try {
    const url = new URL(input);
    return FEED_SUFFIX_PATTERN.test(url.pathname);
  } catch {
    return false;
  }
}

function isExplicitHistorySource(url: string, explicitCanonicalUrls: Set<string>, explicitHosts: Set<string>): boolean {
  const normalized = normalizeUrl(url);
  if (explicitCanonicalUrls.has(normalized)) return true;
  const host = new URL(normalized).hostname.toLowerCase();
  return explicitHosts.has(host) && isRootishPath(new URL(normalized).pathname);
}

export function isKnownCreatorProfile(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  const pathname = url.pathname;

  if ((host === 'youtube.com' || host === 'www.youtube.com') && /^\/(?:@[^/]+|c\/[^/]+|channel\/[^/]+|user\/[^/]+)\/?$/i.test(pathname)) {
    return 'YouTube 创作者主页路径';
  }
  if (host === 'space.bilibili.com' && /^\/\d+\/?$/i.test(pathname)) {
    return 'Bilibili UP 主页路径';
  }
  if ((host === 'x.com' || host === 'twitter.com' || host === 'www.x.com' || host === 'www.twitter.com') && /^\/[^/]+\/?$/i.test(pathname)) {
    const handle = pathname.replace(/^\//, '').replace(/\/$/, '').toLowerCase();
    if (!RESERVED_SOCIAL_PATHS.has(handle)) return '社交平台个人主页路径';
  }
  if ((host === 'medium.com' || host === 'www.medium.com') && /^\/@[^/]+\/?$/i.test(pathname)) {
    return 'Medium 作者主页路径';
  }
  if (host.endsWith('.substack.com') && isRootishPath(pathname)) {
    return 'Substack 作者主页';
  }
  if (host.includes('xiaohongshu.com') && pathname.includes('/user/profile/')) {
    return '小红书个人主页路径';
  }

  return null;
}

export function isLikelyPersonalHost(host: string): boolean {
  if (BLOCKED_HOSTS.has(host)) return false;
  if (host.startsWith('docs.') || host.startsWith('developer.') || host.startsWith('api.') || host.startsWith('support.')) return false;
  return true;
}

export function classifyBloggerLike(
  bookmark: BloggerClassificationInput,
  options: BloggerClassificationOptions = {},
): string | null {
  const explicitCanonicalUrls = options.explicitCanonicalUrls ?? new Set<string>();
  const explicitHosts = options.explicitHosts ?? new Set<string>();
  const normalized = normalizeUrl(bookmark.url);
  const parsed = new URL(normalized);
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;
  const titleText = `${bookmark.title ?? ''} ${bookmark.description ?? ''}`;

  if (isExplicitHistorySource(normalized, explicitCanonicalUrls, explicitHosts)) {
    return '历史 RSS / 独立博客源，对应个人主页或博客首页';
  }

  const creatorProfileReason = isKnownCreatorProfile(parsed);
  if (creatorProfileReason) return creatorProfileReason;

  if (!isLikelyPersonalHost(host)) return null;
  if (BLOCKED_KEYWORDS.test(titleText)) return null;
  if (!isRootishPath(pathname)) return null;

  const hasHostBlogCue = /(^|\.)(blog|notes|journal|writing)\./i.test(host);
  const hasTitleBlogCue = BLOGGER_HINT_KEYWORDS.test(titleText) || PERSONAL_TITLE_PATTERN.test(titleText);
  if (!hasHostBlogCue && !hasTitleBlogCue) {
    return null;
  }

  return hasHostBlogCue
    ? '域名使用 blog / notes 等博客子域，且 URL 为主页型路径'
    : '标题明确为个人博客、作者站点或作品集';
}
