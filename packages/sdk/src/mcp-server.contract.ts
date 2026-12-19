import { oc } from "@orpc/contract";
import { z } from "zod";

import { prepareFlowInputSchema } from "./flow-local.js";

export const startSignInSchema = z.strictObject({
  server: z.string(),
  url: z.string(),
  signedIn: z.boolean(),
});

export const signInServerInputSchema = prepareFlowInputSchema.extend({
  server: z.string().min(1).max(128),
});

export const serverSignInSchema = z.strictObject({
  state: z.enum(["signed-in", "opened", "unavailable"]),
  url: z.url().nullable(),
});

export const serverSignInSettledSchema = z.strictObject({
  signedIn: z.boolean(),
});

export const mcpServerContract = {
  signIn: oc.input(signInServerInputSchema).output(serverSignInSchema),
  signInSettled: oc
    .input(signInServerInputSchema)
    .output(serverSignInSettledSchema),
};

export type StartSignIn = z.infer<typeof startSignInSchema>;
export type SignInServerInput = z.infer<typeof signInServerInputSchema>;
export type ServerSignIn = z.infer<typeof serverSignInSchema>;
export type ServerSignInSettled = z.infer<typeof serverSignInSettledSchema>;
