import type { RenderedSection } from "@repo/sdk";

import { Badge } from "~/components/ui/badge";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/cn";

type Mark = { label: string; badge: "yours" | "generated" };

type ReportSectionProps = {
  agent: string;
  section: RenderedSection;
  heading: string;
  writtenBy: string | null;
  disabled: boolean;
  onText: (text: string) => void;
};

function markOf(
  author: RenderedSection["author"],
  { agent, writtenBy }: { agent: string; writtenBy: string | null },
): Mark {
  switch (author) {
    case "user": {
      return writtenBy === null
        ? { label: "your words", badge: "yours" }
        : { label: `written by ${inSentence(writtenBy)}`, badge: "generated" };
    }
    case "agent": {
      return { label: `written by ${agent}`, badge: "generated" };
    }
    case "verdikt": {
      return { label: "added by Verdikt", badge: "generated" };
    }
  }
}

function inSentence(asker: string): string {
  return asker.replace(/^A /u, "a ");
}

export function ReportSection({
  agent,
  section: { text, author, note },
  heading,
  writtenBy,
  disabled,
  onText,
}: ReportSectionProps) {
  const mine = author === "user";
  const isYours = mine && writtenBy === null;
  const { label, badge } = markOf(author, { agent, writtenBy });
  return (
    <section aria-label={heading} className="flex flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-section-title">{heading}</p>
        <Badge variant={badge}>{label}</Badge>
      </div>
      <div
        className={cn(
          "flex flex-col gap-1.5 border-l-2 pl-3",
          isYours ? "border-success" : "border-brand",
        )}
      >
        {note !== null && <p className="font-mono text-detail-muted">{note}</p>}
        {mine ? (
          <Textarea
            text="body"
            className="max-h-60"
            aria-label={heading}
            value={text}
            disabled={disabled}
            onChange={(event) => {
              onText(event.target.value);
            }}
          />
        ) : (
          <Textarea
            text="code"
            spellCheck={false}
            aria-label={heading}
            value={text}
            disabled={disabled}
            onChange={(event) => {
              onText(event.target.value);
            }}
          />
        )}
      </div>
    </section>
  );
}
