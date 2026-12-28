import { CloudOff } from "lucide-react";

import { Banner } from "~/components/ui/banner";
import { type UnsentCounts, unsentSummary } from "~/lib/unsent-item";

type NotSentNoticeProps = {
  unsent: UnsentCounts;
  retrying: boolean;
  onRetry: () => void;
};

export function NotSentNotice({
  unsent,
  retrying,
  onRetry,
}: NotSentNoticeProps) {
  const { title, said } = unsentSummary(unsent);
  return (
    <Banner
      tone="warning"
      role="status"
      fit="wrap"
      icon={<CloudOff aria-hidden="true" className="text-warning" />}
      title={`${title}.`}
      note={said}
      actions={
        unsent.trouble && !unsent.offline
          ? [{ label: "Retry", busy: retrying, onClick: onRetry }]
          : []
      }
    />
  );
}
