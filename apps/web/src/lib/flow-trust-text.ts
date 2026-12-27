import type { StartFlowTrust } from "@repo/sdk";

import { formatCount, formatCounted, type Noun } from "~/lib/format";

export const SCRIPTS: Noun = { one: "script", other: "scripts" };

export const TOOLS: Noun = { one: "tool", other: "tools" };

type Also = { scripts: number; tools: number };

function shortRef(ref: string): string {
  return ref.slice(ref.indexOf("/") + 1);
}

function branchNameOf({
  branch,
  base,
}: Pick<StartFlowTrust, "branch" | "base">): string {
  if (branch === null) return "this branch";
  const remote = base?.slice(0, base.indexOf("/") + 1) ?? "";
  return remote !== "" && branch.startsWith(remote) ? shortRef(branch) : branch;
}

function branchReason({
  branch,
  base,
  changedBy,
}: Pick<StartFlowTrust, "branch" | "base" | "changedBy">): string {
  const where = branchNameOf({ branch, base });
  if (base === null) return `This file has a trust-tools line on ${where}.`;
  const changed =
    changedBy === null ? "This file changed" : `${changedBy} changed this file`;
  return `${changed} on ${where}. Its trust-tools line is not on ${shortRef(base)} yet.`;
}

export function whyFlowAsked(trust: StartFlowTrust): string {
  const { reason, base } = trust;
  switch (reason) {
    case "branch": {
      return branchReason(trust);
    }
    case "local": {
      const line = "This line is in your local changes.";
      return base === null
        ? line
        : `${line} It is not on ${shortRef(base)} yet.`;
    }
    case "personal": {
      return "It is your personal flow. Verdikt asks once for each version of it.";
    }
    case "tools": {
      const why =
        base === null
          ? "new, or changed since your last yes"
          : `not as they are on ${shortRef(base)}`;
      return `This flow already trusts its tools, but some of the tools it can run here are ${why}.`;
    }
  }
}

export function flowTrustTitleOf(
  trusts: readonly StartFlowTrust[],
  { scripts, tools }: Also,
): string {
  const [first] = trusts;
  const flows =
    trusts.length === 1 && first !== undefined
      ? `let /${first.flow} trust its tools`
      : `let ${formatCount(trusts.length)} flows trust their tools`;
  const also = [
    scripts > 0 ? `run ${formatCounted(scripts, SCRIPTS)}` : null,
    tools > 0 ? `trust ${formatCounted(tools, TOOLS)}` : null,
  ].filter((part) => part !== null);
  const title = also.length === 0 ? flows : `${also.join(", ")} and ${flows}`;
  return `${title.charAt(0).toUpperCase()}${title.slice(1)}?`;
}

export function flowTrustNoteOf(trusts: readonly StartFlowTrust[]): string {
  const one = trusts.length === 1;
  const file = one ? "this file" : "one of these files";
  const tool = `one of ${one ? "its" : "their"} tools`;
  const changed = trusts.every(({ reason }) => reason === "tools")
    ? tool
    : `${file} or ${tool}`;
  return `${one ? "Its" : "Their"} new and changed tools then run without asking you. The next start asks again if ${changed} changed.`;
}
