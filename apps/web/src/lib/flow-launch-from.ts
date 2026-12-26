import type {
  FlowDetail,
  FlowSource,
  FlowSummary,
  LaunchFrom,
  LocalCopy,
  RunAgainView,
} from "@repo/sdk";

import { formatCounted, pluralOf } from "~/lib/format";

type Versioned = Pick<RunAgainView, "source" | "level">;

const FILE = { one: "file", other: "files" };
const DIFFER = { one: "differs", other: "differ" };

const SHORT = 7;
const WORKING_TREE = "working tree";
const WORKTREE = "worktree";
const TASK_WORKTREE = "the worktree of this task";
const PERSONAL_FLOW = "your personal flow";

export const LOCAL_COPY = "your local copy";

export function shortDigestOf(digest: string): string {
  return digest.slice(0, SHORT);
}

export function shortSourceOf(source: FlowSource): string {
  return source.kind === "base"
    ? `${source.ref} · ${shortDigestOf(source.commit)}`
    : sourceNameOf(source);
}

export function sourceNameOf(source: FlowSource): string {
  if (source.kind === "base") return source.ref;
  return source.kind === "worktree" ? WORKTREE : WORKING_TREE;
}

export function comparedVersionOf(flow: Versioned): string {
  return versionNameOf(flow, shortSourceOf);
}

export function versionNameOf(
  { source, level }: Versioned,
  nameOf: (source: FlowSource) => string = sourceNameOf,
): string {
  if (source !== null) {
    if (source.kind === "base") return nameOf(source);
    return source.kind === "worktree" ? TASK_WORKTREE : LOCAL_COPY;
  }
  return level === "personal" ? PERSONAL_FLOW : "the flow it started with";
}

export function newVersionOf(
  view: Versioned & Pick<RunAgainView, "inWorktree">,
): string {
  return view.source === null && view.level === "personal" && view.inWorktree
    ? `${PERSONAL_FLOW} and ${TASK_WORKTREE}`
    : versionNameOf(view);
}

export function localSourceOf(local: LocalCopy): string {
  return local.branch ?? WORKING_TREE;
}

export function filesDiffer(count: number): string {
  return `${formatCounted(count, FILE)} ${pluralOf(count, DIFFER)}`;
}

export function hasLocalCopy<T extends Pick<FlowSummary, "local">>(
  flow: T,
): flow is T & { local: NonNullable<FlowSummary["local"]> } {
  return flow.local !== null && !flow.local.only;
}

export function isLocalDraft(flow: Pick<FlowSummary, "local">): boolean {
  return flow.local?.only === true;
}

export function offersLocal(
  flow: Pick<FlowDetail, "local" | "source">,
): boolean {
  return hasLocalCopy(flow) && flow.source?.kind === "base";
}

export function launchFromOf(
  flow: Pick<FlowDetail, "local">,
  chosen: LaunchFrom,
): LaunchFrom {
  return isLocalDraft(flow) ? "local" : chosen;
}

export function launchProblemOf(
  flow: Pick<FlowDetail, "local" | "localChanges" | "problem">,
  from: LaunchFrom,
): string | null {
  return from === "local" && hasLocalCopy(flow) && flow.localChanges !== null
    ? flow.localChanges.problem
    : flow.problem;
}

export function continuesWith(
  flow: Pick<FlowDetail, "token" | "local">,
  from: LaunchFrom,
): string {
  return from === "local" && hasLocalCopy(flow)
    ? `with ${flow.token} from ${LOCAL_COPY}`
    : `with ${flow.token}`;
}

export function localNoteOf(
  flow: Pick<FlowDetail, "token" | "local" | "localChanges">,
  from: LaunchFrom,
): string | null {
  if (from !== "local" || !hasLocalCopy(flow)) {
    return null;
  }
  const paths = (flow.localChanges?.files ?? []).map((file) => file.path);
  return paths.length === 0
    ? `${flow.token} runs from your working tree, not pushed yet.`
    : `${flow.token} runs from your working tree, not pushed yet: ${paths.join(", ")}.`;
}
