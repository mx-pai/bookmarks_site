import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { api } from '../lib/api';

function looksLikeHttpUrl(input: string): boolean {
  if (!input) return false;
  try {
    const url = new URL(input);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function useDebouncedValue<T>(value: T, delayMs: number) {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedValue(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs, value]);

  return debouncedValue;
}

export function useBookmarkPrefill(rawUrl: string, enabled = true) {
  const normalizedUrl = rawUrl.trim();
  const debouncedUrl = useDebouncedValue(normalizedUrl, 500);
  const canFetch = useMemo(() => enabled && looksLikeHttpUrl(debouncedUrl), [debouncedUrl, enabled]);

  const query = useQuery({
    queryKey: ['bookmark-prefill', debouncedUrl],
    queryFn: () => api.prefillBookmark(debouncedUrl),
    enabled: canFetch,
    retry: 0,
    staleTime: 60_000,
  });

  return {
    ...query,
    canFetch,
    requestUrl: canFetch ? debouncedUrl : '',
  };
}
