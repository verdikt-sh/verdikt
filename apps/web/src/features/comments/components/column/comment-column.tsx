import type { CommentThread } from "@repo/sdk";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { useCommentAuthor, useResolvedThreads } from "~/api/comment.queries";
import type { CommentSurface } from "~/components/app-shell/comment-surface";
import { ColumnFooter } from "~/features/comments/components/column/column-footer";
import { ColumnHeader } from "~/features/comments/components/column/column-header";
import { DraftComposer } from "~/features/comments/components/thread/draft-composer";
import {
  useColumnHeightActions,
  useColumnHeights,
} from "~/features/comments/hooks/use-column-heights";
import { useCopyAll } from "~/features/comments/hooks/use-copy-all";
import { useReopenThread } from "~/features/comments/hooks/use-reopen-thread";
import { useSurfaceThreads } from "~/features/comments/hooks/use-surface-threads";
import {
  type CommentWrites,
  useThreadCard,
} from "~/features/comments/hooks/use-thread-card";
import {
  type CardState,
  cardsInBand,
  DRAFT_CARD,
  type PlacedCard,
  placeCards,
} from "~/features/comments/lib/column-cards";
import { useColumnGeometry } from "~/hooks/use-comment-column";
import {
  useCommentDraft,
  useCommentViewActions,
  useSelectedThread,
} from "~/hooks/use-comment-view";
import { useNow } from "~/hooks/use-now";
import type { ColumnBand } from "~/lib/comment-anchor";

type CommentColumnProps = {
  surface: CommentSurface;
  host: HTMLElement;
  writes: CommentWrites;
};

type ColumnCardKey = { id: string; state: CardState };

type CardWatch = {
  observe: (element: Element, card: ColumnCardKey) => void;
  unobserve: (element: Element) => void;
};

const MOVE_MS = 160;

const CARD_OR_CONTROL = [
  "[data-column-card]",
  '[role="article"]',
  "button",
  "a[href]",
  "input",
  "textarea",
  "select",
  "[contenteditable]",
  '[role="button"]',
  '[role="menuitem"]',
].join(", ");

function cardWatch(
  onSizes: (sizes: (ColumnCardKey & { height: number })[]) => void,
): CardWatch {
  const cards = new Map<Element, ColumnCardKey>();
  let observer: ResizeObserver | null = null;
  const sizesOf = (entries: readonly ResizeObserverEntry[]) =>
    entries.flatMap(({ target, borderBoxSize }) => {
      const card = cards.get(target);
      if (card === undefined) return [];
      const height =
        borderBoxSize[0]?.blockSize ?? target.getBoundingClientRect().height;
      return [{ ...card, height }];
    });
  return {
    observe: (element, card) => {
      if (typeof ResizeObserver === "undefined") return;
      observer ??= new ResizeObserver((entries) => {
        onSizes(sizesOf(entries));
      });
      cards.set(element, card);
      observer.observe(element);
    },
    unobserve: (element) => {
      cards.delete(element);
      observer?.unobserve(element);
      if (cards.size > 0) return;
      observer?.disconnect();
      observer = null;
    },
  };
}

function CardSlot({
  id,
  state,
  top,
  watch,
  children,
}: ColumnCardKey & { top: number; watch: CardWatch; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    watch.observe(element, { id, state });
    return () => {
      watch.unobserve(element);
    };
  }, [watch, id, state]);
  return (
    <div
      ref={ref}
      data-column-card={id}
      data-state={state}
      className="absolute top-0 left-0 w-72 translate-y-(--card-top) duration-160 group-data-moving/column:transition-transform"
      style={{ "--card-top": `${top}px` }}
    >
      {children}
    </div>
  );
}

function BandCards({
  cards,
  band,
  pinned,
  watch,
  card,
}: {
  cards: readonly PlacedCard<CommentThread>[];
  band: ColumnBand | null;
  pinned: string | null;
  watch: CardWatch;
  card: ReturnType<typeof useThreadCard>;
}) {
  if (band === null) return null;
  return cardsInBand({ cards, band, pinned }).map(({ thread, state, top }) => (
    <CardSlot
      key={thread.id}
      id={thread.id}
      state={state}
      top={top}
      watch={watch}
    >
      {card({ thread, outdated: false, raised: true })}
    </CardSlot>
  ));
}

