import type { DiffLine } from "@repo/passage/diff-lines";
import { ArrowUpRight, FileCode } from "lucide-react";
import { useRef } from "react";

import { Button } from "~/components/ui/button";
import { SafeHtml } from "~/features/reader/components/markdown/safe-html";
import { TokenLine } from "~/features/reader/components/token-line";
import { useNearSlices } from "~/features/reader/hooks/use-near-slices";
import { useTokens } from "~/features/reader/hooks/use-tokens";
import type {
  ColouringInput,
  DiffSide,
} from "~/features/reader/lib/engine/engine-protocol";
import { languageOf } from "~/features/reader/lib/highlight/languages";
import type { Block } from "~/features/reader/lib/markdown/block";
import {
  type DiffPrograms,
  diffPrograms,
  openingLine,
} from "~/features/reader/lib/markdown/diff-programs";
import {
  opensIn,
  type ReaderLinks,
  type ResolvedPaths,
} from "~/features/reader/lib/reader-document";

type ChangeCardProps = {
  block: Extract<Block, { kind: "change" }>;
  targets: ResolvedPaths;
  links: ReaderLinks;
  fingerprint: string;
  index: number;
};

type SideTokens = Record<DiffSide, Uint32Array | null>;

const MIN_DIGITS = 2;

const SLICE_LINES = 100;

const SLICED_ABOVE = 400;

function digitsOf(lines: readonly DiffLine[]): number {
  const widest = Math.max(
    0,
    ...lines.map((line) => Math.max(line.before ?? 0, line.after ?? 0)),
  );
  return Math.max(MIN_DIGITS, String(widest).length);
}

function gutterOf(line: DiffLine, digits: number): string {
  const side = (number: number | null) =>
    (number === null ? "" : String(number)).padStart(digits);
  return `${side(line.before)} ${side(line.after)}`;
}

function DiffBody({
  lines,
  rows,
  tokens,
}: {
  lines: readonly DiffLine[];
  rows: DiffPrograms["rows"];
  tokens: SideTokens;
}) {
  const digits = digitsOf(lines);
  const slices =
    lines.length > SLICED_ABOVE ? Math.ceil(lines.length / SLICE_LINES) : 0;
  const diff = useRef<HTMLPreElement>(null);
  useNearSlices(diff, slices);
  const drawn = lines.map((line, index) => {
    const end = index < lines.length - 1 ? "\n" : "";
    const row = rows[index] ?? null;
    return (
      <span
        key={index}
        data-line={line.kind}
        data-gutter={gutterOf(line, digits)}
      >
        {line.kind === "hunk" ? null : (
          <span data-mark="">{line.text.slice(0, 1)}</span>
        )}
        {row === null ? (
          line.text
        ) : (
          <TokenLine
            text={line.text.slice(1)}
            tokens={tokens[row.side]}
            line={row.line}
          />
        )}
        {end}
      </span>
    );
  });
  return (
    <pre ref={diff} data-diff="">
      <code>
        {slices === 0
          ? drawn
          : Array.from({ length: slices }, (_, slice) => (
              <span key={slice} data-slice="">
                {drawn.slice(slice * SLICE_LINES, (slice + 1) * SLICE_LINES)}
              </span>
            ))}
      </code>
    </pre>
  );
}

export function ChangeCard({
  block,
  targets,
  links,
  fingerprint,
  index,
}: ChangeCardProps) {
  const resolved = targets.get(block.path);
  const language = languageOf(block.path);
  const programs = diffPrograms(block.diff);
  const colouring = (side: DiffSide): ColouringInput | null =>
    language === null
      ? null
      : {
          fingerprint,
          target: { kind: "diff", index, side },
          language,
          code: programs[side],
        };
  const tokens: SideTokens = {
    before: useTokens(colouring("before")),
    after: useTokens(colouring("after")),
  };
  return (
    <section aria-label={`Changes to ${block.path}`} data-change-card="">
      <div data-change-head="">
        <FileCode
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground"
        />
        <div className="min-w-0 flex-1" title={block.path}>
          <SafeHtml
            owner={block}
            part="heading"
            html={block.headingHtml}
            targets={targets}
          />
        </div>
        <span
          data-find-skip=""
          className="flex shrink-0 items-center gap-1.5 font-mono text-detail tabular-nums"
        >
          {block.added > 0 ? (
            <span className="text-diff-added-foreground">+{block.added}</span>
          ) : null}
          {block.removed > 0 ? (
            <span className="text-diff-removed-foreground">
              −{block.removed}
            </span>
          ) : null}
        </span>
        {resolved === undefined ? null : (
          <Button
            variant="ghost-muted"
            size="xs"
            className="-mr-1"
            title={opensIn(resolved.target, links.editorName)}
            onClick={() => {
              links.onOpenPath(resolved, openingLine(block.diff));
            }}
          >
            Open file
            <ArrowUpRight aria-hidden="true" />
          </Button>
        )}
      </div>
      {block.notesHtml.map((html, note) => (
        <SafeHtml
          key={note}
          owner={block}
          part={`note-${note}`}
          html={html}
          targets={targets}
        />
      ))}
      <div className="relative">
        <DiffBody lines={block.diff} rows={programs.rows} tokens={tokens} />
        <span
          data-comment-slot=""
          data-find-skip=""
          className="absolute top-1.5 right-2.5 flex"
        />
      </div>
    </section>
  );
}
