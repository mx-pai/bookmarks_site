import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '../lib/api';

export function useCollections() {
  return useQuery({
    queryKey: ['collections'],
    queryFn: api.listCollections,
    staleTime: 30_000,
  });
}

export function useCollectionMutations() {
  const queryClient = useQueryClient();
  const invalidate = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['collections'] }),
    queryClient.invalidateQueries({ queryKey: ['bookmarks'] }),
    queryClient.invalidateQueries({ queryKey: ['stats'] }),
  ]);

  return {
    createCollection: useMutation({ mutationFn: api.createCollection, onSuccess: invalidate }),
    updateCollection: useMutation({
      mutationFn: ({ id, payload }: { id: number; payload: Parameters<typeof api.updateCollection>[1] }) =>
        api.updateCollection(id, payload),
      onSuccess: invalidate,
    }),
    deleteCollection: useMutation({ mutationFn: api.deleteCollection, onSuccess: invalidate }),
  };
}
