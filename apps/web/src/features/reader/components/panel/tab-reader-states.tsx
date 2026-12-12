import type { FileContent } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useEffect, useEffectEvent, useState } from "react";

import { FileNotShown } from "~/features/reader/components/panel/file-not-shown";
import type { ReaderSource } from "~/features/reader/lib/reader-document";
import { MESSAGES } from "~/lib/messages";

export function NotLoaded({
  error,
  source,
  name,
}: {
  error: Error | null;
  source: ReaderSource;
  name: string;
}) {
  if (error === null) return <div className="min-h-0 flex-1" />;
  if (
    source.kind === "member" &&
    exceptionCodeOf(error) === "TEAM.DOCUMENT_UNAVAILABLE"
  ) {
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
