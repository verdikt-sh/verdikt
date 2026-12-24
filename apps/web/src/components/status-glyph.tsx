import type { SessionStatus } from "@repo/sdk";

import { cn } from "~/lib/cn";
import {
  ROLE_CLASSES,
  SESSION_STATUS_LOOK,
  type StatusRole,
} from "~/lib/session-status";

type StatusGlyphProps = {
  status: SessionStatus;
  name?: string;
};

type StatusDotProps = React.ComponentProps<"span"> & { tone: StatusRole };

const WAVE_DOTS = [3, 7, 11];

const GLYPHS: Record<Exclude<SessionStatus, "idle">, React.ReactNode> = {
  working: (
    <span
      aria-hidden="true"
      className="glyph-wave grid size-3.5 motion-reduce:animate-pulse!"
    >
      {WAVE_DOTS.map((x) => (
        <span key={x} className="col-start-1 row-start-1 size-3.5">
          <svg viewBox="0 0 14 14" fill="currentColor" className="size-3.5">
            <circle cx={x} cy="7" r="1.3" />
          </svg>
        </span>
      ))}
    </span>
  ),
  unread: (
    <svg
      viewBox="0 0 14 14"
      fill="currentColor"
      aria-hidden="true"
      className="size-3.5"
    >
      <circle cx="7" cy="7" r="2.8" />
    </svg>
  ),
  "needs-input": (
    <svg
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      aria-hidden="true"
      className="size-3.5"
    >
      <path d="M4 2.5h6A1.75 1.75 0 0 1 11.75 4.25v3.5A1.75 1.75 0 0 1 10 9.5H7.3L4.6 12V9.5H4A1.75 1.75 0 0 1 2.25 7.75v-3.5A1.75 1.75 0 0 1 4 2.5z" />
    </svg>
  ),
  failed: (
    <svg
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden="true"
      className="size-3.5"
    >
      <path d="M3.8 3.8l6.4 6.4M10.2 3.8l-6.4 6.4" />
    </svg>
  ),
};

export function StatusGlyph({ status, name }: StatusGlyphProps) {
  if (status === "idle") return null;
  const { label, role } = SESSION_STATUS_LOOK[status];
  const shown = name ?? label ?? undefined;
  return (
    <span
      role="img"
      aria-label={shown}
      title={shown}
      className={cn(
        "inline-grid size-3.5 shrink-0 place-items-center",
        ROLE_CLASSES[role],
      )}
    >
      {GLYPHS[status]}
    </span>
  );
}

export function StatusDot({ tone, className, ...props }: StatusDotProps) {
  return (
    <span
      {...props}
      className={cn(
        "size-1.5 shrink-0 rounded-full bg-current",
        ROLE_CLASSES[tone],
        className,
      )}
    />
  );
}
