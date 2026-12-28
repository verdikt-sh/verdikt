import type { RenderedSection } from "@repo/sdk";

import { Badge } from "~/components/ui/badge";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/cn";

const AUTHORS = {
  user: { label: "your words", badge: "yours" },
  agent: { label: "written by an agent", badge: "generated" },
  verdikt: { label: "added by Verdikt", badge: "generated" },
} as const satisfies Record<
  RenderedSection["author"],
  { label: string; badge: "yours" | "generated" }
>;

type ReportSectionProps = {
  section: RenderedSection;
  heading: string;
  disabled: boolean;
  onText: (text: string) => void;
};

export function ReportSection({
  section: { text, author, note },
  heading,
  disabled,
  onText,
}: ReportSectionProps) {
  const { label, badge } = AUTHORS[author];
  const mine = author === "user";
  return (
    <section aria-label={heading} className="flex flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-section-title">{heading}</p>
        <Badge variant={badge}>{label}</Badge>
      </div>
      <div
        className={cn(
          "flex flex-col gap-1.5 border-l-2 pl-3",
          mine ? "border-success" : "border-brand",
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
