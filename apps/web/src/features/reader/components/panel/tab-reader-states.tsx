import type { FileContent } from "@repo/sdk";
import { useEffect, useEffectEvent, useState } from "react";

import { ArchivedNote } from "~/components/app-shell/archived-page-state";
import { FileNotShown } from "~/features/reader/components/panel/file-not-shown";
import { isUnavailable } from "~/features/reader/lib/unavailable-document";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useOrganisationName } from "~/hooks/use-organisation-name";
import { messageText } from "~/lib/message-text";
import { MESSAGES } from "~/lib/messages";

function Downloading() {
  const organisation = useOrganisationName(useCurrentConnection().orgId);
  return (
    <ArchivedNote
      busy
      text={messageText("READER.DOWNLOADING", { organisation })}
    />
  );
}

export function NotLoaded({
  error,
  isAway,
  name,
}: {
  error: Error | null;
  isAway: boolean;
  name: string;
}) {
  if (error === null) {
    return isAway ? <Downloading /> : <div className="min-h-0 flex-1" />;
  }
  if (isUnavailable(error)) {
    return (
      <FileNotShown name={name} why="READER.MEMBER_DOCUMENT_UNAVAILABLE" />
    );
  }
  return (
    <p className="px-4 py-3 text-row-muted">
      {MESSAGES["FILES.NOT_LOADED"].text}
    </p>
  );
}

export function useMissingAtFirstRead(
  file: { data: FileContent | null | undefined; isFetching: boolean },
  leaveOut: () => void,
): boolean {
  const [readOnce, setReadOnce] = useState(false);
  const read = file.data !== undefined && file.data !== null;
  if (!readOnce && read && !file.isFetching) setReadOnce(true);
  const missing = file.data === null && !readOnce;
  const left = useEffectEvent(leaveOut);
  useEffect(() => {
    if (missing) left();
  }, [missing]);
  return missing;
}
