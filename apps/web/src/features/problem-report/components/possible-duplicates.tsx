import type { DuplicateIssue, RenderedSection } from "@repo/sdk";
import { X } from "lucide-react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { ExternalLink } from "~/components/ui/external-link";

const PLACES = {
  "open-issues": "open",
  "closed-issues": "closed",
  "open-pull-requests": "open pull request",
} as const satisfies Record<DuplicateIssue["among"], string>;

type PossibleDuplicatesProps = {
  agent: string;
  section: RenderedSection;
  heading: string;
  duplicates: readonly DuplicateIssue[];
  disabled: boolean;
  onRemove: () => void;
};

export function PossibleDuplicates({
  agent,
  section: { note },
  heading,
  duplicates,
  disabled,
  onRemove,
}: PossibleDuplicatesProps) {
  return (
    <section aria-label={heading} className="flex flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-section-title">{heading}</p>
        <Badge variant="generated">found by {agent}</Badge>
        <Button
          variant="ghost-muted"
          size="icon-xs"
          className="ml-auto"
          aria-label="Remove possible duplicates"
          disabled={disabled}
          onClick={onRemove}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="flex flex-col gap-1.5 border-l-2 border-brand pl-3">
        {note !== null && <p className="font-mono text-detail-muted">{note}</p>}
        <ul className="flex flex-col gap-1">
          {duplicates.map(({ number, title, url, among }) => (
            <li key={number} className="text-body">
              <ExternalLink href={url}>
                #{number} {title}
              </ExternalLink>{" "}
              <span className="text-note-muted">
                {PLACES[among]} · looks like the same problem
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
