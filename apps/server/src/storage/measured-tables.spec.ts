import { POSTGRES_COLUMNS } from "@repo/db/postgres/postgres.database";
import { describe, expect, it } from "vitest";

import { type MeasuredKindName, MEASURED_KINDS } from "./domain/stored-kind";

const MEASURED: Record<MeasuredKindName, readonly string[]> = {
  conversations: ["conversation_copy", "conversation_chunk"],
  documents: ["document"],
  comments: ["comment", "comment_thread"],
  frictions: ["friction"],
  "skill-uses": ["skill_use", "flow_step_start"],
  load: ["member_load_hour"],
  costs: ["member_cost_slot", "member_cost_session", "member_cost_forgotten"],
  tasks: ["task", "task_activity", "member_task_label", "label_name"],
  automations: ["automation_copy"],
  members: ["auth_user", "auth_session", "auth_account", "link"],
};

const NOT_CONTENT: Record<string, string> = {
  auth_verification: "short-lived codes of the sign-in library",
  load_sharing: "one row a member",
  replaced_document: "one row a content, erased after seven days",
  send_report: "one row a kind of each signed-in device",
  send_rule: "one row a kind",
  server_setting: "one row a setting",
  storage_alert: "one row a subject",
  storage_hold: "one row",
  storage_limit: "one row",
  storage_policy: "one row a kind",
  storage_snapshot: "one row a kind and a day",
  sync_client: "one row a device",
  sync_counter: "one row",
  sync_epoch: "one row a time the server started over",
  sync_refused_mutation: "the last refusals of each device",
};

describe("the tables of the server", () => {
  it("are each measured by one kind, or said to hold no content", () => {
    expect(
      [
        ...MEASURED_KINDS.flatMap((kind) => MEASURED[kind]),
        ...Object.keys(NOT_CONTENT),
      ].toSorted(),
    ).toEqual(Object.keys(POSTGRES_COLUMNS).toSorted());
  });
});
