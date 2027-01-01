import { createHash } from "node:crypto";

import { Injectable } from "@nestjs/common";
import type {
  MaskedPlace,
  PlaceSpan,
  SearchedSecrets,
} from "@repo/core/modules/conversation-upload/domain/masked-places/masked-places.types";
import { BYTE_MASK } from "@repo/core/modules/flow-secret/domain/flow-secret/byte-mask.catalog";

const BEFORE_BYTES = 256;

const FEWEST_BEFORE_BYTES = 8;

const NOTHING = new Uint8Array();

type Found = Omit<MaskedPlace, "secret" | "size">;

function hashWithout(
  bytes: Uint8Array,
  { hidden, from }: { hidden: readonly PlaceSpan[]; from: number },
): string {
  const shown = Uint8Array.from(bytes);
  for (const { start, end } of hidden) {
    shown.fill(BYTE_MASK, start - from, end - from);
  }
  return createHash("sha256").update(shown).digest("hex");
}

function isWeak({ before }: Pick<MaskedPlace, "before">): boolean {
  const hidden = before.hidden.reduce(
    (total, { start, end }) => total + end - start,
    0,
  );
  return before.end - before.start - hidden < FEWEST_BEFORE_BYTES;
}

export class PlaceSearch {
  private readonly found = new Map<string, Found>();
  private before: Uint8Array = NOTHING;
  private read = 0;

  public constructor(public readonly secrets: SearchedSecrets) {}

  public get end(): number {
    return this.read;
  }

  public get lastRead(): Uint8Array {
    return this.before;
  }

  public add(piece: Uint8Array): void {
    const window = Buffer.concat([this.before, piece]);
    const from = this.read - this.before.length;
    const spans = this.secrets.spans(window);
    for (const span of spans) {
      const secret = window.toString("latin1", span.start, span.end);
      if (span.end > this.before.length && !this.found.has(secret)) {
        const before = this.beforeOf(span, { spans, isCut: from > 0 });
        const place = { from, window, before };
        this.found.set(secret, {
          start: from + span.start,
          end: from + span.end,
          before: this.shownBefore(place),
        });
      }
    }
    this.read += piece.length;
    const kept = 2 * this.secrets.longestForm + BEFORE_BYTES;
    this.before = Uint8Array.from(
      window.subarray(Math.max(0, window.length - kept)),
    );
  }

  public places(numberOf: (secret: string) => number): MaskedPlace[] {
    return [...this.found].map(([secret, place]) => ({
      ...place,
      secret: numberOf(secret),
      size: isWeak(place) ? this.read : null,
    }));
  }

  private beforeOf(
    span: PlaceSpan,
    { spans, isCut }: { spans: readonly PlaceSpan[]; isCut: boolean },
  ): PlaceSpan & { hidden: PlaceSpan[] } {
    let end = span.start;
    let over: PlaceSpan | null = span;
    while (over !== null) {
      end = over.start;
      const reached = end;
      over =
        spans.find((each) => each.start < reached && each.end > reached) ??
        null;
    }
    const start = Math.min(
      end,
      Math.max(isCut ? this.secrets.longestForm : 0, end - BEFORE_BYTES),
    );
    return { start, end, hidden: this.hiddenIn({ start, end }, spans) };
  }

  private hiddenIn(
    { start, end }: PlaceSpan,
    spans: readonly PlaceSpan[],
  ): PlaceSpan[] {
    const hidden: PlaceSpan[] = [];
    for (const span of spans.toSorted((a, b) => a.start - b.start)) {
      const from = Math.max(start, span.start, hidden.at(-1)?.end ?? start);
      const until = Math.min(end, span.end);
      if (from < until) {
        hidden.push({ start: from, end: until });
      }
    }
    return hidden;
  }

  private shownBefore({
    from,
    window,
    before: { start, end, hidden },
  }: {
    from: number;
    window: Uint8Array;
    before: PlaceSpan & { hidden: readonly PlaceSpan[] };
  }): MaskedPlace["before"] {
    return {
      start: from + start,
      end: from + end,
      hidden: hidden.map((each) => ({
        start: from + each.start,
        end: from + each.end,
      })),
      hash: hashWithout(window.subarray(start, end), { hidden, from: start }),
    };
  }
}

@Injectable()
export class MaskedPlaceDomainService {
  public search(secrets: SearchedSecrets): PlaceSearch {
    return new PlaceSearch(secrets);
  }

  public isMasked(secret: Uint8Array): boolean {
    return secret.every((byte) => byte === BYTE_MASK);
  }

  public secretAt(
    place: MaskedPlace,
    { bytes, size }: { bytes: Uint8Array; size: number },
  ): Uint8Array | null {
    const { before, start, end } = place;
    const isWhole = bytes.length === end - before.start;
    const isSame =
      hashWithout(bytes.subarray(0, before.end - before.start), {
        hidden: before.hidden,
        from: before.start,
      }) === before.hash;
    return isWhole && isSame && (!isWeak(place) || size === place.size)
      ? bytes.subarray(start - before.start)
      : null;
  }
}
