import type { FlowsFrom } from "~/lib/flows-from";

const STORAGE_KEY = "verdikt:flows-from";

const DEFAULT: FlowsFrom = "repository";

export function readFlowsFrom(): FlowsFrom {
  try {
    const kept = localStorage.getItem(STORAGE_KEY);
    return kept === "personal" || kept === "organisation" ? kept : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

export function writeFlowsFrom(from: FlowsFrom): void {
  try {
    localStorage.setItem(STORAGE_KEY, from);
  } catch {
    return;
  }
}
