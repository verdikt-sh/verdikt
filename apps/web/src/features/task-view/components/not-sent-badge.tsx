import { Badge } from "~/components/ui/badge";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

export function NotSentBadge({ text }: { text: string | null }) {
  return text === null ? null : (
    <Badge variant="caution" title={text}>
      {UNSENT_TEXTS.mark}
    </Badge>
  );
}
