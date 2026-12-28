import type { FlowDetail } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";

import { AskAgentButton } from "~/components/ask-agent-button";
import { Stage } from "~/components/ui/stage";
import { Textarea } from "~/components/ui/textarea";
import { useStartFlowConversation } from "~/features/flows/hooks/use-start-flow-conversation";
import { useClose } from "~/hooks/use-close";
import { useConfirm } from "~/hooks/use-confirm";
import { MESSAGES } from "~/lib/messages";

export function AskChange({ flow }: { flow: FlowDetail }) {
  const { ready, writing, start } = useStartFlowConversation(flow.id);
  const navigate = useNavigate();
  const [request, setRequest] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const asking = ready && request.trim() !== "";
  const ask = (): void => {
    if (asking) {
      start(request.trim());
    }
  };
  useConfirm(ask, true);
  useClose(() => {
    if (request === "") {
      void navigate({ to: "/flows/$flowId", params: { flowId: flow.id } });
    }
  });
  useEffect(() => {
    field.current?.focus();
  }, []);
  if (writing.none) {
    return (
      <Stage>
        <p className="px-6 text-center text-note-muted">
          {MESSAGES["AGENTS.NONE_WRITES"].text}
        </p>
      </Stage>
    );
  }
  return (
    <Stage>
      <form
        className="mx-auto flex w-full max-w-140 flex-col gap-3 px-6"
        onSubmit={(event) => {
          event.preventDefault();
          ask();
        }}
      >
        <p id={id} className="text-section-title wrap-break-word">
          What should change in <span className="font-mono">{flow.token}</span>?
        </p>
        <Textarea
          ref={field}
          aria-labelledby={id}
          text="body"
          placeholder="E.g. after review, add a judge step that scores the diff."
          value={request}
          onChange={(event) => {
            setRequest(event.target.value);
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-note-muted">
            {flow.level === "personal"
              ? "Edits the files in ~/.verdikt/."
              : "Edits the files in your checkout. Nothing is pushed."}
          </p>
          <AskAgentButton writing={writing} ready={asking} />
        </div>
      </form>
    </Stage>
  );
}
