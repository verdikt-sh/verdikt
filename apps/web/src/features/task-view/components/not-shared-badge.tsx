import { Badge } from "~/components/ui/badge";

export function NotSharedBadge({ text }: { text: string | null }) {
  return text === null ? null : (
    <Badge variant="hint" title={text}>
      Not shared
    </Badge>
  );
}
