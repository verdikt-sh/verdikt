export const CURRENT_PROTOCOL = 1;

export const MIN_APP_PROTOCOL = 1;

export const MIN_SERVER_PROTOCOL = 1;

export interface ProtocolFloor {
  protocol: number;
  firstAppVersion: string;
  firstServerVersion: string;
}

export const PROTOCOL_FLOORS: readonly [ProtocolFloor, ...ProtocolFloor[]] = [
  { protocol: 1, firstAppVersion: "0.1.0", firstServerVersion: "0.1.0" },
];

export function floorOf(protocol: number): ProtocolFloor {
  return (
    PROTOCOL_FLOORS.findLast((floor) => floor.protocol <= protocol) ??
    PROTOCOL_FLOORS[0]
  );
}

export const MEMBER_NAMES_FEATURE = "member-names";

export const LOAD_FEATURE = "load";
export const SKILL_USES_FEATURE = "skill-uses";
export const FRICTIONS_FEATURE = "frictions";
export const INSIGHTS_FEATURE = "insights";
export const FLOW_STEP_STARTS_FEATURE = "flow-step-starts";
export const TASK_ACTIVITY_FEATURE = "task-activity";
export const CONVERSATION_DELETION_FEATURE = "conversation-deletion";
export const CONVERSATION_READING_FEATURE = "conversation-reading";
export const AUTOMATIONS_FEATURE = "automations";
export const LABELS_FEATURE = "labels";
export const COSTS_FEATURE = "costs";
export const INSIGHTS_MINE_FEATURE = "insights-mine";
export const SERVER_UPDATE_FEATURE = "server-update";
export const SEND_RULES_FEATURE = "send-rules";
export const STORAGE_POLICIES_FEATURE = "storage-policies";
export const CONVERSATION_SIDE_FILES_FEATURE = "conversation-side-files";

export const FEATURES: readonly string[] = [
  "sync",
  MEMBER_NAMES_FEATURE,
  LOAD_FEATURE,
  SKILL_USES_FEATURE,
  FRICTIONS_FEATURE,
  INSIGHTS_FEATURE,
  FLOW_STEP_STARTS_FEATURE,
  TASK_ACTIVITY_FEATURE,
  CONVERSATION_DELETION_FEATURE,
  CONVERSATION_READING_FEATURE,
  AUTOMATIONS_FEATURE,
  LABELS_FEATURE,
  COSTS_FEATURE,
  INSIGHTS_MINE_FEATURE,
  SERVER_UPDATE_FEATURE,
  SEND_RULES_FEATURE,
  STORAGE_POLICIES_FEATURE,
  CONVERSATION_SIDE_FILES_FEATURE,
];

export const CONVERSATIONS_FEATURE = "conversations";
