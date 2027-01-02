import {
  PTY_KEYS,
  PTY_STATUS_REPORTS,
  PTY_TYPING_OUTCOMES,
} from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import { z } from "zod";

export const PTY_PROCESS_BEAT_MS = 5000;

const sizeSchema = z.object({ cols: z.number(), rows: z.number() });

export const hostToPtyProcessSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("spawn"),
    requestId: z.string(),
    terminalId: z.string(),
    withPort: z.boolean(),
    spawn: z.object({
      command: z.string(),
      args: z.array(z.string()),
      cwd: z.string(),
      env: z.record(z.string(), z.string()),
      size: sizeSchema,
      statusReports: z.boolean(),
      lastScreen: z.boolean(),
    }),
  }),
  z.object({
    type: z.literal("resize"),
    terminalId: z.string(),
    size: sizeSchema,
  }),
  z.object({
    type: z.literal("attach"),
    terminalId: z.string(),
    attachId: z.string(),
  }),
  z.object({ type: z.literal("freeze"), terminalId: z.string() }),
  z.object({ type: z.literal("dispose"), terminalId: z.string() }),
  z.object({
    type: z.literal("hand-over"),
    requestId: z.string(),
    terminalId: z.string(),
  }),
  z.object({
    type: z.literal("type"),
    requestId: z.string(),
    terminalId: z.string(),
    typing: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("message"), text: z.string() }),
      z.object({ kind: z.literal("keys"), keys: z.array(z.enum(PTY_KEYS)) }),
    ]),
  }),
]);

export const ptyProcessToHostSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("spawned"),
    requestId: z.string(),
    pid: z.number(),
  }),
  z.object({
    type: z.literal("spawn-failed"),
    requestId: z.string(),
    error: z.string(),
  }),
  z.object({
    type: z.literal("exited"),
    terminalId: z.string(),
    exit: z.object({
      code: z.number().nullable(),
      signal: z.string().nullable(),
      error: z.string().nullable(),
    }),
  }),
  z.object({
    type: z.literal("port-closed"),
    terminalId: z.string(),
    attachId: z.string().nullable(),
  }),
  z.object({
    type: z.literal("status-report"),
    terminalId: z.string(),
    report: z.enum(PTY_STATUS_REPORTS),
  }),
  z.object({
    type: z.literal("last-screen"),
    terminalId: z.string(),
    screen: z.string(),
  }),
  z.object({ type: z.literal("frozen"), terminalId: z.string() }),
  z.object({ type: z.literal("beat") }),
  z.object({
    type: z.literal("handed-over"),
    requestId: z.string(),
    handed: z.boolean(),
  }),
  z.object({
    type: z.literal("typed"),
    requestId: z.string(),
    outcome: z.enum(PTY_TYPING_OUTCOMES),
  }),
]);

export type HostToPtyProcess = z.infer<typeof hostToPtyProcessSchema>;

export type PtyProcessToHost = z.infer<typeof ptyProcessToHostSchema>;

export type PtySpawnRequest = Extract<HostToPtyProcess, { type: "spawn" }>;

export type PtyTypingRequest = Extract<HostToPtyProcess, { type: "type" }>;

export type PtyHandOverRequest = Extract<
  HostToPtyProcess,
  { type: "hand-over" }
>;
