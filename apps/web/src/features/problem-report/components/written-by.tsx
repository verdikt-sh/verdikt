import type { ReportWriter } from "@repo/sdk";

import { Button } from "~/components/ui/button";

type WrittenByProps = {
  writer: ReportWriter;
  onWriter: (writer: ReportWriter) => void;
};

export function WrittenBy({ writer, onWriter }: WrittenByProps) {
  const byClaude = writer === "claude";
  return (
    <p className="text-note-muted">
      {byClaude ? (
        <>
          Written by{" "}
          <span className="font-medium text-foreground">
            Claude, from your text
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
          onWriter(byClaude ? "as-is" : "claude");
        }}
      >
        {byClaude ? "Send as is" : "Let Claude write it"}
      </Button>
    </p>
  );
}
