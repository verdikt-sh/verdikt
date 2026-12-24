import type { OutputRefreshAnswer, OutputState, OutputType } from "@repo/sdk";
import {
  CircleAlert,
  ExternalLink as ExternalLinkIcon,
  FileText,
  Link2,
  ScrollText,
  Type,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { ExternalLink } from "~/components/ui/external-link";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "~/components/ui/popover";
import { useCopied } from "~/hooks/use-copied";
import { useFold } from "~/hooks/use-fold";
import { useNow } from "~/hooks/use-now";
import { formatAge } from "~/lib/age";
import { writeClipboard } from "~/lib/clipboard";
import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { notify } from "~/lib/notify";
import {
  OUTPUT_TONE_CLASSES,
  OUTPUT_TONE_LABELS,
  REFRESH_FAILURE_CODES,
  type OutputChipEntry,
  outputLabel,
  outputLink,
  outputText,
} from "~/lib/output-chips";

const HOVER_OPEN_MS = 300;
const HOVER_CLOSE_MS = 150;

const TYPE_ICONS: Record<OutputType, typeof Link2> = {
  url: Link2,
  text: Type,
  file: FileText,
  summary: ScrollText,
};

type Shown = {
  state: OutputState | null;
  at: string | null;
  failure: string | null;
};

function shownOf(
  entry: OutputChipEntry,
  answer: OutputRefreshAnswer | null,
): Shown {
  if (answer === null) return { state: null, at: null, failure: null };
  if (answer.kind === "state") {
    return { state: answer.state, at: answer.at, failure: null };
  }
  return {
    state: answer.last,
    at: answer.lastAt,
    failure: messageOf(REFRESH_FAILURE_CODES[answer.reason], {
      path: entry.output.refresh ?? entry.output.key,
    }).text,
  };
}

function StatePill({ state }: { state: OutputState }) {
  if (state.state === null) return null;
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-1",
        OUTPUT_TONE_CLASSES[state.tone],
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      <span className="sr-only">{OUTPUT_TONE_LABELS[state.tone]}: </span>
      {state.state}
    </span>
  );
}

function Checks({ checks }: { checks: NonNullable<OutputState["checks"]> }) {
  const parts = [
    { mark: "✓", count: checks.passed, name: "passed", tone: "ok" },
    { mark: "○", count: checks.running, name: "running", tone: "neutral" },
    { mark: "×", count: checks.failed, name: "failed", tone: "bad" },
  ] as const;
  return (
    <span
      role="img"
      aria-label={`Checks: ${parts
        .map((part) => `${formatCount(part.count)} ${part.name}`)
        .join(", ")}`}
      className="flex shrink-0 items-center gap-1.5 tabular-nums"
    >
      {parts
        .filter((part) => part.count > 0 || part.name === "passed")
        .map((part) => (
          <span key={part.name} className={OUTPUT_TONE_CLASSES[part.tone]}>
            {`${part.mark} ${formatCount(part.count)}`}
          </span>
        ))}
    </span>
  );
}

function OutputChipFace({
  entry,
  answer,
}: {
  entry: OutputChipEntry;
  answer: OutputRefreshAnswer | null;
}) {
  const { state, failure } = shownOf(entry, answer);
  const Icon = TYPE_ICONS[entry.output.type];
  return (
    <>
      <Icon aria-hidden="true" className="text-muted-foreground" />
      <span className="sr-only">{`${entry.output.key}: `}</span>
      <span
        className={cn(
          "flex min-w-0 items-center gap-1.5",
          failure !== null && "opacity-60",
        )}
      >
        <span className="truncate">
          {state?.label ?? outputLabel(entry.output)}
        </span>
        {state !== null && <StatePill state={state} />}
        {state !== null && state.checks !== null && (
          <Checks checks={state.checks} />
        )}
      </span>
      {failure !== null && (
        <CircleAlert role="img" aria-label={failure} className="text-warning" />
      )}
      {outputLink(entry.output) !== null && (
        <ExternalLinkIcon
          aria-hidden="true"
          className="text-muted-foreground"
        />
      )}
    </>
  );
}

export function OutputChipStill({
  entry,
  answer,
}: {
  entry: OutputChipEntry;
  answer: OutputRefreshAnswer | null;
}) {
  return (
    <Badge variant="output">
      <OutputChipFace entry={entry} answer={answer} />
    </Badge>
  );
}

function CopyValue({ value }: { value: string }) {
  const { copied, markCopied } = useCopied();
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        void writeClipboard({ text: value, html: null }).then((done) => {
          if (done) markCopied();
          else notify("OUTPUT.NOT_COPIED");
        });
      }}
    >
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

function OutputText({ name, text }: { name: string; text: string }) {
  const { setElement, unfolded, overflows, toggle } = useFold();
  return (
    <>
      <pre
        ref={setElement}
        role={unfolded ? "region" : undefined}
        aria-label={unfolded ? name : undefined}
        tabIndex={unfolded ? 0 : undefined}
        className={cn(
          "font-mono text-detail-muted wrap-anywhere whitespace-pre-wrap",
          unfolded ? "max-h-60 overflow-y-auto" : "line-clamp-6",
        )}
      >
        {text}
      </pre>
      {overflows && (
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={unfolded}
          onClick={toggle}
          className="-ml-2 self-start"
        >
          {unfolded ? "Show less" : "Show more"}
        </Button>
      )}
    </>
  );
}

