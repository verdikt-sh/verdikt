import type { RestoreRun } from "@repo/sdk";
import { Check, LoaderCircle, X } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/cn";
import { messageOf } from "~/lib/messages";
import { baseName } from "~/lib/missing-worktree";
import type { RestoreStepState, RestoreStepView } from "~/lib/restore-steps";

type RestoreProgressProps = {
  variant: RestoreRun["kind"];
  base: string | null;
  onCheckout?: boolean;
  steps: RestoreStepView[];
  log?: ReactNode;
  actions?: ReactNode;
};

type Heading = { title: string; subtitle: string };

const STATE_TEXT: Readonly<Record<RestoreStepState, string>> = {
  done: "Done: ",
  now: "In progress: ",
  failed: "Failed: ",
  next: "Not started: ",
};

const LABEL_STYLE: Readonly<Record<RestoreStepState, string>> = {
  done: "text-item-title",
  now: "text-item-title",
  failed: "text-item-title",
  next: "text-body-muted",
};

const DETAIL_STYLE: Readonly<Record<RestoreStepState, string>> = {
  done: "mt-0.5 truncate text-item-detail-muted",
  now: "mt-0.5 truncate text-item-detail-muted",
  failed: "mt-0.5 text-item-detail-muted",
  next: "mt-0.5 truncate text-item-detail-muted opacity-70",
};

function headingOf({
  variant,
  base,
  onCheckout,
}: Required<
  Pick<RestoreProgressProps, "variant" | "base" | "onCheckout">
>): Heading {
  if (onCheckout) {
    const { text, detail } = messageOf("RESTORE.CHECKOUT_TASK");
    return { title: text, subtitle: detail };
  }
  switch (variant) {
    case "task": {
      const { text, detail } = messageOf("RESTORE.TASK");
      return { title: text, subtitle: detail };
    }
    case "worktree": {
      const { text, detail } = messageOf("RESTORE.WORKTREE");
      return { title: text, subtitle: detail };
    }
    case "new-worktree": {
      const { text, detail } = messageOf("RESTORE.NEW_WORKTREE", {
        base: baseName(base),
      });
      return { title: text, subtitle: detail };
    }
  }
}

function Mark({ state }: { state: RestoreStepState }) {
  switch (state) {
    case "done":
      return (
        <span className="flex size-4.5 items-center justify-center rounded-full bg-success text-background">
          <Check aria-hidden="true" className="size-3" strokeWidth={3} />
        </span>
      );
    case "now":
      return (
        <LoaderCircle
          aria-hidden="true"
          className="size-4 animate-spin text-foreground motion-reduce:animate-pulse!"
        />
      );
    case "failed":
      return (
        <span className="flex size-4.5 items-center justify-center rounded-full bg-destructive/15 text-destructive">
          <X aria-hidden="true" className="size-3" strokeWidth={3} />
        </span>
      );
    case "next":
      return <span className="size-2 rounded-full border border-input" />;
  }
}

export function RestoreProgress({
  variant,
  base,
  onCheckout = false,
  steps,
  log = null,
  actions = null,
}: RestoreProgressProps) {
  const heading = headingOf({ variant, base, onCheckout });
  return (
    <section
      role="status"
      aria-label="Restoring"
      className="min-h-0 flex-1 overflow-y-auto"
    >
      <div className="mx-auto w-full max-w-140 px-8 pt-notice pb-10">
        <p className="text-title">{heading.title}</p>
        <p className="mt-1.5 text-body-muted">{heading.subtitle}</p>
        <ol className="mt-6">
          {steps.map(({ step, state, label, detail }, order) => (
            <li
              key={step}
              data-state={state}
              className="relative flex gap-3 pb-5 last:pb-0"
            >
              {order < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-5 bottom-0 left-2.5 w-px -translate-x-1/2",
                    state === "done" ? "bg-success/40" : "bg-border",
                  )}
                />
              )}
              <span className="flex size-5 shrink-0 items-center justify-center">
                <Mark state={state} />
              </span>
              <div className="min-w-0 flex-1">
                <p className={LABEL_STYLE[state]}>
                  <span className="sr-only">{STATE_TEXT[state]}</span>
                  {label}
                </p>
                {detail !== null && (
                  <p className={DETAIL_STYLE[state]}>
                    {detail.map(({ text, code }, at) =>
                      code ? (
                        <code key={at} className="font-mono text-detail-muted">
                          {text}
                        </code>
                      ) : (
                        text
                      ),
                    )}
                  </p>
                )}
                {step === "launch" && state === "now" && log !== null && (
                  <div className="mt-2 flex max-h-40 flex-col overflow-hidden rounded-md border">
                    {log}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
        {actions !== null && (
          <div className="mt-5 flex items-center gap-3">{actions}</div>
        )}
      </div>
    </section>
  );
}
