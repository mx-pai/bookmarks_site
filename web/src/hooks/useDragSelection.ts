import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';

type Point = {
  x: number;
  y: number;
};

type SelectionMode = 'append' | 'replace';

type DragSelectionRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type SelectionBehavior = 'freeform' | 'full-width';

type UseDragSelectionOptions = {
  containerRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  itemSelector: string;
  onSelectionChange: (ids: number[], mode: SelectionMode) => void;
  selectionBehavior?: SelectionBehavior;
  startTargetSelector?: string;
};

type DragState = {
  active: boolean;
  mode: SelectionMode;
  startPoint: Point;
};

type ViewportRect = DragSelectionRect & {
  bottom: number;
  right: number;
};

const DRAG_THRESHOLD = 6;
const AUTO_SCROLL_EDGE_THRESHOLD = 72;
const AUTO_SCROLL_MAX_SPEED = 18;
const INTERACTIVE_SELECTOR = [
  'button',
  'input',
  'textarea',
  'select',
  'a',
  '[role="button"]',
  '[role="link"]',
  '[contenteditable="true"]',
  '[data-selection-ignore="true"]',
].join(', ');

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function createViewportRect(start: Point, end: Point): ViewportRect {
  const left = Math.min(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const right = Math.max(start.x, end.x);
  const bottom = Math.max(start.y, end.y);

  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

function createSelectionViewportRect(
  start: Point,
  end: Point,
  containerRect: DOMRect,
  selectionBehavior: SelectionBehavior,
): ViewportRect {
  if (selectionBehavior === 'full-width') {
    return createViewportRect(
      { x: containerRect.left, y: start.y },
      { x: containerRect.right, y: end.y },
    );
  }

  return createViewportRect(start, end);
}

function createContainerRect(rect: ViewportRect, containerRect: DOMRect): DragSelectionRect {
  const left = clamp(rect.left - containerRect.left, 0, containerRect.width);
  const top = clamp(rect.top - containerRect.top, 0, containerRect.height);
  const right = clamp(rect.right - containerRect.left, 0, containerRect.width);
  const bottom = clamp(rect.bottom - containerRect.top, 0, containerRect.height);

  return {
    left: Math.min(left, right),
    top: Math.min(top, bottom),
    width: Math.abs(right - left),
    height: Math.abs(bottom - top),
  };
}

function intersects(a: ViewportRect, b: DOMRect) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function getAutoScrollVelocity(pointerY: number, containerRect: DOMRect) {
  if (pointerY < containerRect.top || pointerY > containerRect.bottom) {
    return 0;
  }

  const distanceToTop = pointerY - containerRect.top;
  const distanceToBottom = containerRect.bottom - pointerY;

  if (distanceToTop <= AUTO_SCROLL_EDGE_THRESHOLD) {
    const intensity = clamp((AUTO_SCROLL_EDGE_THRESHOLD - distanceToTop) / AUTO_SCROLL_EDGE_THRESHOLD, 0, 1);
    return -(AUTO_SCROLL_MAX_SPEED * intensity * intensity);
  }

  if (distanceToBottom <= AUTO_SCROLL_EDGE_THRESHOLD) {
    const intensity = clamp((AUTO_SCROLL_EDGE_THRESHOLD - distanceToBottom) / AUTO_SCROLL_EDGE_THRESHOLD, 0, 1);
    return AUTO_SCROLL_MAX_SPEED * intensity * intensity;
  }

  return 0;
}

function applyPreviewState(container: HTMLElement, itemSelector: string, viewportRect: ViewportRect, previousIds: Set<number>) {
  const hitIds: number[] = [];
  const nextPreviewIds = new Set<number>();

  container.querySelectorAll<HTMLElement>(itemSelector).forEach((element) => {
    const bookmarkId = Number(element.dataset.bookmarkSelectionId);
    if (!Number.isFinite(bookmarkId)) return;

    const isHit = intersects(viewportRect, element.getBoundingClientRect());
    const wasPreview = previousIds.has(bookmarkId);

    if (isHit) {
      hitIds.push(bookmarkId);
      nextPreviewIds.add(bookmarkId);
      if (!wasPreview) {
        element.dataset.selectionPreview = 'true';
      }
      return;
    }

    if (wasPreview) {
      delete element.dataset.selectionPreview;
    }
  });

  return { hitIds, nextPreviewIds };
}

export function useDragSelection({
  containerRef,
  enabled,
  itemSelector,
  onSelectionChange,
  selectionBehavior = 'freeform',
  startTargetSelector,
}: UseDragSelectionOptions) {
  const dragStateRef = useRef<DragState | null>(null);
  const lastSelectionKeyRef = useRef<string | null>(null);
  const onSelectionChangeRef = useRef(onSelectionChange);
  const previousCursorRef = useRef('');
  const previousUserSelectRef = useRef('');
  const moveLogicRef = useRef<(event: MouseEvent) => void>(() => undefined);
  const upLogicRef = useRef<(event: MouseEvent) => void>(() => undefined);
  const lastPointerRef = useRef<Point | null>(null);
  const lastPreviewIdsRef = useRef<Set<number>>(new Set());
  const [selectionRect, setSelectionRect] = useState<DragSelectionRect | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [hitCount, setHitCount] = useState(0);

  useEffect(() => {
    onSelectionChangeRef.current = onSelectionChange;
  }, [onSelectionChange]);

  const handleDocumentMouseMove = useCallback((event: MouseEvent) => {
    moveLogicRef.current(event);
  }, []);

  const handleDocumentMouseUp = useCallback((event: MouseEvent) => {
    upLogicRef.current(event);
  }, []);

  const clearPreview = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    container.querySelectorAll<HTMLElement>('[data-selection-preview="true"]').forEach((element) => {
      delete element.dataset.selectionPreview;
    });
    lastPreviewIdsRef.current = new Set();
  }, [containerRef]);

  const stopDrag = useCallback(() => {
    dragStateRef.current = null;
    lastSelectionKeyRef.current = null;
    lastPointerRef.current = null;
    setSelectionRect(null);
    setIsDragging(false);
    setHitCount(0);
    clearPreview();
    document.removeEventListener('mousemove', handleDocumentMouseMove);
    document.removeEventListener('mouseup', handleDocumentMouseUp);
    window.removeEventListener('blur', stopDrag);
    document.body.style.cursor = previousCursorRef.current;
    document.body.style.userSelect = previousUserSelectRef.current;
  }, [clearPreview, handleDocumentMouseMove, handleDocumentMouseUp]);

  const updateSelection = useCallback(
    (pointer: Point) => {
      const container = containerRef.current;
      const dragState = dragStateRef.current;
      if (!container || !dragState) return;

      const containerRect = container.getBoundingClientRect();
      const viewportRect = createSelectionViewportRect(dragState.startPoint, pointer, containerRect, selectionBehavior);
      const { hitIds, nextPreviewIds } = applyPreviewState(container, itemSelector, viewportRect, lastPreviewIdsRef.current);

      lastPreviewIdsRef.current = nextPreviewIds;
      setSelectionRect(createContainerRect(viewportRect, containerRect));
      setHitCount(hitIds.length);

      const selectionKey = `${dragState.mode}:${hitIds.join(',')}`;
      if (lastSelectionKeyRef.current === selectionKey) return;

      lastSelectionKeyRef.current = selectionKey;
      onSelectionChangeRef.current(hitIds, dragState.mode);
    },
    [containerRef, itemSelector, selectionBehavior],
  );

  const handleMouseMoveLogic = useCallback(
    (event: MouseEvent) => {
      const dragState = dragStateRef.current;
      if (!dragState) return;

      const pointer = { x: event.clientX, y: event.clientY };
      lastPointerRef.current = pointer;

      const distance = Math.hypot(pointer.x - dragState.startPoint.x, pointer.y - dragState.startPoint.y);
      if (!dragState.active && distance < DRAG_THRESHOLD) return;

      if (!dragState.active) {
        dragState.active = true;
        previousCursorRef.current = document.body.style.cursor;
        previousUserSelectRef.current = document.body.style.userSelect;
        document.body.style.cursor = 'crosshair';
        document.body.style.userSelect = 'none';
        setIsDragging(true);
      }

      event.preventDefault();
      updateSelection(pointer);
    },
    [updateSelection],
  );

  const handleMouseUpLogic = useCallback(
    (event: MouseEvent) => {
      const dragState = dragStateRef.current;
      if (!dragState) return;

      if (dragState.active) {
        event.preventDefault();
        updateSelection({ x: event.clientX, y: event.clientY });
      }

      stopDrag();
    },
    [stopDrag, updateSelection],
  );

  useEffect(() => {
    moveLogicRef.current = handleMouseMoveLogic;
    upLogicRef.current = handleMouseUpLogic;
  }, [handleMouseMoveLogic, handleMouseUpLogic]);

  useEffect(() => {
    if (!enabled) {
      stopDrag();
    }
  }, [enabled, stopDrag]);

  useEffect(
    () => () => {
      stopDrag();
    },
    [stopDrag],
  );

  useEffect(() => {
    if (!isDragging) return undefined;

    let frameId = 0;

    const step = () => {
      const container = containerRef.current;
      const dragState = dragStateRef.current;
      const pointer = lastPointerRef.current;

      if (!container || !dragState?.active || !pointer) {
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const pointerInsideX = pointer.x >= containerRect.left && pointer.x <= containerRect.right;
      const velocity = pointerInsideX ? getAutoScrollVelocity(pointer.y, containerRect) : 0;

      if (velocity !== 0) {
        const canScrollContainer = container.scrollHeight > container.clientHeight + 1;
        if (canScrollContainer) {
          container.scrollTop += velocity;
        } else {
          window.scrollBy({ top: velocity, behavior: 'auto' });
        }
        updateSelection(pointer);
      }

      frameId = window.requestAnimationFrame(step);
    };

    frameId = window.requestAnimationFrame(step);

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [containerRef, isDragging, updateSelection]);

  const onMouseDown = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (!enabled || event.button !== 0) return;

      const target = event.target as HTMLElement | null;
      if (!target || target.closest(INTERACTIVE_SELECTOR)) return;
      if (startTargetSelector && !target.closest(startTargetSelector)) return;

      dragStateRef.current = {
        active: false,
        mode: event.metaKey || event.ctrlKey || event.shiftKey ? 'append' : 'replace',
        startPoint: { x: event.clientX, y: event.clientY },
      };
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      lastSelectionKeyRef.current = null;
      document.addEventListener('mousemove', handleDocumentMouseMove);
      document.addEventListener('mouseup', handleDocumentMouseUp);
      window.addEventListener('blur', stopDrag);
      event.preventDefault();
    },
    [enabled, handleDocumentMouseMove, handleDocumentMouseUp, startTargetSelector, stopDrag],
  );

  return {
    hitCount,
    isDragging,
    onMouseDown,
    selectionRect,
  };
}
