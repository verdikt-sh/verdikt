import { oc } from "@orpc/contract";
import { z } from "zod";

export const putBackInputSchema = z.object({ taskId: z.uuid() });

export const putBackReadSchema = z.strictObject({ putBack: z.boolean() });

export const putBackSeenSchema = z.strictObject({ seen: z.literal(true) });

export const checkpointContract = {
  putBack: oc.input(putBackInputSchema).output(putBackReadSchema),
  putBackSeen: oc.input(putBackInputSchema).output(putBackSeenSchema),
};

export type PutBackInput = z.infer<typeof putBackInputSchema>;
export type PutBackRead = z.infer<typeof putBackReadSchema>;
export type PutBackSeen = z.infer<typeof putBackSeenSchema>;
