import type { LucideIcon } from "lucide-react";

import { cn } from "~/lib/cn";

export type DialogPoint = {
  icon: LucideIcon;
  text: string;
  tone?: "success" | "warning";
};

const TONES = {
  success: "text-success",
  warning: "text-warning",
} as const satisfies Record<NonNullable<DialogPoint["tone"]>, string>;

export function DialogPoints({ points }: { points: readonly DialogPoint[] }) {
  return (
    <ul className="flex flex-col gap-2 text-body">
      {points.map(({ icon: Icon, text, tone }) => (
        <li key={text} className="flex items-start gap-2.5">
          <Icon
            aria-hidden="true"
            className={cn(
              "mt-0.5 size-3.5 shrink-0",
              tone === undefined ? "text-muted-foreground" : TONES[tone],
            )}
          />
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}
