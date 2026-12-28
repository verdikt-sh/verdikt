import { Check, Copy } from "lucide-react";

import { Button } from "~/components/ui/button";
import type { UnsentCopy } from "~/hooks/use-unsent-actions";

export function UnsentCopyButton({
  copy: { label, copied, onCopy },
}: {
  copy: UnsentCopy;
}) {
  const Icon = copied ? Check : Copy;
  return (
    <Button variant="ghost" size="sm" onClick={onCopy}>
      <Icon aria-hidden="true" />
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </Button>
  );
}
