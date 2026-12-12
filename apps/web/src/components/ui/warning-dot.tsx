import { cn } from "~/lib/cn";

type WarningDotProps = { label?: string; className?: string };

function WarningDot({ label, className }: WarningDotProps) {
  return (
    <span
      data-slot="warning-dot"
      className={cn("size-1.5 shrink-0 rounded-full bg-warning", className)}
      {...(label === undefined
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": label })}
    />
  );
}

export { WarningDot };
