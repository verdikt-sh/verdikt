import { type StartAsk, startAskAt } from "~/lib/start-ask";

export type FlowSearch = { startRef?: string | undefined };

export function validateFlowSearch({
  startRef,
}: Record<string, unknown>): FlowSearch {
  return typeof startRef === "string" && startRef !== "" ? { startRef } : {};
}

export function flowSearchOf({ startRef }: StartAsk): FlowSearch {
  return startRef === null ? {} : { startRef };
}

export function flowStartOf({ startRef }: FlowSearch): StartAsk {
  return startAskAt(startRef ?? null);
}
