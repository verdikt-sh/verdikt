import { oc } from "@orpc/contract";
import { z } from "zod";

export const terminalProgramSchema = z.enum(["claude", "shell"]);

export const terminalSizeSchema = z.object({
  cols: z.int().min(1).max(1000),
  rows: z.int().min(1).max(1000),
});

export const openTerminalInputSchema = terminalSizeSchema.extend({
  terminalId: z.uuid(),
  program: terminalProgramSchema,
  cwd: z.string().regex(/^\//u).nullable(),
  taskId: z.uuid().nullable().default(null),
  sessionId: z.uuid().nullable().default(null),
});

export const resizeTerminalInputSchema = terminalSizeSchema.extend({
  terminalId: z.uuid(),
});

export const attachTerminalInputSchema = z.object({
  terminalId: z.uuid(),
});

export const closeTerminalInputSchema = z.object({
  terminalId: z.uuid(),
});

export const terminalDoneSchema = z.null();

export const foregroundCommandsInputSchema = z.object({
  taskId: z.uuid(),
});

export const foregroundCommandsSchema = z.strictObject({
  commands: z.array(z.string()),
});

export const terminalContract = {
  open: oc.input(openTerminalInputSchema).output(terminalDoneSchema),
  resize: oc.input(resizeTerminalInputSchema).output(terminalDoneSchema),
  attach: oc.input(attachTerminalInputSchema).output(terminalDoneSchema),
  close: oc.input(closeTerminalInputSchema).output(terminalDoneSchema),
  foregroundCommands: oc
    .input(foregroundCommandsInputSchema)
    .output(foregroundCommandsSchema),
};

export type TerminalProgram = z.infer<typeof terminalProgramSchema>;
export type TerminalSize = z.infer<typeof terminalSizeSchema>;
export type TerminalDone = z.infer<typeof terminalDoneSchema>;
export type OpenTerminalInput = z.infer<typeof openTerminalInputSchema>;
export type ResizeTerminalInput = z.infer<typeof resizeTerminalInputSchema>;
export type AttachTerminalInput = z.infer<typeof attachTerminalInputSchema>;
export type CloseTerminalInput = z.infer<typeof closeTerminalInputSchema>;
export type ForegroundCommandsInput = z.infer<
  typeof foregroundCommandsInputSchema
>;
export type ForegroundCommands = z.infer<typeof foregroundCommandsSchema>;
