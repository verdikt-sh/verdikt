import { useQuery } from "@tanstack/react-query";

import { Page, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { AgentFiles } from "~/features/settings/components/agent-files";
import { CommonText } from "~/features/settings/components/common-text";
import { SessionAdditions } from "~/features/settings/components/session-additions";
import { useDefaultEditorName } from "~/hooks/use-open-path";
import {
  agentInstructionQuery,
  sessionAdditionsQuery,
} from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

export function AgentInstructionContainer() {
  const instruction = useQuery(agentInstructionQuery());
  const additions = useQuery(sessionAdditionsQuery());
  const editor = useDefaultEditorName() ?? "your editor";
  return (
    <Page>
      <PageHeader
        title="Text given to agents"
        description="Verdikt adds text to the sessions it starts. It survives compaction, and your skills and settings stay untouched."
      />
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-3">
          <p className="text-intro-muted">
            A session reads, in this order: the common text, then the addition
            for its type, then the project's files.
          </p>
          {instruction.isPending && <LoadingIndicator />}
          {instruction.isError && (
            <p className="text-row-muted">
              {MESSAGES["AGENT_INSTRUCTION.NOT_LOADED"].text}
            </p>
          )}
          {instruction.isSuccess && (
            <CommonText
              text={instruction.data.text}
              lines={instruction.data.lines}
            />
          )}
        </div>
        {additions.isPending && <LoadingIndicator />}
        {additions.isError && (
          <p className="text-row-muted">
            {MESSAGES["SESSION_ADDITIONS.NOT_LOADED"].text}
          </p>
        )}
        {additions.isSuccess && (
          <SessionAdditions additions={additions.data.additions} />
        )}
        <div className="border-t pt-6">
          <AgentFiles
            onOpenFailed={(error) => {
              notifyFailure(error, {
                code: "UNEXPECTED",
                values: { name: editor },
              });
            }}
          />
        </div>
      </div>
    </Page>
  );
}
