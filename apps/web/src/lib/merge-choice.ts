import type {
  ChosenVersion,
  LaneMerge,
  MergedSide,
  RunMerge,
  UnmarkedConflict,
} from "@repo/sdk";

import { formatNames } from "~/lib/format";
import { messageText } from "~/lib/message-text";
import type { MessageCode } from "~/lib/messages";

export type OpenChoice = {
  lane: string;
  of: number;
  waiting: UnmarkedConflict[];
};

type VersionOffer = { version: ChosenVersion; label: string };

type Versions = NonNullable<UnmarkedConflict["versions"]>;

const FROM_THE_FILES_SO_FAR = {
  deleted: {
    changed: "FLOW_STEP.DELETED_SO_FAR_CHANGED",
    deleted: "FLOW_STEP.DELETED_SO_FAR_CHANGED",
  },
  changed: {
    changed: "FLOW_STEP.CHANGED_SO_FAR_CHANGED",
    deleted: "FLOW_STEP.CHANGED_SO_FAR_DELETED",
  },
} as const satisfies Record<
  Versions["before"],
  Record<Versions["lane"], MessageCode>
>;

const FROM_A_SIDE = {
  deleted: {
    changed: "FLOW_STEP.DELETED_THEN_CHANGED",
    deleted: "FLOW_STEP.DELETED_THEN_CHANGED",
  },
  changed: {
    changed: "FLOW_STEP.CHANGED_BY_BOTH",
    deleted: "FLOW_STEP.CHANGED_THEN_DELETED",
  },
} as const satisfies Record<
  Versions["before"],
  Record<Versions["lane"], MessageCode>
>;

export function openChoiceOf(merge: RunMerge): OpenChoice | null {
  const lane = merge.lanes.find(({ outcome }) => outcome === "conflict");
  if (
    merge.phase !== "held" ||
    merge.failure !== "choice" ||
    lane === undefined
  ) {
    return null;
  }
  return {
    lane: lane.lane,
    of: lane.unmarked.length,
    waiting: lane.unmarked.filter(({ chosen }) => chosen === null),
  };
}

export function awaitsAChoice(merge: RunMerge | null): boolean {
  return merge !== null && openChoiceOf(merge) !== null;
}

function sideName(from: MergedSide): string {
  return from.kind === "task" ? "The task" : from.lane;
}

export function conflictText(lane: string, conflict: UnmarkedConflict): string {
  const { names, versions, from, edited } = conflict;
  const file = formatNames(names);
  if (versions === null) {
    return messageText("FLOW_STEP.CHOICE_TANGLED", { files: file });
  }
  if (edited) {
    return messageText("FLOW_STEP.CHOICE_EDITED", { file });
  }
  return from === null
    ? messageText(FROM_THE_FILES_SO_FAR[versions.before][versions.lane], {
        file,
        lane,
      })
    : messageText(FROM_A_SIDE[versions.before][versions.lane], {
        side: sideName(from),
        file,
        lane,
      });
}

function beforeOffer({ versions, from }: UnmarkedConflict): string {
  if (versions?.before === "deleted") return "Delete the file";
  if (from === null) return "Keep the version so far";
  return from.kind === "task" ? "Keep the task’s version" : `Keep ${from.lane}`;
}

export function versionOffers(
  lane: string,
  conflict: UnmarkedConflict,
): VersionOffer[] {
  if (conflict.versions === null) {
    return [{ version: "as-is", label: "Keep the files as they are" }];
  }
  return [
    ...(conflict.edited
      ? [{ version: "as-is" as const, label: "Keep the file as it is" }]
      : []),
    { version: "before", label: beforeOffer(conflict) },
    {
      version: "lane",
      label:
        conflict.versions.lane === "deleted"
          ? "Delete the file"
          : `Keep ${lane}`,
    },
  ];
}

function keptText(lane: string, conflict: UnmarkedConflict): string {
  const { names, versions, from, chosen } = conflict;
  const file = formatNames(names);
  if (chosen === null) return `${file} waits for your choice`;
  if (versions === null) {
    return `kept ${file} as the merge left ${names.length === 1 ? "it" : "them"}`;
  }
  if (chosen === "as-is") return `kept ${file} as it was in the task`;
  if (versions[chosen] === "deleted") return `deleted ${file}`;
  if (chosen === "lane") return `kept ${file} from ${lane}`;
  if (from === null) return `kept ${file} as merged so far`;
  return `kept ${file} from ${from.kind === "task" ? "the task" : from.lane}`;
}

export function keptVersions(lanes: readonly LaneMerge[]): string[] {
  return lanes.flatMap(({ lane, unmarked }) =>
    unmarked.map((conflict) => keptText(lane, conflict)),
  );
}

export function filesToChoose(lanes: readonly LaneMerge[]): string[] {
  return lanes.flatMap(({ unmarked }) =>
    unmarked.flatMap(({ names }) => names),
  );
}
