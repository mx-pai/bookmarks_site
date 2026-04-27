import { z } from 'zod';

export const StatusEnum = z.enum(['ok', 'protected', 'bad', 'dead', 'invalid']);
export type Status = z.infer<typeof StatusEnum>;

export const UrlTypeEnum = z.enum(['main', 'article', 'tool']);
export type UrlType = z.infer<typeof UrlTypeEnum>;

export const ViewEnum = z.enum(['all', 'trash']);
export type ViewMode = z.infer<typeof ViewEnum>;

export const SortEnum = z.enum([
  'default',
  'domain',
  'availability',
  'created_desc',
  'updated_desc',
]);
export type SortMode = z.infer<typeof SortEnum>;

export const BookmarkIdParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const TagIdParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const CollectionIdParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export function parseCsv(value?: string): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseCsvEnum<T extends string>(values: string[], allowed: readonly T[]): T[] {
  const allowedSet = new Set<string>(allowed);
  const out: T[] = [];
  for (const v of values) {
    if (!allowedSet.has(v)) {
      throw new Error(`Invalid enum value: ${v}`);
    }
    out.push(v as T);
  }
  return out;
}

export const BookmarksQuerySchema = z.object({
  // v5
  tag: z.string().optional(), // tag slug
  collection: z.coerce.number().int().positive().optional(),
  status: z.string().optional(), // csv
  q: z.string().optional(),
  sort: SortEnum.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
  offset: z.coerce.number().int().min(0).default(0),
  view: ViewEnum.optional(),

  // optional helpers
  favorite: z.enum(['true', 'false']).optional(),

  // backward-compatible (v4)
  deleted: z.enum(['true', 'false']).optional(),
  type: z.string().optional(),
  topic: z.string().optional(),
});

export const BookmarkPrefillQuerySchema = z.object({
  url: z.string().url(),
});

export const CreateBookmarkBodySchema = z.object({
  url: z.string().url(),
  title: z.string().optional(),
  description: z.string().optional(),
  tags: z.array(z.string().min(1)).default([]),
});

export const PatchBookmarkBodySchema = z
  .object({
    title: z.string().optional(),
    description: z.string().optional(),
    note: z.string().optional(),
    status: StatusEnum.optional().nullable(),
    is_favorite: z.coerce.number().int().min(0).max(1).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Empty patch body' });

export const BookmarkBatchActionEnum = z.enum([
  'delete',
  'restore',
  'addTag',
  'removeTag',
  'moveCollection',
]);

export const BookmarkBatchBodySchema = z.object({
  ids: z.array(z.coerce.number().int().positive()).min(1),
  action: BookmarkBatchActionEnum,
  payload: z.record(z.any()).optional(),
});

export const CreateTagBodySchema = z.object({
  name: z.string().min(1),
  slug: z.string().min(1).optional(),
  color: z.string().optional(),
  emoji: z.string().optional(),
  parent_id: z.coerce.number().int().positive().optional(),
  description: z.string().optional(),
});

export const PatchTagBodySchema = z.object({
  name: z.string().min(1).optional(),
  slug: z.string().min(1).optional(),
  color: z.string().optional().nullable(),
  emoji: z.string().optional().nullable(),
  parent_id: z.coerce.number().int().positive().optional().nullable(),
  description: z.string().optional().nullable(),
});

export const MergeTagBodySchema = z.object({
  from: z.coerce.number().int().positive(),
  to: z.coerce.number().int().positive(),
});

export const CreateCollectionBodySchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  icon: z.string().optional(),
  is_smart: z.coerce.number().int().min(0).max(1).optional(),
  smart_query: z.string().optional(),
  sort_order: z.coerce.number().int().optional(),
});

export const PatchCollectionBodySchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional().nullable(),
  icon: z.string().optional().nullable(),
  is_smart: z.coerce.number().int().min(0).max(1).optional(),
  smart_query: z.string().optional().nullable(),
  sort_order: z.coerce.number().int().optional().nullable(),
});

export const AddBookmarkTagBodySchema = z.object({
  tag: z.string().min(1).optional(),
  tag_id: z.coerce.number().int().positive().optional(),
}).refine((v) => !!v.tag || !!v.tag_id, { message: 'tag or tag_id required' });

export const BookmarkTagParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  tagId: z.coerce.number().int().positive(),
});
