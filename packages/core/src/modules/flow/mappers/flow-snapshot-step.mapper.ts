import {
  ASK_FIELD_TYPES,
  FLOW_LEVELS,
  INPUT_TYPES,
  OUTPUT_TYPES,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { MCP_SERVER_ORIGINS } from "@repo/core/modules/mcp-server/mcp-server.service";
import { SESSION_PERMISSION_MODES } from "@repo/core/modules/session/session.service";
import { z } from "zod";

export const frozenMcpServerSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("local"),
    name: z.string(),
    origin: z.enum(MCP_SERVER_ORIGINS),
    root: z.string(),
    file: z.string(),
    command: z.string(),
    args: z.array(z.string()),
    secrets: z.array(z.string()),
  }),
  z.object({
    kind: z.literal("remote"),
    name: z.string(),
    origin: z.enum(MCP_SERVER_ORIGINS),
    url: z.string(),
  }),
]);

export const frozenScriptSchema = z.object({
  level: z.enum(FLOW_LEVELS),
  root: z.string(),
  path: z.string(),
  fingerprint: z.string(),
  content: z.string(),
});

export const outputDeclarationsSchema = z
  .array(
    z.object({
      key: z.string(),
      type: z.enum(OUTPUT_TYPES),
      required: z.boolean(),
      secret: z.boolean(),
    }),
  )
  .nullable();

export const snapshotOutputsSchema = z
  .array(
    z.object({
      key: z.string(),
      type: z.enum(OUTPUT_TYPES),
      required: z.boolean(),
      secret: z.boolean(),
      refresh: frozenScriptSchema.nullable(),
      show: z.boolean(),
    }),
  )
  .nullable();

export const inputValueSchema = z.object({
  name: z.string(),
  value: z.string(),
  type: z.enum(INPUT_TYPES),
  secret: z.boolean(),
});

const routeTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("step"), id: z.string() }),
  z.object({ kind: z.literal("end") }),
  z.object({ kind: z.literal("below") }),
]);

export const stepRouteSchema = z.object({
  answer: z.object({ step: z.string(), key: z.string() }).nullable(),
  next: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("jump"), to: routeTargetSchema }),
    z.object({
      kind: z.literal("table"),
      edges: z.array(z.object({ answer: z.string(), to: routeTargetSchema })),
    }),
  ]),
  max: z.number().int().positive().nullable(),
});

export const snapshotAskStepSchema = z.object({
  kind: z.literal("ask"),
  id: z.string(),
  question: z.string(),
  fields: z.array(
    z.object({
      name: z.string(),
      type: z.enum(ASK_FIELD_TYPES),
      label: z.string().nullable(),
      required: z.boolean(),
      options: z.array(z.string()),
    }),
  ),
  transition: z.literal("goes-on"),
  foreach: z.null(),
  outputs: z.null(),
  route: stepRouteSchema.nullable(),
});

export const snapshotNotifySchema = z
  .object({
    script: frozenScriptSchema,
    with: z.record(z.string(), z.string()),
    secrets: z.array(z.string()),
  })
  .nullable();

export const snapshotChooseStepSchema = z.object({
  kind: z.literal("choose"),
  id: z.string(),
  variants: z.string(),
  question: z.string().nullable(),
  judge: z.object({ step: z.string(), key: z.string().nullable() }).nullable(),
  decides: z.boolean(),
  transition: z.literal("goes-on"),
  foreach: z.null(),
  outputs: z.null(),
  route: stepRouteSchema.nullable(),
  notify: snapshotNotifySchema,
});

export const snapshotLaunchSchema = z.object({
  permissionMode: z.enum(SESSION_PERMISSION_MODES),
  fastMode: z.boolean(),
});
