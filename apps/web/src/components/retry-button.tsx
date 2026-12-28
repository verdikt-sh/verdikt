import { LoaderCircle, RotateCw, X } from "lucide-react";
import type { ComponentProps } from "react";

import { Button } from "~/components/ui/button";
import type { UnsentMainAction } from "~/hooks/use-unsent-actions";

type RetryButtonProps = Omit<
  ComponentProps<typeof Button>,
  "variant" | "size" | "aria-busy" | "aria-disabled"
> & { busy: boolean; icon?: typeof RotateCw };

export function RetryButton({
  busy,
  icon = RotateCw,
  children = "Retry",
  ...props
}: RetryButtonProps) {
  const Icon = busy ? LoaderCircle : icon;
  return (
    <Button
      {...props}
      variant="outline"
      size="sm"
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
    >
      <Icon
        aria-hidden="true"
        className={
          busy ? "animate-spin motion-reduce:animate-pulse!" : undefined
        }
      />
      {children}
    </Button>
  );
}

export function UnsentMainButton({
  action: { label, busy, onClick },
}: {
  action: UnsentMainAction;
}) {
  return (
    <RetryButton
      busy={busy}
      icon={label === "Dismiss" ? X : RotateCw}
      onClick={onClick}
    >
      {label}
    </RetryButton>
  );
}
