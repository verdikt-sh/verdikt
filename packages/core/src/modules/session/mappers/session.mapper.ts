import type { PersistenceMapper } from "@repo/core/libs/ddd/mapper.interface";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import {
  isAgentName,
  TASK_AGENT,
} from "@repo/core/modules/session/domain/session/agent.catalog";
import { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";
import {
  isSessionEffort,
  isSessionPermissionMode,
} from "@repo/core/modules/session/domain/session/session.types";
import type { SessionTable } from "@repo/db/sqlite/tables/session.table";
import type { Insertable, Selectable } from "kysely";
import { z } from "zod";

const STEP_ENVIRONMENT = versionedJson(z.record(z.string(), z.string()));

export class SessionMapper implements PersistenceMapper<
  SessionAggregate,
  SessionTable
> {
  public toDomain(row: Selectable<SessionTable>): SessionAggregate {
    const agent = row.agent ?? null;
    return new SessionAggregate({
      id: row.id,
      props: {
        taskId: row.task_id,
        conversationId: row.conversation_id,
        resumedConversationId: row.resumed_conversation_id ?? null,
        title: row.title,
        prompt: row.prompt,
        state: row.state,
        status: row.status,
        markedUnread: row.marked_unread,
        started: row.started,
        model: row.model,
        effort: isSessionEffort(row.effort) ? row.effort : "high",
        permissionMode: isSessionPermissionMode(row.permission_mode)
          ? row.permission_mode
          : "ask",
        fastMode: row.fast_mode,
        conversationFile: row.conversation_file,
        pendingPrompt: row.pending_prompt ?? null,
        stepInstruction: row.step_instruction ?? null,
        stepIndex: row.step_index ?? null,
        stepEnvironment:
          row.step_env_json === null
            ? null
            : STEP_ENVIRONMENT.parse(row.step_env_json),
        laneId: row.lane_id ?? null,
        agent: isAgentName(agent) ? agent : TASK_AGENT,
        lastActiveAt: row.last_active_at,
        firstStartedAt: row.first_started_at ?? null,
        archivedAt: row.archived_at,
      },
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  public toPersistence(session: SessionAggregate): Insertable<SessionTable> {
    return {
      id: session.id,
      task_id: session.taskId,
      conversation_id: session.conversationId,
      resumed_conversation_id: session.resumedConversationId,
      title: session.title,
      prompt: session.prompt,
      state: session.state,
      status: session.status,
      marked_unread: session.markedUnread,
      started: session.started,
      model: session.model,
      effort: session.effort,
      permission_mode: session.permissionMode,
      fast_mode: session.fastMode,
      conversation_file: session.conversationFile,
      pending_prompt: session.pendingPrompt,
      step_instruction: session.stepInstruction,
      step_index: session.stepIndex,
      step_env_json:
        session.stepEnvironment === null
          ? null
          : STEP_ENVIRONMENT.stringify(session.stepEnvironment),
      lane_id: session.laneId,
      agent: session.agent,
      last_active_at: session.lastActiveAt,
      first_started_at: session.firstStartedAt,
      archived_at: session.archivedAt,
      created_at: session.createdAt,
      updated_at: session.updatedAt,
    };
  }
}
