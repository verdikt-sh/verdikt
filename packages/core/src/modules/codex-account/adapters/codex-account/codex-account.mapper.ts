import type { AccountStatus } from "@repo/core/modules/codex-account/adapters/codex-account/codex-account.port";
import {
  accountAnswerSchema,
  answerIdSchema,
  signInAnswerSchema,
  signInEndSchema,
} from "@repo/core/modules/codex-account/adapters/codex-account/codex-account.schema";

export const QUESTION_ID = 2;

const UNKNOWN_PLAN = "unknown";

function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function isAnswer(line: string): boolean {
  const read = answerIdSchema.safeParse(parsed(line));
  return read.success && read.data.id === QUESTION_ID;
}

export function requestsOf(
  method: string,
  params: Record<string, unknown>,
): string {
  return [
    {
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "verdikt", version: "1" } },
    },
    { method: "initialized" },
    { id: QUESTION_ID, method, params },
  ]
    .map((request) => `${JSON.stringify(request)}\n`)
    .join("");
}

export function statusIn(
  line: string,
  { own }: { own: boolean },
): AccountStatus | null {
  const read = accountAnswerSchema.safeParse(parsed(line));
  if (!read.success) {
    return null;
  }
  const { account, requiresOpenaiAuth } = read.data.result;
  if (!own && !requiresOpenaiAuth) {
    return { kind: "outside-sign-in", by: "model_provider" };
  }
  const plan = account?.planType ?? null;
  return {
    kind: "read",
    signedIn: account !== null || !requiresOpenaiAuth,
    email: account?.email ?? null,
    plan: plan === UNKNOWN_PLAN ? null : plan,
  };
}

export function signInUrlIn(line: string): string | null {
  const read = signInAnswerSchema.safeParse(parsed(line));
  return read.success ? read.data.result.authUrl : null;
}

export function signInEndIn(line: string): { success: boolean } | null {
  const read = signInEndSchema.safeParse(parsed(line));
  return read.success ? { success: read.data.params.success } : null;
}
