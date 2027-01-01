import { Button } from "~/components/ui/button";
import type { FirstShown } from "~/hooks/use-first-shown";
import { formatCount } from "~/lib/format";

export function ShowAllToggle({
  of,
  toggle,
}: {
  of: string;
  toggle: FirstShown<unknown>["toggle"];
}) {
  return toggle === null ? null : (
    <Button
      variant="ghost"
      size="xs"
      aria-expanded={toggle.isWhole}
      onClick={toggle.onToggle}
    >
      {toggle.isWhole
        ? "Show fewer"
        : `Show all ${formatCount(toggle.total)} ${of}`}
    </Button>
  );
}
