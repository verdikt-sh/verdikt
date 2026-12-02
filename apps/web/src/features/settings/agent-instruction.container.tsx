import { useQuery } from "@tanstack/react-query";

import { Page, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Card } from "~/components/ui/card";
import { agentInstructionQuery } from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";

const TITLE = "Text given to agents";

export function AgentInstructionContainer() {
  const instruction = useQuery(agentInstructionQuery());
  return (
    <Page height="fill">
      <PageHeader
        title={TITLE}
        description="Verdikt adds this text to every session. It survives compaction, and your skills and settings stay untouched."
      />
      {instruction.isPending && <LoadingIndicator />}
      {instruction.isError && (
        <p className="text-row-muted">
          {MESSAGES["AGENT_INSTRUCTION.NOT_LOADED"].text}
        </p>
      )}
      {instruction.isSuccess && (
        <>
          <Card tone="code" size="snippet" className="min-h-32">
            <pre
              role="region"
              aria-label={TITLE}
              tabIndex={0}
              className="min-h-0 overflow-auto px-3 py-2.5 font-mono text-command text-code-foreground"
            >
              {instruction.data.text}
            </pre>
          </Card>
          <p className="mt-2 text-note-muted">Read only.</p>
        </>
      )}
    </Page>
  );
}
