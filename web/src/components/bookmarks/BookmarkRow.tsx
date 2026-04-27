import { ExternalLink, MoreHorizontal } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';

import type { Bookmark, Collection } from '../../lib/api';
import { LetterAvatar, extractDomain } from './LetterAvatar';
import { Badge } from '../ui/badge';
import { Checkbox } from '../ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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

type BookmarkRowProps = {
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
  return new Date(value.replace(' ', 'T')).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

export const BookmarkRow = memo(function BookmarkRow({ bookmark, collections, selected, onAddTag, onDelete, onMoveCollection, onRestore, onToggleSelect, onUpdate }: BookmarkRowProps) {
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

  return (
    <div
      className={`grid grid-cols-[auto_auto_minmax(0,1fr)_120px_120px_140px_auto] items-center gap-3 rounded-2xl border px-4 py-3 ${
        selected ? 'border-primary/70 bg-primary/5' : 'border-border/70 bg-card'
      }`}
    >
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
      <div className="flex h-9 w-9 items-center justify-center">
        {iconError ? (
          <LetterAvatar domain={avatarDomain} size={36} />
        ) : (
          <img
            src={`/api/favicon/${bookmark.id}`}
            alt=""
            loading="lazy"
            decoding="async"
            width={36}
            height={36}
            className="h-9 w-9 rounded-xl border border-border bg-background p-2 object-contain"
            onError={() => setIconError(true)}
          />
        )}
      </div>
      <div className="min-w-0">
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
          <button type="button" className="max-w-full text-left" onDoubleClick={() => setEditing(true)}>
            <p className="line-clamp-1 font-medium">{bookmark.title}</p>
            <p className="line-clamp-1 text-sm text-muted-foreground">{bookmark.domain || bookmark.url}</p>
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {bookmark.tags.slice(0, 2).map((tag) => (
          <Badge key={tag.id} variant="outline">
            {tag.name}
          </Badge>
        ))}
      </div>
      <Badge variant={statusVariantMap[bookmark.status ?? 'invalid'] ?? 'muted'}>{bookmark.status || 'unknown'}</Badge>
      <span className="text-sm text-muted-foreground">{formatTime(bookmark.updated_at)}</span>
      <div className="flex items-center gap-2 justify-self-end">
        <button type="button" className="rounded-lg border border-border p-2" onClick={() => window.open(bookmark.url, '_blank', 'noopener,noreferrer')}>
          <ExternalLink className="h-4 w-4" />
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="rounded-lg border border-border p-2">
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => onAddTag(bookmark)}>打标</DropdownMenuItem>
            {bookmark.deleted_at ? (
              <DropdownMenuItem onClick={() => onRestore(bookmark)}>恢复</DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => onDelete(bookmark)}>删除</DropdownMenuItem>
            )}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>加入收藏夹</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {collections.map((collection) => (
                  <DropdownMenuItem key={collection.id} onClick={() => onMoveCollection(bookmark, collection.id)}>
                    {collection.icon || '📁'} {collection.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
});