function OutputDetail({
  entry,
  shown,
}: {
  entry: OutputChipEntry;
  shown: Shown;
}) {
  const now = useNow();
  const link = outputLink(entry.output);
  const { output } = entry;
  return (
    <>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-detail-muted">{output.key}</p>
        <p className="flex min-w-0 items-center gap-2 text-item">
          <span className="truncate font-medium">
            {shown.state?.label ?? outputLabel(output)}
          </span>
          {shown.state !== null && <StatePill state={shown.state} />}
        </p>
        {shown.state !== null && shown.state.checks !== null && (
          <p className="text-detail-muted">
            <Checks checks={shown.state.checks} />
          </p>
        )}
        <OutputText name={output.key} text={outputText(output)} />
      </div>
      {shown.state !== null && shown.state.rows.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t pt-2 text-detail">
          {shown.state.rows.map((row, index) => (
            <div key={index} className="contents">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd
                className={cn(
                  "min-w-0 truncate",
                  row.tone !== null && OUTPUT_TONE_CLASSES[row.tone],
                )}
              >
                {row.tone !== null && (
                  <span className="sr-only">
                    {`${OUTPUT_TONE_LABELS[row.tone]}: `}
                  </span>
                )}
                {row.value ?? "—"}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {shown.failure !== null && (
        <p className="flex items-start gap-1.5 text-detail text-warning">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
          {shown.failure}
        </p>
      )}
      <p className="border-t pt-2 text-detail-muted">
        {[
          `From step ${formatCount(entry.stepIndex + 1)} · ${entry.stepId}`,
          output.refresh === null ? null : `refresh: ${output.refresh}`,
          shown.at === null ? null : formatAge(new Date(shown.at), now),
        ]
          .filter((part) => part !== null)
          .join(" · ")}
      </p>
      <div className="flex justify-end gap-2">
        <CopyValue value={output.value} />
        {link !== null && <ExternalLink href={link}>Open link</ExternalLink>}
      </div>
    </>
  );
}

function useDetail(onLook: () => void) {
  const [open, setOpen] = useState(false);
  const [byKey, setByKey] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const keep = () => window.clearTimeout(timer.current);
  const show = (withKey: boolean) => {
    keep();
    setByKey(withKey);
    setOpen(true);
    onLook();
  };
  const later = (then: () => void, ms: number) => {
    keep();
    timer.current = window.setTimeout(then, ms);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return {
    open,
    byKey,
    keep,
    show,
    close: () => setOpen(false),
    toggle: (withKey: boolean) => {
      keep();
      if (open) setOpen(false);
      else show(withKey);
    },
    enter: () => {
      if (!open) later(() => show(false), HOVER_OPEN_MS);
      else keep();
    },
    leave: () => later(() => setOpen(false), HOVER_CLOSE_MS),
  };
}

export function OutputChipButton({
  entry,
  answer,
  onLook,
}: {
  entry: OutputChipEntry;
  answer: OutputRefreshAnswer | null;
  onLook: () => void;
}) {
  const detail = useDetail(onLook);
  const place = useRef<HTMLSpanElement>(null);
  const outside = useRef(false);
  const link = outputLink(entry.output);
  const face = <OutputChipFace entry={entry} answer={answer} />;
  return (
    <Popover
      open={detail.open}
      onOpenChange={(open) => {
        if (!open) detail.close();
      }}
    >
      <PopoverAnchor
        at={() => place.current?.getBoundingClientRect() ?? new DOMRect()}
      />
      <span
        ref={place}
        className="inline-flex max-w-full min-w-0"
        onPointerEnter={detail.enter}
        onPointerLeave={detail.leave}
      >
        {link === null ? (
          <Button
            variant="output-chip"
            size="chip"
            aria-haspopup="dialog"
            aria-expanded={detail.open}
            onClick={(event) => detail.toggle(event.detail === 0)}
          >
            {face}
          </Button>
        ) : (
          <ExternalLink
            variant="chip"
            href={link}
            data-open={detail.open || undefined}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              detail.toggle(true);
            }}
          >
            {face}
          </ExternalLink>
        )}
      </span>
      <PopoverContent
        align="start"
        className="max-h-(--radix-popover-content-available-height) w-80 overflow-y-auto"
        onOpenAutoFocus={(event) => {
          if (!detail.byKey) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (detail.byKey && !outside.current) {
            place.current?.querySelector<HTMLElement>("a, button")?.focus();
          }
          outside.current = false;
        }}
        onInteractOutside={(event) => {
          const { target } = event;
          if (target instanceof Node && place.current?.contains(target)) {
            event.preventDefault();
          } else {
            outside.current = true;
          }
        }}
        onPointerEnter={detail.keep}
        onPointerLeave={detail.leave}
      >
        <OutputDetail entry={entry} shown={shownOf(entry, answer)} />
      </PopoverContent>
    </Popover>
  );
}
