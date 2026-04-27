import { Download, MoonStar, Plus, Search, SunMedium } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { Bookmark, Collection, Tag, ViewStyle } from '../../lib/api';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '../ui/command';

type CommandPaletteProps = {
  bookmarks: Bookmark[];
  collections: Collection[];
  currentSearch: string;
  currentView: ViewStyle;
  open: boolean;
  theme: 'light' | 'dark';
  tags: Tag[];
  onClose: () => void;
  onCreate: () => void;
  onExport: () => void;
  onOpenBookmark: (bookmark: Bookmark) => void;
  onSearch: (value: string) => void;
  onSelectCollection: (id: number | null) => void;
  onSelectTag: (slug: string | null) => void;
  onSetView: (view: ViewStyle) => void;
  onToggleTheme: () => void;
};

export function CommandPalette({
  bookmarks,
  collections,
  currentSearch,
  currentView,
  open,
  theme,
  tags,
  onClose,
  onCreate,
  onExport,
  onOpenBookmark,
  onSearch,
  onSelectCollection,
  onSelectTag,
  onSetView,
  onToggleTheme,
}: CommandPaletteProps) {
  const [value, setValue] = useState(currentSearch);

  useEffect(() => {
    if (open) setValue(currentSearch);
  }, [currentSearch, open]);

  return (
    <CommandDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <CommandInput placeholder="搜索书签、标签、收藏夹或执行命令..." value={value} onValueChange={setValue} />
      <CommandList>
        <CommandEmpty>没有匹配项，试试直接搜索当前关键字。</CommandEmpty>
        {value.trim() ? (
          <CommandGroup heading="搜索">
            <CommandItem
              onSelect={() => {
                onSearch(value.trim());
                onClose();
              }}
            >
              <Search className="h-4 w-4" />
              搜索「{value.trim()}」
              <CommandShortcut>Enter</CommandShortcut>
            </CommandItem>
          </CommandGroup>
        ) : null}
        <CommandGroup heading="快捷命令">
          <CommandItem onSelect={() => { onCreate(); onClose(); }}>
            <Plus className="h-4 w-4" />
            新建书签
          </CommandItem>
          <CommandItem onSelect={() => { onToggleTheme(); onClose(); }}>
            {theme === 'dark' ? <SunMedium className="h-4 w-4" /> : <MoonStar className="h-4 w-4" />}
            切换深色模式
          </CommandItem>
          <CommandItem onSelect={() => { onSetView('cards'); onClose(); }}>
            切换视图：卡片
            {currentView === 'cards' ? <CommandShortcut>当前</CommandShortcut> : null}
          </CommandItem>
          <CommandItem onSelect={() => { onSetView('list'); onClose(); }}>
            切换视图：列表
            {currentView === 'list' ? <CommandShortcut>当前</CommandShortcut> : null}
          </CommandItem>
          <CommandItem onSelect={() => { onSetView('compact'); onClose(); }}>
            切换视图：紧凑
            {currentView === 'compact' ? <CommandShortcut>当前</CommandShortcut> : null}
          </CommandItem>
          <CommandItem onSelect={() => { onExport(); onClose(); }}>
            <Download className="h-4 w-4" />
            导出 JSON
          </CommandItem>
        </CommandGroup>
        <CommandGroup heading="书签">
          {bookmarks.slice(0, 8).map((bookmark) => (
            <CommandItem key={bookmark.id} onSelect={() => { onOpenBookmark(bookmark); onClose(); }}>
              <img src={`/api/favicon?url=${encodeURIComponent(bookmark.url)}`} alt="favicon" className="h-4 w-4 rounded-sm" />
              <span className="truncate">{bookmark.title}</span>
              <CommandShortcut>{bookmark.domain || 'link'}</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="标签">
          {tags.slice(0, 8).map((tag) => (
            <CommandItem key={tag.id} onSelect={() => { onSelectTag(tag.slug); onClose(); }}>
              <span>#{tag.name}</span>
              <CommandShortcut>{tag.bookmark_count}</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="收藏夹">
          {collections.slice(0, 8).map((collection) => (
            <CommandItem key={collection.id} onSelect={() => { onSelectCollection(collection.id); onClose(); }}>
              <span>{collection.icon || '📁'}</span>
              <span>{collection.name}</span>
              <CommandShortcut>{collection.bookmark_count}</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
