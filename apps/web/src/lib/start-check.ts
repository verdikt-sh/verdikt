import type {
  CreateTaskInput,
  StartCheck,
  StartQuestion,
  StartSecret,
  StartSignIn,
  StartTool,
  TrustFlowInput,
} from "@repo/sdk";

export type StartAnswers = Pick<CreateTaskInput, "withoutTools" | "askToolsOf">;

type Trusted = Pick<TrustFlowInput, "questions" | "tools" | "flowTrusts">;

export const NO_ANSWERS: StartAnswers = { withoutTools: [], askToolsOf: [] };

export function preparesWorktree({ role }: StartQuestion): boolean {
  return role === "launch";
}

export function lackingSecretsOf({ secrets }: StartCheck): StartSecret[] {
  return secrets.filter(({ ready }) => !ready);
}

export function unsignedServersOf({ signIns }: StartCheck): StartSignIn[] {
  return signIns.filter(({ signedIn }) => !signedIn);
}

export function toolsAskedOf({ tools }: StartCheck): StartTool[] {
  return tools?.questions ?? [];
}

export function askedAfter(
  check: StartCheck,
  { withoutTools, askToolsOf }: StartAnswers,
): StartCheck {
  const { tools, flowTrusts } = check;
  return {
    ...check,
    flowTrusts: flowTrusts.filter(({ flow }) => !askToolsOf.includes(flow)),
    tools: tools && {
      ...tools,
      questions: tools.questions.filter(
        ({ name }) => !withoutTools.includes(name),
      ),
    },
  };
}

export function toolsByThemselvesOf(check: StartCheck): StartTool[] {
  const covered = new Set(check.flowTrusts.flatMap(({ tools }) => tools));
  return toolsAskedOf(check).filter(({ name }) => !covered.has(name));
}

export function trustedBy(check: StartCheck): Trusted {
  return {
    questions: check.questions,
    tools: toolsByThemselvesOf(check).map(({ name, fingerprint }) => ({
      name,
      fingerprint,
    })),
    flowTrusts: check.flowTrusts.map(({ flow, fingerprint }) => ({
      flow,
      fingerprint,
    })),
  };
}

export function trustedCountOf({
  questions,
  tools,
  flowTrusts,
}: Trusted): number {
  return questions.length + tools.length + flowTrusts.length;
}

export function withoutToolsNow(
  { withoutTools, askToolsOf }: StartAnswers,
  check: StartCheck,
): StartAnswers {
  return {
    askToolsOf,
    withoutTools: [
      ...withoutTools,
      ...toolsAskedOf(check).map(({ name }) => name),
    ],
  };
}

export function askToolsNow(
  { withoutTools, askToolsOf }: StartAnswers,
  check: StartCheck,
): StartAnswers {
  return {
    withoutTools,
    askToolsOf: [...askToolsOf, ...check.flowTrusts.map(({ flow }) => flow)],
  };
}

export function startsWithQuestion(check: StartCheck): boolean {
  return (
    check.refused !== null ||
    check.missingAgents.length > 0 ||
    check.missing.length > 0 ||
    lackingSecretsOf(check).length > 0 ||
    unsignedServersOf(check).length > 0 ||
    check.questions.length > 0 ||
    toolsAskedOf(check).length > 0 ||
    check.flowTrusts.length > 0
  );
}
