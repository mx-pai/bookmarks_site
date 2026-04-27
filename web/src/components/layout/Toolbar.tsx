import { ArrowUpDown, LayoutGrid, List, Rows3 } from 'lucide-react';

import type { SortMode, ViewStyle } from '../../lib/api';
import { Button } from '../ui/button';

const viewButtons: Array<{ value: ViewStyle; label: string; icon: typeof LayoutGrid }> = [
  { value: 'cards', label: '卡片', icon: LayoutGrid },
  { value: 'list', label: '列表', icon: List },
  { value: 'compact', label: '紧凑', icon: Rows3 },
];

type ToolbarProps = {
  canSelectAll: boolean;
  selectedCount: number;
  sort: SortMode;
  total: number;
  viewStyle: ViewStyle;
  onClearFilters: () => void;
  onClearSelection: () => void;
  onSelectAll: () => void;
  onSortChange: (value: SortMode) => void;
  onViewStyleChange: (value: ViewStyle) => void;
};

export function Toolbar({
  canSelectAll,
  selectedCount,
  sort,
  total,
  viewStyle,
  onClearFilters,
  onClearSelection,
  onSelectAll,
  onSortChange,
  onViewStyleChange,
}: ToolbarProps) {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card/70 p-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1.5">
          <ArrowUpDown className="h-4 w-4" />
          <select
            value={sort}
            onChange={(event) => onSortChange(event.target.value as SortMode)}
            className="bg-transparent text-sm text-foreground outline-none"
          >
            <option value="default">默认排序</option>
            <option value="updated_desc">最近更新</option>
            <option value="created_desc">最近创建</option>
            <option value="domain">按域名</option>
            <option value="availability">按可用性</option>
          </select>
        </div>
        <span>当前共 {total} 条结果</span>
        {selectedCount > 0 ? <span>已选 {selectedCount} 项</span> : <span>支持 Shift 连选快速扫选</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" disabled={!canSelectAll} onClick={onSelectAll}>
          全选当前结果
        </Button>
        <Button variant="ghost" size="sm" disabled={selectedCount === 0} onClick={onClearSelection}>
          清空选择
        </Button>
        {viewButtons.map((button) => {
          const Icon = button.icon;
          return (
            <Button
              key={button.value}
              variant={viewStyle === button.value ? 'default' : 'outline'}
              size="sm"
              onClick={() => onViewStyleChange(button.value)}
            >
              <Icon className="h-4 w-4" />
              {button.label}
            </Button>
          );
        })}
        <Button variant="ghost" size="sm" onClick={onClearFilters}>
          清空筛选
        </Button>
      </div>
    </div>
  );
}
