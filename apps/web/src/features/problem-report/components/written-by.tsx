import type { ReportWriter } from "@repo/sdk";

import { Button } from "~/components/ui/button";

type WrittenByProps = {
  agent: string;
  writer: ReportWriter;
  onWriter: (writer: ReportWriter) => void;
};

export function WrittenBy({ agent, writer, onWriter }: WrittenByProps) {
  const byAgent = writer === "agent";
  return (
    <p className="text-note-muted">
      {byAgent ? (
        <>
          Written by{" "}
          <span className="font-medium text-foreground">
            {agent}, from your text
          </span>
        </>
      ) : (
        <span>Sent as you wrote it.</span>
      )}{" "}
      ·{" "}
      <Button
        variant="brand-link"
        size="inline"
        onClick={() => {
          onWriter(byAgent ? "as-is" : "agent");
        }}
      >
        {byAgent ? "Send as is" : `Let ${agent} write it`}
      </Button>
    </p>
  );
}
