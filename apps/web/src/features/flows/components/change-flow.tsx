import type { FlowDetail } from "@repo/sdk";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { useClaudeModels } from "~/api/claude-code.queries";
import { usePreferences } from "~/api/preference.queries";
import { useChangeFlow } from "~/api/task.mutations";
import { PageSection } from "~/components/app-shell/page";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Textarea } from "~/components/ui/textarea";
import { useInFlight } from "~/hooks/use-in-flight";
import { startChoiceOf } from "~/lib/choices";
import { notifyFailure } from "~/lib/notify";

const HOW =
  "Claude edits the flow and its scripts in your checkout, on the branch it is on. Nothing is pushed.";

export function ChangeFlowCard({ flow }: { flow: FlowDetail }) {
  const navigate = useNavigate();
  const preferences = usePreferences();
  const models = useClaudeModels();
  const change = useChangeFlow();
  const { inFlight, begin, end } = useInFlight();
  const [request, setRequest] = useState("");
  if (flow.level !== "project") {
    return null;
  }
  const choice = startChoiceOf(preferences.data, models.data);
  const ready = request.trim() !== "" && choice?.offered === true && !inFlight;

  const ask = (): void => {
    if (!ready || !begin()) {
      return;
    }
    const id = createUuidV7();
    const sessionId = createUuidV7();
    change.mutate(
      {
        id,
        orgId: preferences.data?.currentOrganisation ?? null,
        flowId: flow.id,
        request: request.trim(),
        session: {
          id: sessionId,
          model: choice.model,
          effort: choice.effort,
          permissionMode: choice.permissionMode,
          fastMode: choice.fastMode,
        },
      },
      {
        onSuccess: () => {
          setRequest("");
          void navigate({
            to: "/tasks/$taskId/sessions/$sessionId",
            params: { taskId: id, sessionId },
          });
        },
        onError: (error) => {
          end();
          notifyFailure(error, "TASK.NOT_CREATED");
        },
      },
    );
  };

  return (
    <PageSection title="Change this flow" titleRole="heading">
      <Card edge="border" size="sm">
        <form
          aria-label="Change this flow"
          className="flex flex-col gap-3 px-3"
          onSubmit={(event) => {
            event.preventDefault();
            ask();
          }}
        >
          <Textarea
            aria-label={`What to change in ${flow.token}`}
            text="body"
            placeholder="Describe the change, e.g. after review, add a judge step that scores the diff."
            value={request}
            onChange={(event) => {
              setRequest(event.target.value);
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-note-muted">{HOW}</p>
            <Button type="submit" size="sm" disabled={!ready}>
              Ask Claude
            </Button>
          </div>
        </form>
      </Card>
    </PageSection>
  );
}
