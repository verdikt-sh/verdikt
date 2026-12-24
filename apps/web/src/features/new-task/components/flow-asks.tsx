import type { FlowSummary } from "@repo/sdk";
import type { ReactNode } from "react";

import { ErrorLine } from "~/components/error-line";
import { Badge } from "~/components/ui/badge";
import { labelOf } from "~/features/new-task/lib/flow-form";
import { asksValue, inputNeedLabel, inputNeedOf } from "~/lib/flow-input";
import { LAUNCH_TEXT_LABEL } from "~/lib/launch-ask";
import { MESSAGES } from "~/lib/messages";

function Ask({ children }: { children: ReactNode }) {
  return (
    <li className="shrink-0">
      <Badge variant="tag">{children}</Badge>
    </li>
  );
}

function AskList({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="shrink-0 text-note-muted">Asks for</span>
      <ul
        aria-label="Asks for"
        className="no-scrollbar flex min-w-0 gap-1.5 overflow-x-auto"
      >
        {children}
      </ul>
    </div>
  );
}

function RequiredMark() {
  return (
    <span aria-label="required" className="text-destructive">
      *
    </span>
  );
}

export function AsksNothing() {
  return <p className="truncate text-note-muted">Asks for nothing.</p>;
}

export function AsksFor({ flow }: { flow: FlowSummary }) {
  switch (flow.launchAsk) {
    case "inputs": {
      return (
        <AskList>
          {flow.inputs.map((input) => (
            <Ask key={input.name}>
              {labelOf(input)}
              {asksValue(input) ? (
                <RequiredMark />
              ) : (
                <span className="text-detail-muted">
                  {inputNeedLabel(inputNeedOf(input))}
                </span>
              )}
            </Ask>
          ))}
        </AskList>
      );
    }
    case "text": {
      return (
        <AskList>
          <Ask>
            {LAUNCH_TEXT_LABEL}
            <RequiredMark />
          </Ask>
        </AskList>
      );
    }
    case "nothing": {
      return flow.level === "project" ? (
        <AsksNothing />
      ) : (
        <AskList>
          <Ask>Repository</Ask>
        </AskList>
      );
    }
  }
}

export function FlowNotLoaded({ failed }: { failed: boolean }) {
  return (
    <div className="p-4">
      <ErrorLine
        id="flow-error"
        text={MESSAGES[failed ? "FLOWS.NOT_LOADED" : "FLOW.NOT_FOUND"].text}
      />
    </div>
  );
}
