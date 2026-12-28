import type { Placement } from "@repo/passage/resolve";
import { sourceLineOf } from "@repo/passage/source-line";
import { useEffect, useEffectEvent, useState } from "react";

import type { SourceMark } from "~/features/reader/lib/anchor/line-marks";
import type { AnchorMark } from "~/features/reader/lib/anchor/paint";
import type { ReaderComments } from "~/features/reader/lib/anchor/reader-comments";
import { readerEngine } from "~/features/reader/lib/engine/reader-engine";
import type { ParsedDocument } from "~/features/reader/lib/markdown/block";
import type { ReaderView } from "~/features/reader/lib/reader-document";
import type { AnchoredThread } from "~/lib/comment-anchor";

type Threads = ReaderComments["threads"];

type Published = {
  fingerprint: string;
  placements: ReadonlyMap<string, Placement | null>;
  version: number;
};

type AnchorsInput = {
  fingerprint: string;
  parsed: ParsedDocument | "unparsable" | null;
  source: string;
  comments: ReaderComments | undefined;
  view: ReaderView;
};

type Known = ReadonlyMap<string, Placement | null>;

type Anchors = {
  marks: readonly AnchorMark[];
  sourceMarks: readonly SourceMark[];
};

const NO_ANCHORS: Anchors = { marks: [], sourceMarks: [] };

const RESENDS = 2;

function keyOf(threads: Threads): string {
  return JSON.stringify(
    threads.map(({ id, anchor }) => [
      id,
      anchor.unit,
      anchor.exact,
      anchor.prefix,
      anchor.suffix,
    ]),
  );
}

function knownOf({
  threads,
  published,
  sent,
}: {
  threads: Threads;
  published: Published | null;
  sent: ReaderComments["sent"];
}): Known | null {
  const known = new Map<string, Placement | null>();
  for (const thread of threads) {
    const placement = published?.placements.get(thread.id);
    if (placement !== undefined) known.set(thread.id, placement);
    else if (sent?.threadId === thread.id) {
      known.set(thread.id, sent.placement);
    }
  }
  return published === null && known.size === 0 && threads.length > 0
    ? null
    : known;
}

function anchoredOf({
  parsed,
  source,
  threads,
  known,
}: {
  parsed: ParsedDocument;
  source: string;
  threads: Threads;
  known: Known;
}): ReadonlyMap<string, AnchoredThread | null> {
  const anchored = new Map<string, AnchoredThread | null>();
  let lines: readonly string[] | null = null;
  for (const thread of threads) {
    const placement = known.get(thread.id);
    if (placement === undefined) continue;
    const unit =
      placement === null
        ? undefined
        : parsed.blocks[placement.block]?.units[placement.unit];
    if (placement === null || unit === undefined) {
      anchored.set(thread.id, null);
      continue;
    }
    lines ??= source.split("\n");
    anchored.set(thread.id, {
      placement,
      source: sourceLineOf({
        lines,
        unit,
        exact: thread.anchor.exact,
        start: placement.start,
      }),
    });
  }
  return anchored;
}

function placedOf({
  parsed,
  source,
  threads,
  published,
  sent,
}: {
  parsed: ParsedDocument;
  source: string;
  threads: Threads;
  published: Published | null;
  sent: ReaderComments["sent"];
}): ReadonlyMap<string, AnchoredThread | null> | null {
  const known = knownOf({ threads, published, sent });
  return known === null ? null : anchoredOf({ parsed, source, threads, known });
}

function lostOf(threads: Threads): ReadonlyMap<string, null> {
  return new Map(threads.map((thread) => [thread.id, null]));
}

function anchoredFor({
  threads,
  parsed,
  source,
  published,
  sent,
}: {
  threads: Threads | null;
  parsed: AnchorsInput["parsed"];
  source: string;
  published: Published | null;
  sent: ReaderComments["sent"];
}): ReadonlyMap<string, AnchoredThread | null> | null {
  if (threads === null || parsed === null) return null;
  if (parsed === "unparsable") return lostOf(threads);
  return placedOf({ parsed, source, threads, published, sent });
}

function anchorsOf({
  threads,
  anchored,
  view,
}: {
  threads: Threads;
  anchored: ReadonlyMap<string, AnchoredThread | null>;
  view: ReaderView;
}): Anchors {
  const shown = threads.flatMap((thread) => {
    const placed = anchored.get(thread.id) ?? null;
    return placed === null ? [] : [{ thread, placed }];
  });
  return {
    marks: shown.map(({ thread, placed }) => ({
      id: thread.id,
      placement: placed.placement,
      exact: thread.anchor.exact,
    })),
    sourceMarks:
      view === "rendered"
        ? []
        : shown.map(({ thread, placed }) => ({
            id: thread.id,
            line: placed.source.line,
            columns: placed.source.columns,
            exact: thread.anchor.exact,
          })),
  };
}

export function useAnchors({
  fingerprint,
  parsed,
  source,
  comments,
  view,
}: AnchorsInput): Anchors {
  const [published, setPublished] = useState<Published | null>(null);
  const threads = comments?.threads ?? null;
  const key = threads === null ? null : keyOf(threads);
  const current = published?.fingerprint === fingerprint ? published : null;
  const sent = comments?.sent ?? null;
  const anchored = anchoredFor({
    threads,
    parsed,
    source,
    published: current,
    sent,
  });

  const report = useEffectEvent(() => {
    if (anchored !== null) comments?.onAnchored(anchored);
  });

  const signature =
    anchored === null
      ? null
      : [fingerprint, current?.version ?? 0, sent?.threadId ?? "", key].join(
          "\n",
        );

  useEffect(() => {
    if (signature !== null) report();
  }, [signature]);

  const confirm = useEffectEvent((threadId: string) => {
    comments?.onPlaced(threadId);
  });

  const confirmed =
    sent !== null && current?.placements.has(sent.threadId) === true
      ? sent.threadId
      : null;

  useEffect(() => {
    if (confirmed !== null) confirm(confirmed);
  }, [confirmed]);

  const request = useEffectEvent(
    (asked: { fingerprint: string; document: ParsedDocument }) => {
      if (threads === null) return null;
      return readerEngine()
        .anchors({
          corpus: `anchor\n${asked.fingerprint}`,
          units: () =>
            asked.document.blocks.map((block) =>
              block.units.map((unit) => unit.text),
            ),
          anchors: threads.map((thread) => thread.anchor),
        })
        .then((placed) =>
          placed === null
            ? null
            : new Map(
                threads.map((thread, index) => [
                  thread.id,
                  placed[index] ?? null,
                ]),
              ),
        );
    },
  );

  const lost = useEffectEvent(() => lostOf(threads ?? []));

  const settled = useEffectEvent(
    () =>
      threads === null ||
      threads.every((thread) => current?.placements.has(thread.id) === true),
  );

  useEffect(() => {
    if (key === null || parsed === null || parsed === "unparsable") return;
    if (settled()) return;
    let live = true;
    const ask = (left: number): void => {
      void request({ fingerprint, document: parsed })?.then((placements) => {
        if (!live) return;
        if (placements === null && left > 0) {
          ask(left - 1);
          return;
        }
        setPublished((previous) => ({
          fingerprint,
          placements: placements ?? lost(),
          version: (previous?.version ?? 0) + 1,
        }));
      });
    };
    ask(RESENDS);
    return () => {
      live = false;
    };
  }, [fingerprint, parsed, key]);

  if (threads === null || anchored === null) return NO_ANCHORS;
  return anchorsOf({ threads, anchored, view });
}
