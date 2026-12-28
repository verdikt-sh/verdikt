import { LoaderCircle, RotateCw, X } from "lucide-react";
import { type ComponentProps, useState } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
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
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null);
  if (label === "Retry") {
    return <RetryButton busy={busy} onClick={onClick} />;
  }
  return (
    <>
      <RetryButton
        busy={busy}
        icon={X}
        onClick={({ currentTarget }) => {
          setOpener(currentTarget);
        }}
      >
        {label}
      </RetryButton>
      {opener !== null && (
        <ConfirmDialog
          title="Dismiss this change?"
          description="Your version is deleted from this device. Your team keeps the newer one."
          confirmLabel="Dismiss"
          focus={{
            opener,
            moveOn: () => {
              opener.focus();
            },
          }}
          onClose={() => {
            setOpener(null);
          }}
          onConfirm={onClick}
        />
      )}
    </>
  );
}
