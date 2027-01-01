import { Injectable } from "@nestjs/common";
import { BYTE_MASK } from "@repo/core/modules/flow-secret/domain/flow-secret/byte-mask.catalog";

export const MASK = "••••";

const BASE64_OFFSETS = [0, 1, 2] as const;
const BITS_PER_BYTE = 8;
const BITS_PER_BASE64_CHAR = 6;
const SHORTEST_FORM = 4;
const SHORTEST_CUT_FORM = 4;
const OUT_OF_ASCII = /[^ -~]/g;
const HEX = 16;
const ESCAPED_DIGITS = 4;

export interface MaskedValue {
  name: string | null;
  value: string;
}

export interface ByteSpan {
  start: number;
  end: number;
}

export interface SecretMask {
  longestForm: number;
  text: (text: string) => string;
  cutAt: (text: string) => number;
  bytes: (bytes: Uint8Array) => Uint8Array;
  spans: (bytes: Uint8Array) => ByteSpan[];
}

interface Form {
  form: string;
  shown: string;
}

interface Span extends ByteSpan {
  shown: string;
}

function urlSafe(base64: string): string {
  return base64.replaceAll("+", "-").replaceAll("/", "_");
}

function base64Forms(value: string): string[] {
  const bytes = Buffer.from(value, "utf8");
  return BASE64_OFFSETS.flatMap((offset) => {
    const shifted = Buffer.concat([Buffer.alloc(offset), bytes]);
    const padded = shifted.toString("base64");
    const start = Math.ceil((offset * BITS_PER_BYTE) / BITS_PER_BASE64_CHAR);
    const end = Math.floor(
      (shifted.length * BITS_PER_BYTE) / BITS_PER_BASE64_CHAR,
    );
    const inner = padded.slice(start, end);
    const whole = offset === 0 ? [padded] : [];
    return [...whole, inner].flatMap((form) => [form, urlSafe(form)]);
  });
}

function asciiEscaped(json: string, hexOf: (hex: string) => string): string {
  return json.replaceAll(
    OUT_OF_ASCII,
    (unit) =>
      `\\u${hexOf(unit.charCodeAt(0).toString(HEX).padStart(ESCAPED_DIGITS, "0"))}`,
  );
}

function formsOf(value: string): string[] {
  const json = JSON.stringify(value).slice(1, -1);
  const forms = [
    value,
    json,
    asciiEscaped(json, (hex) => hex),
    asciiEscaped(json, (hex) => hex.toUpperCase()),
    encodeURIComponent(value),
    ...base64Forms(value),
  ];
  return [...new Set(forms)].filter((form) => form.length >= SHORTEST_FORM);
}

function cutTailOf(haystack: string, { form, shown }: Form): Span | null {
  const longest = Math.min(form.length - 1, haystack.length);
  for (let size = longest; size >= SHORTEST_CUT_FORM; size -= 1) {
    if (haystack.endsWith(form.slice(0, size))) {
      return { start: haystack.length - size, end: haystack.length, shown };
    }
  }
  return null;
}

function merged(spans: readonly Span[]): Span[] {
  const sorted = spans.toSorted(
    (left, right) => left.start - right.start || right.end - left.end,
  );
  const groups: Span[] = [];
  for (const span of sorted) {
    const last = groups.at(-1);
    if (last !== undefined && span.start < last.end) {
      last.end = Math.max(last.end, span.end);
    } else {
      groups.push({ ...span });
    }
  }
  return groups;
}

function everySpanIn(
  haystack: string,
  { forms, cut }: { forms: readonly Form[]; cut: boolean },
): Span[] {
  const spans: Span[] = [];
  for (const form of forms) {
    let at = haystack.indexOf(form.form);
    while (at !== -1) {
      spans.push({ start: at, end: at + form.form.length, shown: form.shown });
      at = haystack.indexOf(form.form, at + 1);
    }
    const tail = cut ? cutTailOf(haystack, form) : null;
    if (tail !== null) {
      spans.push(tail);
    }
  }
  return spans;
}

function spansIn(
  haystack: string,
  search: { forms: readonly Form[]; cut: boolean },
): Span[] {
  return merged(everySpanIn(haystack, search));
}

function shownText(text: string, forms: readonly Form[]): string {
  let shown = "";
  let from = 0;
  for (const span of spansIn(text, { forms, cut: false })) {
    shown += `${text.slice(from, span.start)}${span.shown}`;
    from = span.end;
  }
  return `${shown}${text.slice(from)}`;
}

function safeCut(text: string, forms: readonly Form[]): number {
  const longest = Math.max(0, ...forms.map(({ form }) => form.length));
  let at = Math.max(0, text.length - Math.max(0, longest - 1));
  for (const span of spansIn(text, { forms, cut: false })) {
    if (span.start < at && at < span.end) {
      at = span.end;
    }
  }
  return at;
}

function maskedBytes(bytes: Uint8Array, forms: readonly Form[]): Uint8Array {
  const masked = Buffer.from(bytes);
  const haystack = masked.toString("latin1");
  for (const span of spansIn(haystack, { forms, cut: true })) {
    masked.fill(BYTE_MASK, span.start, span.end);
  }
  return masked;
}

@Injectable()
export class SecretMaskDomainService {
  public maskOf(values: readonly MaskedValue[]): SecretMask {
    const shownOf = new Map<string, string>();
    for (const { name, value } of values) {
      const shown = name === null ? MASK : `${MASK} ${name}`;
      for (const form of formsOf(value)) {
        if (!shownOf.has(form) || name !== null) {
          shownOf.set(form, shown);
        }
      }
    }
    const forms = [...shownOf].map(([form, shown]) => ({ form, shown }));
    const byteForms = forms.map(({ form, shown }) => ({
      form: Buffer.from(form, "utf8").toString("latin1"),
      shown,
    }));
    return {
      longestForm: Math.max(0, ...byteForms.map(({ form }) => form.length)),
      text: (text) => shownText(text, forms),
      cutAt: (text) => safeCut(text, forms),
      bytes: (bytes) => maskedBytes(bytes, byteForms),
      spans: (bytes) =>
        everySpanIn(Buffer.from(bytes).toString("latin1"), {
          forms: byteForms,
          cut: false,
        }).map(({ start, end }) => ({ start, end })),
    };
  }
}
