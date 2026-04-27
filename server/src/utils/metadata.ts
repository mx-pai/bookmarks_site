import { BLOGGER_COLLECTION_NAME, BLOCKED_HOSTS, BLOCKED_KEYWORDS, classifyBloggerLike, isFeedLikeUrl } from './curation-rules';
import { fetchPageWithFaviconClient } from './favicon';
import { extractHtmlTitle } from './html';
import { safeUrlDomain } from './url';

const REQUEST_TIMEOUT_MS = 5000;

type ParsedPageMeta = {
  contentType: string;
  description: string | null;
  finalUrl: string;
  isXmlLike: boolean;
  title: string | null;
};

export type BookmarkPrefillSuggestion = {
  collectionName: string;
  defaultChecked: boolean;
  message: string;
  reason: string;
  type: 'blogger_collection';
};

export type BookmarkMetadataPrefill = {
  description: string | null;
  domain: string | null;
  fetchStatus: 'failed' | 'success';
  finalUrl: string;
  suggestion: BookmarkPrefillSuggestion | null;
  title: string | null;
  url: string;
  warning: string | null;
};

function cleanText(input: string | null | undefined): string | null {
  if (!input) return null;
  const text = decodeHtmlEntities(input)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text || null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function parseAttributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {};
  const attrRegex = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tag)) !== null) {
    const key = match[1]?.toLowerCase();
    if (!key) continue;
    result[key] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return result;
}

function extractMetaContent(html: string, key: string, attribute: 'name' | 'property'): string | null {
  const matcher = key.toLowerCase();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = parseAttributes(match[0]);
    if ((attrs[attribute]?.toLowerCase() ?? '') !== matcher) continue;
    return cleanText(attrs.content);
  }
  return null;
}

function extractXmlMeta(body: string): Pick<ParsedPageMeta, 'description' | 'isXmlLike' | 'title'> {
  const channelTitle = cleanText(body.match(/<channel>[\s\S]*?<title>([^<]+)<\/title>/i)?.[1] ?? null);
  const feedTitle = cleanText(body.match(/<feed\b[\s\S]*?<title[^>]*>([^<]+)<\/title>/i)?.[1] ?? null);
  const genericTitle = cleanText(body.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ?? null);
  const channelDescription = cleanText(body.match(/<channel>[\s\S]*?<description>([\s\S]*?)<\/description>/i)?.[1] ?? null);
  const atomSubtitle = cleanText(body.match(/<subtitle[^>]*>([\s\S]*?)<\/subtitle>/i)?.[1] ?? null);
  const genericDescription = cleanText(body.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] ?? null);

  return {
    description: channelDescription ?? atomSubtitle ?? genericDescription,
    isXmlLike: true,
    title: channelTitle ?? feedTitle ?? genericTitle,
  };
}

function extractHtmlMeta(html: string): Pick<ParsedPageMeta, 'description' | 'isXmlLike' | 'title'> {
  const ogTitle = extractMetaContent(html, 'og:title', 'property');
  const htmlTitle = cleanText(extractHtmlTitle(html));
  const ogDescription = extractMetaContent(html, 'og:description', 'property');
  const description = extractMetaContent(html, 'description', 'name');

  return {
    description: ogDescription ?? description,
    isXmlLike: false,
    title: ogTitle ?? htmlTitle,
  };
}

function buildSuggestion(meta: {
  description: string | null;
  finalUrl: string;
  isXmlLike: boolean;
  title: string | null;
  url: string;
}): BookmarkPrefillSuggestion | null {
  const domain = safeUrlDomain(meta.finalUrl) ?? safeUrlDomain(meta.url);
  const combinedText = `${meta.title ?? ''} ${meta.description ?? ''}`;
  if (domain && BLOCKED_HOSTS.has(domain)) return null;
  if (BLOCKED_KEYWORDS.test(combinedText)) return null;

  const isFeed = meta.isXmlLike || isFeedLikeUrl(meta.url) || isFeedLikeUrl(meta.finalUrl);
  if (isFeed) {
    return {
      collectionName: BLOGGER_COLLECTION_NAME,
      defaultChecked: false,
      message: '检测到这是一个 RSS / Feed 源，建议加入「博主」收藏夹。',
      reason: '检测到 RSS / Feed 链接',
      type: 'blogger_collection',
    };
  }

  const reason = classifyBloggerLike({
    description: meta.description,
    title: meta.title,
    url: meta.finalUrl || meta.url,
  });
  if (!reason) return null;

  return {
    collectionName: BLOGGER_COLLECTION_NAME,
    defaultChecked: false,
    message: '检测到这是一个个人博客 / 创作者主页，建议加入「博主」收藏夹。',
    reason,
    type: 'blogger_collection',
  };
}

async function fetchRawPageMeta(url: string): Promise<ParsedPageMeta> {
  const response = await fetchPageWithFaviconClient(
    url,
    {
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml,text/xml;q=0.9,*/*;q=0.8',
      },
    },
    REQUEST_TIMEOUT_MS,
  );

  if (!response.ok) {
    throw new Error(`request failed: ${response.status}`);
  }

  const finalUrl = response.url || url;
  const contentType = response.contentType ?? '';
  const isXmlLike = contentType.includes('xml');
  const isHtmlLike = contentType.includes('html') || contentType.includes('xhtml');
  if (!isXmlLike && !isHtmlLike) {
    throw new Error(`unsupported content-type: ${contentType || 'unknown'}`);
  }

  const body = response.body.toString('utf8');
  const parsed = isXmlLike ? extractXmlMeta(body) : extractHtmlMeta(body);

  return {
    contentType,
    description: parsed.description,
    finalUrl,
    isXmlLike: parsed.isXmlLike,
    title: parsed.title,
  };
}

export async function getBookmarkMetadataPrefill(url: string): Promise<BookmarkMetadataPrefill> {
  const fallbackFinalUrl = url;
  const fallbackDomain = safeUrlDomain(url);

  try {
    const meta = await fetchRawPageMeta(url);
    return {
      description: meta.description,
      domain: safeUrlDomain(meta.finalUrl) ?? fallbackDomain,
      fetchStatus: 'success',
      finalUrl: meta.finalUrl,
      suggestion: buildSuggestion({
        description: meta.description,
        finalUrl: meta.finalUrl,
        isXmlLike: meta.isXmlLike,
        title: meta.title,
        url,
      }),
      title: meta.title,
      url,
      warning: null,
    };
  } catch {
    return {
      description: null,
      domain: fallbackDomain,
      fetchStatus: 'failed',
      finalUrl: fallbackFinalUrl,
      suggestion: null,
      title: null,
      url,
      warning: '未能抓取页面信息，可继续手动填写并保存。',
    };
  }
}
