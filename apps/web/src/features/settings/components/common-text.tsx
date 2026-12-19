import { useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { Card, CardTitle } from "~/components/ui/card";
import { FilledText } from "~/features/settings/components/filled-text";
import { formatCounted } from "~/lib/format";

const TITLE = "Common to every session";

export function CommonText({ text, lines }: { text: string; lines: number }) {
  const [shown, setShown] = useState(false);
  const titleId = useId();
  const textId = useId();
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <Card size="list">
        <div className="flex min-h-12 items-center gap-3 px-4 py-2">
          <CardTitle id={titleId}>{TITLE}</CardTitle>
          <span className="min-w-0 flex-1 truncate text-item-detail-muted">
            from Verdikt ·{" "}
            {formatCounted(lines, { one: "line", other: "lines" })}
          </span>
          <Button
            variant="outline"
            size="sm"
            aria-expanded={shown}
            aria-controls={textId}
            onClick={() => {
              setShown((now) => !now);
            }}
          >
            {shown ? "Hide" : "Show"}
          </Button>
        </div>
      </Card>
      <div id={textId}>
        {shown && (
          <FilledText label="Text given to agents" text={text} fields={false} />
        )}
      </div>
    </section>
  );
}
