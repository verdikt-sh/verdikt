import type {
  SessionAdditionKind,
  SessionAdditionPart,
  SessionAdditions as Additions,
} from "@repo/sdk/session";

import { PageSection } from "~/components/app-shell/page";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { FilledText } from "~/features/settings/components/filled-text";

const KIND_LABELS: Record<SessionAdditionKind, string> = {
  "flow-step": "Flow step",
  "flow-change": "Change this flow",
  "flow-new": "New flow",
};

const PLACE_LABELS: Record<SessionAdditionPart["place"], string> = {
  "system-prompt": "Appended to the system prompt",
  "first-message": "Sent as the first message",
};

export function SessionAdditions({ additions }: Additions) {
  const first = additions[0];
  if (first === undefined) {
    return null;
  }
  return (
    <PageSection title="Added for one type of session" titleRole="label">
      <Tabs defaultValue={first.kind}>
        <TabsList>
          {additions.map(({ kind }) => (
            <TabsTrigger key={kind} value={kind}>
              {KIND_LABELS[kind]}
            </TabsTrigger>
          ))}
        </TabsList>
        {additions.map(({ kind, parts }) => (
          <TabsContent key={kind} value={kind}>
            <div className="flex flex-col gap-3">
              <p className="mt-1 text-item-detail-muted">
                <span className="font-medium text-foreground">
                  Added for {KIND_LABELS[kind]}
                </span>{" "}
                · braces are filled at each start
              </p>
              {parts.map(({ place, text }) => (
                <div key={place} className="flex flex-col gap-1.5">
                  <p className="text-note-muted">{PLACE_LABELS[place]}</p>
                  <FilledText
                    label={`${KIND_LABELS[kind]}, ${PLACE_LABELS[place].toLowerCase()}`}
                    text={text}
                  />
                </div>
              ))}
            </div>
          </TabsContent>
        ))}
      </Tabs>
    </PageSection>
  );
}
