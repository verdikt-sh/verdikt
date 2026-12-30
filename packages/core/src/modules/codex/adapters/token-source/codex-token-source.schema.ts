import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { z } from "zod";

const count = z.number().int().nonnegative();

const usageSchema = z.object({
  input_tokens: count,
  cached_input_tokens: count,
  cache_write_input_tokens: count.default(0),
  output_tokens: count,
});

export type CodexUsage = z.infer<typeof usageSchema>;

export const codexLineSchema = z.object({
  timestamp: z.iso.datetime(),
  type: z.string(),
  payload: z.unknown(),
});

export type CodexLine = z.infer<typeof codexLineSchema>;

export const codexMetaSchema = z.object({
  type: z.literal("session_meta"),
  payload: z.object({
    id: z.string().min(1),
    session_id: z.string().nullish(),
    parent_thread_id: z.string().nullish(),
    forked_from_id: z.string().nullish(),
    agent_role: z.string().nullish(),
    agent_nickname: z.string().nullish(),
    cli_version: z.string().nullish(),
    originator: z.string().nullish().catch(null),
    timestamp: z.iso.datetime().nullish().catch(null),
  }),
});

export const codexTurnSchema = z.object({ model: z.string().min(1) });

export const codexRecordSchema = z.object({
  thread_id: z.string(),
  response_id: z.string().min(1),
  model: z.string().min(1).nullish(),
  usage: usageSchema,
});

export const codexOwnerSchema = z.object({ thread_id: z.string() });

export const codexSettingsSchema = z.object({
  type: z.literal("thread_settings_applied"),
  thread_id: z.string().nullish(),
  thread_settings: z.object({
    model: z.string().min(1),
    service_tier: z.string().nullish(),
  }),
});

export const codexGuardianMarkSchema = z.object({
  type: z.literal("raw_response_completed"),
  guardian: z.object({}),
});

export const codexGuardianSchema = z.object({
  response_id: z.string().min(1),
  guardian: z.object({ model: z.string().min(1) }),
  token_usage: usageSchema,
});

export const codexInstructionSchema = z.object({
  type: z.literal("message"),
  role: z.literal("developer"),
  content: z.array(z.object({ text: z.string().nullish() })),
});

export const codexAnswerSchema = z.union([
  z.object({
    type: z.enum([
      "custom_tool_call",
      "function_call",
      "image_generation_call",
      "local_shell_call",
      "reasoning",
      "tool_search_call",
    ]),
  }),
  z.object({ type: z.literal("message"), role: z.literal("assistant") }),
  z.object({
    type: z.literal("web_search_call"),
    action: z.object({ type: z.string() }).nullish(),
  }),
]);

export const codexToolOutputSchema = z.object({
  type: z.enum([
    "custom_tool_call_output",
    "function_call_output",
    "tool_search_output",
  ]),
  call_id: z.string().min(1),
});

export const codexTokenCountSchema = z.object({
  type: z.literal("token_count"),
  info: z.object({
    total_token_usage: z.object({ input_tokens: count, output_tokens: count }),
  }),
});

export const codexTurnEndSchema = z.object({
  type: z.enum(["task_complete", "turn_aborted", "turn_complete"]),
  last_agent_message: z.string().nullish(),
});

export const codexReviewEndSchema = z.union([
  z.object({ type: z.literal("exited_review_mode") }),
  z.object({
    type: z.literal("item_completed"),
    item: z.object({ type: z.literal("ExitedReviewMode") }),
  }),
]);

const untoldSchema = z.object({
  from: z.iso.datetime().nullable(),
  to: z.iso.datetime().nullable(),
  agentVersion: z.string().nullable(),
});

export type CodexUntold = z.infer<typeof untoldSchema>;

const rolloutStateSchema = z.object({
  end: count,
  model: z.string().nullable(),
  speed: z.string(),
  own: z.boolean(),
  searches: count,
  pending: untoldSchema.nullable(),
  understood: z.boolean(),
  reviewed: z.boolean(),
  recorded: z.boolean(),
  used: count.nullable(),
});

export type CodexRolloutState = z.infer<typeof rolloutStateSchema>;

const codexCursorSchema = z.object({
  rollouts: z.record(z.string(), rolloutStateSchema),
  unread: untoldSchema.nullable(),
  lastToldAt: z.iso.datetime().nullable(),
});

export type CodexCursor = z.infer<typeof codexCursorSchema>;

export const codexCursorJson = versionedJson(codexCursorSchema);
