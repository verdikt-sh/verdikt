import type { Diagnostics } from "@repo/sdk";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { messageOf } from "~/lib/messages";

type AttachedListProps = {
  diagnostics: Diagnostics | null;
  failed: boolean;
  session: boolean;
  actions: boolean;
};

export function AttachedList({
  diagnostics,
  failed,
  session,
  actions,
}: AttachedListProps) {
  const [shown, setShown] = useState(false);
  if (failed) {
    return (
      <p role="status" className="text-note-muted">
        {messageOf("REPORT.DIAGNOSTICS_NOT_GATHERED").text}
      </p>
    );
  }
  return (
    <>
      <p className="text-note-muted">
        Attached: versions, environment, recent logs
        {actions && " and actions"}
        {session && ", with those of this session"}. Scrubbed.{" "}
        <Button
          variant="brand-link"
          size="inline"
          disabled={diagnostics === null}
          aria-expanded={shown}
          onClick={() => {
            setShown(!shown);
          }}
        >
          {shown ? "Hide" : "View"}
        </Button>
      </p>
      {shown && diagnostics !== null && (
        <Card tone="code" size="snippet">
          <pre
            role="region"
            tabIndex={0}
            aria-label="Attached diagnostics"
            className="max-h-48 overflow-auto p-2 font-mono text-command break-all whitespace-pre-wrap"
          >
            {diagnostics.text}
          </pre>
        </Card>
      )}
    </>
  );
}
