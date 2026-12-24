import { ChevronDown, ChevronUp } from "lucide-react";

import { Button } from "~/components/ui/button";

type ShowMoreProps = { unfolded: boolean; onToggle: () => void };

export function ShowMore({ unfolded, onToggle }: ShowMoreProps) {
  const Chevron = unfolded ? ChevronUp : ChevronDown;
  return (
    <Button
      variant="ghost-muted"
      size="xs"
      aria-expanded={unfolded}
      onClick={onToggle}
    >
      <Chevron aria-hidden="true" data-icon="inline-start" />
      {unfolded ? "Show less" : "Show more"}
    </Button>
  );
}
