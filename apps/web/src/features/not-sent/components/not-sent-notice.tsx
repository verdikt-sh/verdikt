import { CloudOff } from "lucide-react";

import { Banner } from "~/components/ui/banner";
import { type NotSent, notSentTitle, waitingSaid } from "~/lib/unsent-item";

type NotSentNoticeProps = {
  notSent: NotSent;
  retrying: boolean;
  onRetry: () => void;
};

export function NotSentNotice({
  notSent,
  retrying,
  onRetry,
}: NotSentNoticeProps) {
  const said = waitingSaid(notSent);
  if (said === null) {
    return null;
  }
  if (notSent.offline || !notSent.trouble) {
    return (
      <p role="status" className="px-4 pt-3 text-item-detail-muted">
        {said}
      </p>
    );
  }
  return (
    <Banner
      tone="warning"
      role="status"
      fit="wrap"
      icon={<CloudOff aria-hidden="true" className="text-warning" />}
      title={`${notSentTitle(notSent)}.`}
      note={said}
      actions={[{ label: "Retry", busy: retrying, onClick: onRetry }]}
    />
  );
}
