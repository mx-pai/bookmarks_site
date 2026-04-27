import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '../lib/api';

export function useTags() {
  return useQuery({
    queryKey: ['tags'],
    queryFn: api.listTags,
    staleTime: 30_000,
  });
}

export function useTagMutations() {
  const queryClient = useQueryClient();
  const invalidate = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['tags'] }),
    queryClient.invalidateQueries({ queryKey: ['bookmarks'] }),
    queryClient.invalidateQueries({ queryKey: ['stats'] }),
  ]);

  return {
    createTag: useMutation({ mutationFn: api.createTag, onSuccess: invalidate }),
    updateTag: useMutation({
      mutationFn: ({ id, payload }: { id: number; payload: Parameters<typeof api.updateTag>[1] }) =>
        api.updateTag(id, payload),
      onSuccess: invalidate,
    }),
    deleteTag: useMutation({ mutationFn: api.deleteTag, onSuccess: invalidate }),
    mergeTags: useMutation({ mutationFn: api.mergeTags, onSuccess: invalidate }),
  };
}
