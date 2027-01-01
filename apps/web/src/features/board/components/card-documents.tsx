import type { CardDocuments as Documents } from "@repo/sdk";
import { Check, Cloud, CloudOff } from "lucide-react";
import { useState } from "react";

import { UploadingSpinner } from "~/components/uploading-spinner";
import { useNow } from "~/hooks/use-now";
import { stayText } from "~/lib/document-stay";
import { formatStoredBytes } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

type CardDocumentsProps = { documents: Documents; offline: boolean };

const LINE_CLASSES = "flex min-w-0 items-center gap-1 whitespace-nowrap";

function Away({ bytes, offline }: { bytes: number; offline: boolean }) {
  const Icon = offline ? CloudOff : Cloud;
  const { text } = messageOf(
    offline ? "MEMBER_DOCUMENTS.CARD_UNREACHABLE" : "MEMBER_DOCUMENTS.AWAY",
    { device: THIS_DEVICE.device },
  );
  return (
    <span title={text} className={LINE_CLASSES}>
      <Icon aria-hidden="true" className="size-3 shrink-0" />
      <span className="sr-only">{text}: </span>
      {formatStoredBytes(bytes)}
    </span>
  );
}

export function CardDocuments({ documents, offline }: CardDocumentsProps) {
  const now = useNow();
  const { awayBytes, isLoading } = documents;
  const isElsewhere = isLoading || awayBytes > 0;
  const [wasElsewhere, setWasElsewhere] = useState(isElsewhere);
  if (isElsewhere && !wasElsewhere) {
    setWasElsewhere(true);
  }
  if (isLoading) {
    return (
      <span className={LINE_CLASSES}>
        <UploadingSpinner className="size-3" />
        {messageOf("MEMBER_DOCUMENTS.DOWNLOADING").text}
      </span>
    );
  }
  if (awayBytes > 0) {
    return <Away bytes={awayBytes} offline={offline} />;
  }
  if (!wasElsewhere) {
    return null;
  }
  const stay = stayText(documents, now);
  return (
    <span title={stay} className={LINE_CLASSES}>
      <Check aria-hidden="true" className="size-3 shrink-0" />
      <span className="truncate">{stay}</span>
    </span>
  );
}
