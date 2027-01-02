import type { FlowLaunch } from "@repo/core/modules/flow/domain/flow/flow.types";

export type ExpandedLaunch = Omit<
  FlowLaunch,
  | "labels"
  | "otherLabels"
  | "source"
  | "launchScript"
  | "serverScripts"
  | "suggestScripts"
  | "skills"
  | "unread"
  | "tools"
  | "trusts"
  | "refusedOutside"
>;
