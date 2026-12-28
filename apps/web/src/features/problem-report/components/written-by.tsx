import type { ReportWriter } from "@repo/sdk";

import { Button } from "~/components/ui/button";

type WrittenByProps = {
  writer: ReportWriter;
  onWriter: (writer: ReportWriter) => void;
};

export function WrittenBy({ writer, onWriter }: WrittenByProps) {
  const byAgent = writer === "agent";
  return (
    <p className="text-note-muted">
      {byAgent ? (
        <>
          Written by{" "}
          <span className="font-medium text-foreground">
            an agent, from your text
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
        {byAgent ? "Send as is" : "Let an agent write it"}
      </Button>
    </p>
  );
}
