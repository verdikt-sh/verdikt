import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { z } from "zod";

const count = z.number().int().nonnegative();

export const claudeLineSchema = z.object({
  type: z.literal("assistant"),
  isApiErrorMessage: z.boolean().optional().catch(undefined),
  message: z
    .object({ model: z.string().optional() })
    .optional()
    .catch(undefined),
  timestamp: z.iso.datetime().optional().catch(undefined),
  version: z.string().optional().catch(undefined),
});

export const claudeDatedSchema = z.object({ timestamp: z.iso.datetime() });

const claudeUsageSchema = z.object({
  input_tokens: count,
  output_tokens: count,
  cache_read_input_tokens: count.nullish(),
  cache_creation_input_tokens: count.nullish(),
  cache_creation: z
    .object({
      ephemeral_5m_input_tokens: count.nullish(),
      ephemeral_1h_input_tokens: count.nullish(),
    })
    .nullish(),
  server_tool_use: z.object({ web_search_requests: count.nullish() }).nullish(),
  speed: z.string().nullish(),
  inference_geo: z.string().nullish(),
});

export type ClaudeUsage = z.infer<typeof claudeUsageSchema>;

export const claudeReplySchema = z.object({
  timestamp: z.iso.datetime(),
  isSidechain: z.boolean().optional(),
  agentId: z.string().optional(),
  attributionSkill: z.string().nullish(),
  attributionAgent: z.string().nullish(),
  message: z.object({
    id: z.string().min(1),
    model: z.string().min(1),
    usage: claudeUsageSchema,
    content: z.array(z.unknown()).catch([]),
  }),
});

export type ClaudeReply = z.infer<typeof claudeReplySchema>;

export const claudeWebSearchSchema = z.object({
  type: z.literal("tool_use"),
  name: z.literal("WebSearch"),
  id: z.string().min(1),
});

export const claudeUserSchema = z.object({
  type: z.literal("user"),
  timestamp: z.iso.datetime().optional().catch(undefined),
  version: z.string().optional().catch(undefined),
  uuid: z.string().optional().catch(undefined),
  parentUuid: z.string().nullish().catch(undefined),
  message: z.object({ content: z.array(z.unknown()).catch([]) }),
  toolUseResult: z
    .object({ searchCount: count.optional().catch(undefined) })
    .optional()
    .catch(undefined),
});

export const claudeToolResultSchema = z.object({
  type: z.literal("tool_result"),
  tool_use_id: z.string(),
  is_error: z.boolean().nullish(),
  content: z.string().catch(""),
});

export const claudeCompactedSchema = z.object({
  type: z.literal("system"),
  subtype: z.literal("compact_boundary"),
  agentId: z.string().optional().catch(undefined),
  timestamp: z.iso.datetime(),
  version: z.string().optional().catch(undefined),
  compactMetadata: z
    .object({ durationMs: count.optional() })
    .optional()
    .catch(undefined),
});

export const claudeCallSchema = z.object({
  type: z.literal("attachment"),
  uuid: z.string().optional().catch(undefined),
  parentUuid: z.string().nullish().catch(undefined),
  timestamp: z.iso.datetime(),
  version: z.string().optional().catch(undefined),
  attachment: z.object({
    type: z.literal("model_call"),
    source: z.string().optional().catch(undefined),
    sent: z
      .object({
        model: z.string().min(1),
        from: z.object({
          runs: z.array(z.object({ agentId: z.string().optional() })),
        }),
      })
      .optional()
      .catch(undefined),
    came: z
      .object({ requestId: z.string().min(1), usage: claudeUsageSchema })
      .optional()
      .catch(undefined),
  }),
});

const claudeCursorSchema = z.object({
  offsets: z.record(z.string(), count),
  unread: z
    .object({
      from: z.iso.datetime().nullable(),
      to: z.iso.datetime().nullable(),
      agentVersion: z.string().nullable(),
    })
    .nullable(),
  lastToldAt: z.iso.datetime().nullable(),
  subagents: z.record(z.string(), z.string()),
  searches: z.record(
    z.string(),
    z.object({
      model: z.string(),
      speed: z.string(),
      subagent: z.string().nullable(),
      skill: z.string().nullable(),
    }),
  ),
  compactions: z.object({
    asked: z.record(
      z.string(),
      z.object({ model: z.string(), agentId: z.string().nullable() }),
    ),
    answered: z.array(
      z.object({ at: z.iso.datetime(), agentId: z.string().nullable() }),
    ),
    uncalled: z.array(
      z.object({
        from: z.iso.datetime(),
        to: z.iso.datetime(),
        agentId: z.string().nullable(),
        agentVersion: z.string().nullable(),
      }),
    ),
  }),
});

export type ClaudeCursor = z.infer<typeof claudeCursorSchema>;

export const FROM_THE_START: ClaudeCursor = {
  offsets: {},
  unread: null,
  lastToldAt: null,
  subagents: {},
  searches: {},
  compactions: { asked: {}, answered: [], uncalled: [] },
};

export const claudeCursorJson = versionedJson(z.unknown()).nextVersion(
  claudeCursorSchema,
  () => FROM_THE_START,
);
