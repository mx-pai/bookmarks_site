import { LoaderCircle, Sparkles, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { Bookmark } from '../../lib/api';
import { useBookmarkPrefill } from '../../hooks/useBookmarkPrefill';
import { LetterAvatar, extractDomain } from './LetterAvatar';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';

type NewBookmarkDialogProps = {
  open: boolean;
  submitting: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: {
    url: string;
    title?: string;
    description?: string;
    tags?: string[];
    joinBloggerCollection?: boolean;
  }) => Promise<unknown> | unknown;
};

function shouldApplyPrefill(currentValue: string, nextValue: string, previousPrefill: string) {
  if (!nextValue) return currentValue;
  const normalizedCurrent = currentValue.trim();
  if (!normalizedCurrent || normalizedCurrent === previousPrefill.trim()) {
    return nextValue;
  }
  return currentValue;
}

function statusMessage(input: {
  canFetch: boolean;
  errorMessage: string | null;
  fetchStatus?: 'failed' | 'success';
  isFetching: boolean;
  warning: string | null;
}) {
  if (!input.canFetch) return '输入 URL 后会自动预填标题、描述与域名。';
  if (input.isFetching) return '正在保守抓取页面信息…';
  if (input.errorMessage) return input.errorMessage;
  if (input.fetchStatus === 'failed') return input.warning || '未能抓取页面信息，可继续手动填写并保存。';
  if (input.fetchStatus === 'success') return '已完成预填，你仍然可以继续修改后再保存。';
  return '输入 URL 后会自动预填标题、描述与域名。';
}

export function NewBookmarkDialog({ open, submitting, onOpenChange, onSubmit }: NewBookmarkDialogProps) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [joinBloggerCollection, setJoinBloggerCollection] = useState(false);
  const [iconError, setIconError] = useState(false);
  const lastPrefillRef = useRef({ title: '', description: '' });

  const prefillQuery = useBookmarkPrefill(url, open);
  const prefill = prefillQuery.data;
  const prefillErrorMessage = prefillQuery.error instanceof Error ? prefillQuery.error.message : null;
  const requestUrl = prefill?.finalUrl || prefillQuery.requestUrl;
  const derivedDomain = prefill?.domain || extractDomain(requestUrl || url);
  const tagList = useMemo(
    () => tags.split(',').map((item) => item.trim()).filter(Boolean),
    [tags],
  );

  const reset = () => {
    setUrl('');
    setTitle('');
    setDescription('');
    setTags('');
    setJoinBloggerCollection(false);
    setIconError(false);
    lastPrefillRef.current = { title: '', description: '' };
  };

  useEffect(() => {
    if (!open) {
      reset();
    }
  }, [open]);

  useEffect(() => {
    setTitle((current) => (current.trim() === lastPrefillRef.current.title.trim() ? '' : current));
    setDescription((current) => (current.trim() === lastPrefillRef.current.description.trim() ? '' : current));
    setJoinBloggerCollection(false);
    lastPrefillRef.current = { title: '', description: '' };
  }, [url]);

  useEffect(() => {
    setIconError(false);
  }, [requestUrl]);

  useEffect(() => {
    if (!prefill) return;

    const nextTitle = prefill.title?.trim() ?? '';
    const nextDescription = prefill.description?.trim() ?? '';

    setTitle((current) => shouldApplyPrefill(current, nextTitle, lastPrefillRef.current.title));
    setDescription((current) => shouldApplyPrefill(current, nextDescription, lastPrefillRef.current.description));
    lastPrefillRef.current = { title: nextTitle, description: nextDescription };

    if (!prefill.suggestion) {
      setJoinBloggerCollection(false);
    }
  }, [prefill]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>新建书签</DialogTitle>
          <DialogDescription>输入 URL 后会自动进行一次保守预填，只在你点击保存时才会真正落库。</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-2xl border border-border/70 bg-muted/20 p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-border bg-background">
                {requestUrl && !iconError ? (
                  <img
                    src={`/api/favicon?url=${encodeURIComponent(requestUrl)}`}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    width={28}
                    height={28}
                    className="h-7 w-7 object-contain"
                    onError={() => setIconError(true)}
                  />
                ) : (
                  <LetterAvatar className="rounded-xl" domain={derivedDomain || 'bookmark'} size={32} />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                <Input placeholder="https://example.com" value={url} onChange={(event) => setUrl(event.target.value)} />
                <div className="flex items-start gap-2 text-xs text-muted-foreground">
                  {prefillQuery.isFetching ? <LoaderCircle className="mt-0.5 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mt-0.5 h-3.5 w-3.5" />}
                  <span>{statusMessage({
                    canFetch: prefillQuery.canFetch,
                    errorMessage: prefillErrorMessage,
                    fetchStatus: prefill?.fetchStatus,
                    isFetching: prefillQuery.isFetching,
                    warning: prefill?.warning ?? null,
                  })}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
            <div className="space-y-4">
              <Input placeholder="标题（可选）" value={title} onChange={(event) => setTitle(event.target.value)} />
              <textarea
                className="min-h-28 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                placeholder="描述（可选）"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            <div className="rounded-2xl border border-border/70 bg-card/50 p-4">
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">Domain</p>
              <p className="mt-3 break-all text-sm font-medium">{derivedDomain || '等待解析 URL'}</p>
              {prefill?.finalUrl && prefill.finalUrl !== url.trim() ? (
                <p className="mt-3 text-xs text-muted-foreground">已跟随跳转到：{prefill.finalUrl}</p>
              ) : null}
            </div>
          </div>

          <Input placeholder="标签，用逗号分隔" value={tags} onChange={(event) => setTags(event.target.value)} />
          {tagList.length ? (
            <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
              {tagList.map((tag) => (
                <span key={tag} className="rounded-full border border-border px-2 py-1">
                  #{tag}
                </span>
              ))}
            </div>
          ) : null}

          {prefill?.suggestion ? (
            <div className="rounded-2xl border border-border/70 bg-muted/30 p-4">
              <div className="flex items-start gap-3">
                <Sparkles className="mt-0.5 h-4 w-4 text-foreground" />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="text-sm font-medium">{prefill.suggestion.message}</p>
                  <p className="text-xs text-muted-foreground">命中原因：{prefill.suggestion.reason}</p>
                  <label className="flex items-center gap-3 text-sm text-foreground">
                    <Checkbox checked={joinBloggerCollection} onCheckedChange={(checked) => setJoinBloggerCollection(checked === true)} />
                    <span>保存时同时加入「{prefill.suggestion.collectionName}」收藏夹</span>
                  </label>
                </div>
              </div>
            </div>
          ) : null}

          {prefill?.fetchStatus === 'failed' || prefillErrorMessage ? (
            <div className="flex items-start gap-2 rounded-xl border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5" />
              <span>{prefill?.warning || prefillErrorMessage}</span>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              reset();
              onOpenChange(false);
            }}
          >
            取消
          </Button>
          <Button
            disabled={!url.trim() || submitting}
            onClick={async () => {
              await onSubmit({
                url: url.trim(),
                title: title.trim() || undefined,
                description: description.trim() || undefined,
                tags: tagList,
                joinBloggerCollection,
              });
              reset();
              onOpenChange(false);
            }}
          >
            {submitting ? '创建中...' : '创建书签'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export type BookmarkUpdatePayload = Partial<Pick<Bookmark, 'title' | 'description' | 'note' | 'status' | 'is_favorite'>>;
