import type { StepTarget } from "@repo/sdk";
import { linkOptions } from "@tanstack/react-router";

import type { ArchivedConversation } from "~/lib/archived-conversation";

export function archivedTaskLink(archivedTaskId: string) {
  return linkOptions({
    to: "/archived/tasks/$archivedTaskId",
    params: { archivedTaskId },
  });
}

export function archivedTaskSessionLink(
  archivedTaskId: string,
  archivedSessionId: string,
) {
  return linkOptions({
    to: "/archived/tasks/$archivedTaskId/sessions/$archivedSessionId",
    params: { archivedTaskId, archivedSessionId },
  });
}

export function archivedStepLink(
  archivedTaskId: string,
  { target, attempt }: { target: StepTarget; attempt: number | null },
) {
  return target.kind === "session"
    ? archivedTaskSessionLink(archivedTaskId, target.sessionId)
    : linkOptions({
        to: "/archived/tasks/$archivedTaskId/runs/$runId/steps/$seq",
        params: {
          archivedTaskId,
          runId: target.runId,
          seq: String(target.seq),
        },
        search: attempt === null ? {} : { attempt },
      });
}

export function archivedDocumentLink(archivedTaskId: string, path: string) {
  return linkOptions({
    to: "/archived/tasks/$archivedTaskId/documents/$",
    params: { archivedTaskId, _splat: path },
  });
}

export function archivedSessionLink(archivedSessionId: string) {
  return linkOptions({
    to: "/archived/sessions/$archivedSessionId",
    params: { archivedSessionId },
  });
}

function archivedToolConversationLink(archivedTaskId: string) {
  return linkOptions({
    to: "/archived/tool-conversations/$archivedTaskId",
    params: { archivedTaskId },
  });
}

function archivedFlowConversationLink(archivedTaskId: string) {
  return linkOptions({
    to: "/archived/flow-conversations/$archivedTaskId",
    params: { archivedTaskId },
  });
}

export function archivedConversationLink(conversation: ArchivedConversation) {
  return "flowId" in conversation
    ? archivedFlowConversationLink(conversation.id)
    : archivedToolConversationLink(conversation.id);
}
