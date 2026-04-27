import { Command, Menu, MoonStar, PanelsTopLeft, Plus, SunMedium } from 'lucide-react';

import type { ViewStyle } from '../../lib/api';
import { cn } from '../../lib/cn';
import { Button } from '../ui/button';

const viewOptions: Array<{ value: ViewStyle; label: string }> = [
  { value: 'cards', label: '卡片' },
  { value: 'list', label: '列表' },
  { value: 'compact', label: '紧凑' },
];

type TopbarProps = {
  searchLabel: string;
  theme: 'light' | 'dark';
  viewStyle: ViewStyle;
  onOpenPalette: () => void;
  onOpenSidebar: () => void;
  onToggleTheme: () => void;
  onCreate: () => void;
  onViewStyleChange: (value: ViewStyle) => void;
};

export function Topbar({
  searchLabel,
  theme,
  viewStyle,
  onOpenPalette,
  onOpenSidebar,
  onToggleTheme,
  onCreate,
  onViewStyleChange,
}: TopbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-border/70 bg-background/90 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1800px] items-center gap-3 px-4 lg:px-6">
        <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenSidebar}>
          <Menu className="h-5 w-5" />
        </Button>
        <div className="flex min-w-[170px] items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-border/80 bg-foreground text-background shadow-sm">
            <PanelsTopLeft className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight">Bookmarks v5</p>
            <p className="text-xs text-muted-foreground">Neutral Command Center</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenPalette}
          className="hidden flex-1 items-center gap-3 rounded-2xl border border-border bg-muted/60 px-4 py-2 text-left text-sm text-muted-foreground transition hover:border-primary/30 hover:bg-muted md:flex"
        >
          <Command className="h-4 w-4" />
          <span className="flex-1 truncate">{searchLabel}</span>
          <span className="rounded-md border border-border bg-background px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.2em]">⌘K</span>
        </button>

        <div className="ml-auto flex items-center gap-2">
          <div className="hidden rounded-xl border border-border bg-muted/70 p-1 md:flex">
            {viewOptions.map((item) => (
              <button
                key={item.value}
                type="button"
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-medium transition',
                  viewStyle === item.value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
                onClick={() => onViewStyleChange(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <Button variant="outline" size="icon" onClick={onToggleTheme}>
            {theme === 'dark' ? <SunMedium className="h-4 w-4" /> : <MoonStar className="h-4 w-4" />}
          </Button>
          <Button className="rounded-xl" onClick={onCreate}>
            <Plus className="h-4 w-4" />
            新建
          </Button>
        </div>
      </div>
    </header>
  );
}