function useMovingCards(root: HTMLElement | null, pinned: string | null): void {
  const previous = useRef(pinned);
  useLayoutEffect(() => {
    if (root === null || previous.current === pinned) return;
    previous.current = pinned;
    root.setAttribute("data-moving", "");
    const timer = setTimeout(() => {
      root.removeAttribute("data-moving");
    }, MOVE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [root, pinned]);
}

function useDeselectOnEmptyClick(
  root: HTMLElement | null,
  surface: CommentSurface,
): void {
  const selected = useSelectedThread(surface.key);
  const { select } = useCommentViewActions();
  const deselect = useEffectEvent((event: MouseEvent) => {
    const { target } = event;
    if (selected === null || !(target instanceof Element)) return;
    if (target.closest(CARD_OR_CONTROL) !== null) return;
    select(surface.key, null);
  });
  useEffect(() => {
    if (root === null) return;
    const click = (event: MouseEvent) => {
      deselect(event);
    };
    root.addEventListener("click", click);
    return () => {
      root.removeEventListener("click", click);
    };
  }, [root]);
}

function useHeightWatch(key: string): CardWatch {
  const { measure, forget } = useColumnHeightActions();
  const [watch] = useState(() =>
    cardWatch((sizes) => {
      measure(key, sizes);
    }),
  );
  useEffect(
    () => () => {
      forget(key);
    },
    [forget, key],
  );
  return watch;
}

function useFooterRoom(): [(footer: HTMLDivElement | null) => void, number] {
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(0);
  useEffect(() => {
    if (footer === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      setRoom(
        entry?.borderBoxSize[0]?.blockSize ??
          footer.getBoundingClientRect().height,
      );
    });
    observer.observe(footer);
    return () => {
      observer.disconnect();
    };
  }, [footer]);
  return [setFooter, footer === null ? 0 : room];
}

export function CommentColumn({ surface, host, writes }: CommentColumnProps) {
  const { threads, outdated } = useSurfaceThreads(surface);
  const resolved = useResolvedThreads(surface.taskId, surface.path);
  const selected = useSelectedThread(surface.key);
  const draft = useCommentDraft(surface.key);
  const author = useCommentAuthor();
  const geometry = useColumnGeometry(surface.key);
  const heights = useColumnHeights(surface.key);
  const card = useThreadCard({ surface, writes });
  const reopen = useReopenThread({ surface, writes });
  const copyAll = useCopyAll(surface);
  const now = useNow();
  const watch = useHeightWatch(surface.key);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [onFooter, footerRoom] = useFooterRoom();
  useDeselectOnEmptyClick(root, surface);

  const composing = draft !== null && author !== null;
  const tops = geometry?.tops;
  const draftTop = composing ? (geometry?.draft ?? null) : null;
  const placed = placeCards({
    threads,
    placed: surface.placed,
    tops,
    selected,
    heights,
    draft: draftTop,
  });
  useMovingCards(root, placed.pinned);

  return createPortal(
    <div
      ref={setRoot}
      role="complementary"
      aria-label="Comments"
      className="group/column relative flex size-full min-h-[calc(max(100%,var(--cards-end))+var(--footer-room))] flex-col"
      style={{
        "--cards-end": `${placed.extent}px`,
        "--footer-room": `${footerRoom}px`,
      }}
    >
      <ColumnHeader count={threads.length} onCopyAll={copyAll} />
      {threads.length === 0 && draft === null ? (
        <p className="absolute top-12 right-5 left-1 text-row-muted">
          No comments yet. Select a passage in the document, then Comment.
        </p>
      ) : null}
      <BandCards
        cards={placed.cards}
        band={geometry?.band ?? null}
        pinned={placed.pinned}
        watch={watch}
        card={card}
      />
      {placed.draft !== null && author !== null ? (
        <CardSlot id={DRAFT_CARD} state="open" top={placed.draft} watch={watch}>
          <DraftComposer surface={surface} author={author} writes={writes} />
        </CardSlot>
      ) : null}
      <ColumnFooter
        ref={onFooter}
        outdated={outdated}
        resolved={resolved}
        now={now}
        onReopen={reopen}
      >
        {(thread) => card({ thread, outdated: true })}
      </ColumnFooter>
    </div>,
    host,
  );
}
