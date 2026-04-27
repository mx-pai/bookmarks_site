export type BookmarkStatus = 'ok' | 'protected' | 'bad' | 'dead' | 'invalid' | null;
export type SortMode = 'default' | 'domain' | 'availability' | 'created_desc' | 'updated_desc';
export type ViewMode = 'all' | 'trash';
export type ViewStyle = 'cards' | 'list' | 'compact';

export type Tag = {
  id: number;
  name: string;
  slug: string;
  color: string | null;
  emoji: string | null;
  parent_id: number | null;
  description: string | null;
  created_at: string;
  bookmark_count: number;
};

export type Collection = {
  id: number;
  name: string;
  description: string | null;
  icon: string | null;
  is_smart: number;
  smart_query: string | null;
  sort_order: number | null;
  created_at: string;
  bookmark_count: number;
};

export type Bookmark = {
  id: number;
  title: string;
  url: string;
  domain: string | null;
  status: BookmarkStatus;
  http_code: number | null;
  final_url: string | null;
  url_type: string | null;
  topic: string | null;
  alt_url: string | null;
  alt_source: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  description: string | null;
  note: string | null;
  is_favorite: number;
  favicon_path: string | null;
  tags: Array<Pick<Tag, 'id' | 'name' | 'slug' | 'color' | 'emoji'>>;
  collections: Array<Pick<Collection, 'id' | 'name' | 'icon'>>;
};

export type BookmarksResponse = {
  items: Bookmark[];
  total: number;
  limit: number;
  offset: number;
};

export type BookmarkPrefillResponse = {
  url: string;
  finalUrl: string;
  domain: string | null;
  title: string | null;
  description: string | null;
  fetchStatus: 'failed' | 'success';
  warning: string | null;
  suggestion: {
    type: 'blogger_collection';
    collectionName: string;
    reason: string;
    message: string;
    defaultChecked: boolean;
  } | null;
};

export type StatsResponse = {
  total: number;
  byTag: Array<{ id: number; name: string; slug: string; count: number }>;
  byCollection: Array<{ id: number; name: string; icon: string | null; count: number }>;
  byStatus: Array<{ key: string; count: number }>;
  recent: Array<
    Pick<
      Bookmark,
      'id' | 'title' | 'url' | 'domain' | 'status' | 'updated_at' | 'created_at' | 'deleted_at' | 'is_favorite'
    >
  >;
};

export type ListBookmarksParams = {
  q?: string;
  tag?: string;
  collection?: number;
  status?: string;
  sort?: SortMode;
  limit?: number;
  offset?: number;
  view?: ViewMode;
  favorite?: boolean;
};

const API_BASE = '/api';

async function request<T>(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers ?? {});
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  if (!response.ok) {
    let message = response.statusText;
    try {
      const data = (await response.json()) as { message?: string; error?: string };
      message = data.message || data.error || message;
    } catch {
      // ignore json parse errors
    }
    throw new Error(message || '请求失败');
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

function toSearchParams(input: ListBookmarksParams) {
  const params = new URLSearchParams();
  if (input.q) params.set('q', input.q);
  if (input.tag) params.set('tag', input.tag);
  if (input.collection) params.set('collection', String(input.collection));
  if (input.status) params.set('status', input.status);
  if (input.sort) params.set('sort', input.sort);
  if (input.limit) params.set('limit', String(input.limit));
  if (input.offset) params.set('offset', String(input.offset));
  if (input.view) params.set('view', input.view);
  if (input.favorite !== undefined) params.set('favorite', String(input.favorite));
  const query = params.toString();
  return query ? `?${query}` : '';
}

export const api = {
  listBookmarks(params: ListBookmarksParams = {}) {
    return request<BookmarksResponse>(`/bookmarks${toSearchParams(params)}`);
  },
  getBookmark(id: number) {
    return request<Bookmark>(`/bookmarks/${id}`);
  },
  prefillBookmark(url: string) {
    const params = new URLSearchParams({ url });
    return request<BookmarkPrefillResponse>(`/bookmarks/prefill?${params.toString()}`);
  },
  createBookmark(payload: { url: string; title?: string; description?: string; tags?: string[] }) {
    return request<Bookmark>('/bookmarks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateBookmark(id: number, payload: Partial<Pick<Bookmark, 'title' | 'description' | 'note' | 'status' | 'is_favorite'>>) {
    return request<Bookmark>(`/bookmarks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteBookmark(id: number) {
    return request<{ ok: true; id: number }>(`/bookmarks/${id}`, { method: 'DELETE' });
  },
  restoreBookmark(id: number) {
    return request<{ ok: true; id: number }>(`/bookmarks/${id}/restore`, { method: 'POST' });
  },
  hardDeleteBookmark(id: number) {
    return request<{ ok: true; id: number }>(`/bookmarks/${id}/hard`, { method: 'DELETE' });
  },
  batchBookmarks(payload: {
    ids: number[];
    action: 'delete' | 'restore' | 'addTag' | 'removeTag' | 'moveCollection';
    payload?: Record<string, unknown>;
  }) {
    return request<{ ok: true; ids: number[]; action: string }>('/bookmarks/batch', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  addBookmarkTag(id: number, payload: { tag?: string; tag_id?: number }) {
    return request<Bookmark>(`/bookmarks/${id}/tags`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  removeBookmarkTag(id: number, tagId: number) {
    return request<{ ok: true; id: number; tagId: number }>(`/bookmarks/${id}/tags/${tagId}`, {
      method: 'DELETE',
    });
  },
  listTags() {
    return request<{ items: Tag[] }>('/tags');
  },
  createTag(payload: Pick<Tag, 'name'> & Partial<Pick<Tag, 'slug' | 'color' | 'emoji' | 'parent_id' | 'description'>>) {
    return request<Tag>('/tags', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateTag(id: number, payload: Partial<Pick<Tag, 'name' | 'slug' | 'color' | 'emoji' | 'parent_id' | 'description'>>) {
    return request<Tag>(`/tags/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteTag(id: number) {
    return request<{ ok: true; id: number }>(`/tags/${id}`, { method: 'DELETE' });
  },
  mergeTags(payload: { from: number; to: number }) {
    return request<{ ok: true; from: number; to: number }>('/tags/merge', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listCollections() {
    return request<{ items: Collection[] }>('/collections');
  },
  createCollection(payload: Pick<Collection, 'name'> & Partial<Pick<Collection, 'description' | 'icon' | 'is_smart' | 'smart_query' | 'sort_order'>>) {
    return request<Collection>('/collections', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateCollection(id: number, payload: Partial<Pick<Collection, 'name' | 'description' | 'icon' | 'is_smart' | 'smart_query' | 'sort_order'>>) {
    return request<Collection>(`/collections/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteCollection(id: number) {
    return request<{ ok: true; id: number }>(`/collections/${id}`, { method: 'DELETE' });
  },
  getStats() {
    return request<StatsResponse>('/stats');
  },
};
