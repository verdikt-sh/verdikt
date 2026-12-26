import type { Document, DocumentList, TaskRun } from "@repo/sdk";

import {
  type VersionedDocument,
  versionedDocumentsOf,
} from "~/lib/document-versions";

type Kept = "kept" | "not-kept" | null;

type Versions = {
  worktree: { fingerprint: string } | null;
  variants: readonly { label: string; kept: Kept; fingerprint: string }[];
};

type PlayedVariant = { label: string; kept: Kept; rank?: number };

const FOLDER = ".verdikt/tasks/fix-the-login";

const STEP = ".verdikt/runs/r1/try";

function document(path: string, fingerprint: string): Document {
  return {
    name: path.startsWith(FOLDER) ? path.slice(FOLDER.length + 1) : "plan.md",
    path,
    kind: "markdown",
    title: "The plan",
    excerpt: "",
    modifiedAt: "2026-11-15T09:00:00.000Z",
    initialPrompt: false,
    fingerprint,
  };
}

function variantOf(
  { label, kept, rank }: PlayedVariant,
  { step, seq }: { step: string; seq: number },
) {
  return {
    label,
    rank: rank ?? seq + 1,
    status: "success" as const,
    kept,
    skill: null,
    model: null,
    dir: `${step}/${label}`,
    documents: null,
    seq,
    budget: null,
    budgetReached: false,
    failure: null,
    worktree: null,
  };
}

export function runOfVariants({
  variants,
  taskId = "t",
  key = "r1",
  folder = "try",
}: {
  variants: readonly PlayedVariant[];
  taskId?: string;
  key?: string;
  folder?: string;
}): TaskRun {
  const waits = variants.some(({ kept }) => kept === null);
  return {
    taskId,
    runId: key,
    flowName: "ab",
    number: 1,
    keptFrom: null,
    numbered: false,
    status: waits ? "suspended" : "success",
    stop: null,
    paused: false,
    stepIndex: 0,
    stepCount: 1,
    outputs: [],
    agent: "claude",
    steps: [
      {
        seq: 0,
        stepId: "try",
        round: 0,
        looped: false,
        status: "success",
        target: { kind: "step", runId: key, seq: 0 },
        earlierSessionIds: [],
        item: null,
        kept: false,
        variants: variants.map((variant, seq) =>
          variantOf(variant, { step: `.verdikt/runs/${key}/${folder}`, seq }),
        ),
        keepFailure: null,
        lane: null,
        workspace: "own",
        merge: null,
        join: "winner",
        resolving: null,
        agent: null,
        workflow: null,
        sub: null,
      },
    ],
  };
}

export function listOfVersions({ worktree, variants }: Versions): DocumentList {
  return {
    documents: [
      ...(worktree === null
        ? []
        : [document(`${FOLDER}/plan.md`, worktree.fingerprint)]),
      ...variants
        .filter(({ kept }) => kept === "not-kept")
        .map(({ label, fingerprint }) =>
          document(`${FOLDER}/variants/${label}/plan.md`, fingerprint),
        ),
    ],
    variantDocuments: variants.map(({ label, fingerprint }) =>
      document(`${STEP}/${label}/plan.md`, fingerprint),
    ),
  };
}

export function ofVersions(versions: Versions): VersionedDocument {
  const [found] = versionedDocumentsOf({
    ...listOfVersions(versions),
    runs: [runOfVariants(versions)],
    openComments: new Map(),
  });
  if (found === undefined) throw new Error("no document of these versions");
  return found;
}

export function ofOneVersion(
  documents: readonly Document[],
): VersionedDocument[] {
  return documents.flatMap((one) =>
    versionedDocumentsOf({
      documents: [one],
      variantDocuments: [],
      runs: [],
      openComments: new Map(),
    }),
  );
}
