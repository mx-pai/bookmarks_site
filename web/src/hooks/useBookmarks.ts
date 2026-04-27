import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, type ListBookmarksParams } from '../lib/api';

export function useBookmarks(params: ListBookmarksParams) {
  return useQuery({
    queryKey: ['bookmarks', params],
    queryFn: () => api.listBookmarks(params),
    staleTime: 15_000,
  });
}

export function useBookmarkMutations() {
  const queryClient = useQueryClient();
  const invalidate = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['bookmarks'] }),
    queryClient.invalidateQueries({ queryKey: ['stats'] }),
    queryClient.invalidateQueries({ queryKey: ['tags'] }),
    queryClient.invalidateQueries({ queryKey: ['collections'] }),
  ]);

  return {
    createBookmark: useMutation({
      mutationFn: api.createBookmark,
      onSuccess: invalidate,
    }),
    updateBookmark: useMutation({
      mutationFn: ({ id, payload }: { id: number; payload: Parameters<typeof api.updateBookmark>[1] }) =>
        api.updateBookmark(id, payload),
      onSuccess: invalidate,
    }),
    deleteBookmark: useMutation({
      mutationFn: api.deleteBookmark,
      onSuccess: invalidate,
    }),
    restoreBookmark: useMutation({
      mutationFn: api.restoreBookmark,
      onSuccess: invalidate,
    }),
    hardDeleteBookmark: useMutation({
      mutationFn: api.hardDeleteBookmark,
      onSuccess: invalidate,
    }),
    batchBookmarks: useMutation({
      mutationFn: api.batchBookmarks,
      onSuccess: invalidate,
    }),
    addBookmarkTag: useMutation({
      mutationFn: ({ id, payload }: { id: number; payload: Parameters<typeof api.addBookmarkTag>[1] }) =>
        api.addBookmarkTag(id, payload),
      onSuccess: invalidate,
    }),
    removeBookmarkTag: useMutation({
      mutationFn: ({ id, tagId }: { id: number; tagId: number }) => api.removeBookmarkTag(id, tagId),
      onSuccess: invalidate,
    }),
  };
}
