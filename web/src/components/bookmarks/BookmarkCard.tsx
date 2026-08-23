import { ExternalLink, MoreHorizontal, Star } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';

import type { Bookmark, Collection } from '../../lib/api';
import { LetterAvatar, extractDomain } from './LetterAvatar';
import { Badge } from '../ui/badge';
import { Checkbox } from '../ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Input } from '../ui/input';

const statusVariantMap = {
  ok: 'success',
  protected: 'warning',
  bad: 'danger',
  dead: 'danger',
  invalid: 'muted',
} as const;

type BookmarkCardProps = {
  bookmark: Bookmark;
  collections: Collection[];
  selected: boolean;
  onAddTag: (bookmark: Bookmark) => void;
  onDelete: (bookmark: Bookmark) => void;
  onMoveCollection: (bookmark: Bookmark, collectionId: number) => void;
  onRestore: (bookmark: Bookmark) => void;
  onToggleSelect: (id: number, checked: boolean, meta?: { shiftKey?: boolean }) => void;
  onUpdate: (id: number, payload: Partial<Pick<Bookmark, 'title' | 'description' | 'note' | 'status' | 'is_favorite'>>) => void;
};

function formatTime(value: string) {
  return new Date(value.replace(' ', 'T')).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
}

export const BookmarkCard = memo(function BookmarkCard({
  bookmark,
  collections,
  selected,
  onAddTag,
  onDelete,
  onMoveCollection,
  onRestore,
  onToggleSelect,
  onUpdate,
}: BookmarkCardProps) {
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(bookmark.title);
  const [iconError, setIconError] = useState(false);
  const checkboxShiftKeyRef = useRef(false);
  const avatarDomain = bookmark.domain || extractDomain(bookmark.url);

  useEffect(() => {
    setIconError(false);
  }, [bookmark.id, bookmark.favicon_path]);

  const saveTitle = () => {
    const next = draftTitle.trim();
    setEditing(false);
    if (next && next !== bookmark.title) {
      onUpdate(bookmark.id, { title: next });
    } else {
      setDraftTitle(bookmark.title);
    }
  };

  const statusVariant = statusVariantMap[bookmark.status ?? 'invalid'] ?? 'muted';

  return (
    <article
      data-bookmark-selection-id={bookmark.id}
      className={`group relative rounded-2xl border bg-card p-4 shadow-sm transition hover:shadow-md hover:border-primary/30 data-[selection-preview=true]:border-primary/35 data-[selection-preview=true]:bg-primary/[0.03] data-[selection-preview=true]:shadow-[0_0_0_1px_rgba(59,130,246,0.08)] ${
        selected ? 'border-primary/70 bg-primary/5 shadow-lg shadow-primary/5' : 'border-border/70'
      }`}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <Checkbox
            checked={selected}
            onClick={(event) => {
              checkboxShiftKeyRef.current = event.shiftKey;
            }}
            onCheckedChange={(checked) => {
              onToggleSelect(bookmark.id, checked === true, { shiftKey: checkboxShiftKeyRef.current });
              checkboxShiftKeyRef.current = false;
            }}
          />
          <div className="flex h-10 w-10 items-center justify-center">
            {iconError ? (
              <LetterAvatar domain={avatarDomain} size={40} />
            ) : (
              <img
                src={`/api/favicon/${bookmark.id}`}
                alt=""
                loading="lazy"
                decoding="async"
                width={40}
                height={40}
                className="h-10 w-10 rounded-xl border border-border bg-background p-2 object-contain"
                onError={() => setIconError(true)}
              />
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {bookmark.is_favorite ? <Star className="h-4 w-4 fill-primary text-primary" /> : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="rounded-lg border border-transparent p-2 transition hover:border-border hover:bg-muted">
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>快捷操作</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => window.open(bookmark.url, '_blank', 'noopener,noreferrer')}>
                <ExternalLink className="h-4 w-4" />
                打开链接
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  const next = window.prompt('编辑标题', bookmark.title)?.trim();
                  if (next) onUpdate(bookmark.id, { title: next });
                }}
              >
                编辑
              </DropdownMenuItem>
              {bookmark.deleted_at ? (
                <DropdownMenuItem onClick={() => onRestore(bookmark)}>恢复</DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={() => onDelete(bookmark)}>删除</DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => onAddTag(bookmark)}>打标</DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>加入收藏夹</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {collections.length ? (
                    collections.map((collection) => (
                      <DropdownMenuItem key={collection.id} onClick={() => onMoveCollection(bookmark, collection.id)}>
                        {collection.icon || '📁'} {collection.name}
                      </DropdownMenuItem>
                    ))
                  ) : (
                    <DropdownMenuItem disabled>暂无收藏夹</DropdownMenuItem>
                  )}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="space-y-3">
        <div>
          {editing ? (
            <Input
              autoFocus
              value={draftTitle}
              onBlur={saveTitle}
              onChange={(event) => setDraftTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') saveTitle();
                if (event.key === 'Escape') {
                  setDraftTitle(bookmark.title);
                  setEditing(false);
                }
              }}
            />
          ) : (
            <button type="button" className="text-left" onDoubleClick={() => setEditing(true)}>
              <h3 className="line-clamp-2 text-base font-semibold leading-6 tracking-tight">{bookmark.title}</h3>
            </button>
          )}
          <p className="mt-2 text-sm text-muted-foreground">
            {bookmark.domain || '未知域名'} · 更新于 {formatTime(bookmark.updated_at)}
          </p>
        </div>

        <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">
          {bookmark.description || '暂无描述，双击标题可快速编辑。'}
        </p>

        <div className="flex flex-wrap gap-2">
          {bookmark.tags.map((tag) => (
            <Badge key={tag.id} variant="outline">
              #{tag.name}
            </Badge>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3">
          <Badge variant={statusVariant}>{bookmark.status || 'unknown'}</Badge>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-sm text-primary"
            onClick={() => window.open(bookmark.url, '_blank', 'noopener,noreferrer')}
          >
            打开
            <ExternalLink className="h-4 w-4" />
          </button>
        </div>
      </div>
    </article>
  );
});
