import { Badge } from "~/components/ui/badge";

export function LocalDraftBadge() {
  return (
    <Badge
      variant="caution"
      title="Not on the base ref yet: only this working tree has it."
    >
      Local draft
    </Badge>
  );
}
