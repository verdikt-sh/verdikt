import { useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";

import { AskAgentButton } from "~/components/ask-agent-button";
import { Stage } from "~/components/ui/stage";
import { Textarea } from "~/components/ui/textarea";
import { useStartToolConversation } from "~/features/tools/hooks/use-start-tool-conversation";
import { useClose } from "~/hooks/use-close";
import { useConfirm } from "~/hooks/use-confirm";
import { MESSAGES } from "~/lib/messages";
import { type ListedTool, toolSearchOf } from "~/lib/tool-ref";

export function AskToolChange({ listed }: { listed: ListedTool }) {
  const { tool, repoId } = listed;
  const { ready, writing, start } = useStartToolConversation();
  const navigate = useNavigate();
  const [request, setRequest] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const asking = ready && request.trim() !== "";
  const ask = (): void => {
    if (asking) {
      start({
        repoId,
        name: tool.name,
        purpose: "change",
        request: request.trim(),
      });
    }
  };
  useConfirm(ask, true);
  useClose(() => {
    if (request === "") {
      void navigate({
        to: "/flows/tools/$",
        params: { _splat: tool.name },
        search: toolSearchOf(listed),
      });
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
          What should change in <span className="font-mono">{tool.name}</span>?
        </p>
        <Textarea
          ref={field}
          aria-labelledby={id}
          text="body"
          placeholder="E.g. add a limit option, 20 by default."
          value={request}
          onChange={(event) => {
            setRequest(event.target.value);
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-note-muted">
            {tool.level === "personal"
              ? "Edits the script in ~/.verdikt/."
              : "Edits the script in your checkout. Nothing is pushed."}
          </p>
          <AskAgentButton writing={writing} ready={asking} />
        </div>
      </form>
    </Stage>
  );
}
