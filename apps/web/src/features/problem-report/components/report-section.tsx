import type { RenderedSection } from "@repo/sdk";

import { Badge } from "~/components/ui/badge";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/cn";

const AUTHORS = {
  user: { label: "your words", badge: "yours" },
  claude: { label: "written by Claude", badge: "generated" },
  verdikt: { label: "added by Verdikt", badge: "generated" },
} as const satisfies Record<
  RenderedSection["author"],
  { label: string; badge: "yours" | "generated" }
>;

type ReportSectionProps = {
  section: RenderedSection;
  heading: string;
  writtenBy: string | null;
  disabled: boolean;
  onText: (text: string) => void;
};

function inSentence(asker: string): string {
  return asker.replace(/^A /u, "a ");
}

export function ReportSection({
  section: { text, author, note },
  heading,
  writtenBy,
  disabled,
  onText,
}: ReportSectionProps) {
  const mine = author === "user";
  const isYours = mine && writtenBy === null;
  const { label, badge } =
    mine && writtenBy !== null
      ? {
          label: `written by ${inSentence(writtenBy)}`,
          badge: AUTHORS.claude.badge,
        }
      : AUTHORS[author];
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
