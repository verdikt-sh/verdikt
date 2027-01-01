import type { ServerConnection } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";

import { RetryButton } from "~/components/retry-button";
import { SettingLine } from "~/features/settings/components/setting-line";
import { MESSAGES, messageOf } from "~/lib/messages";

type SectionProblemProps = {
  error: unknown;
  connection: ServerConnection;
  retrying: boolean;
  onRetry: () => void;
};

export function SectionProblem({
  error,
  connection,
  retrying,
  onRetry,
}: SectionProblemProps) {
  const code = exceptionCodeOf(error);
  const isKnown =
    code === "SERVER.UNREACHABLE" ||
    code === "SERVER.TOO_OLD" ||
    code === "SERVER.NOT_ALLOWED";
  return (
    <SettingLine
      title={
        isKnown
          ? messageOf(code, {
              server: connection.server.host,
              organisation: connection.organisation.name,
            }).text
          : MESSAGES["SERVER_STORAGE.NOT_LOADED"].text
      }
    >
      <RetryButton busy={retrying} onClick={onRetry} />
    </SettingLine>
  );
}
