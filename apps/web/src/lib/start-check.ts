import type {
  StartCheck,
  StartSecret,
  StartSignIn,
  StartTool,
} from "@repo/sdk";

export function lackingSecretsOf({ secrets }: StartCheck): StartSecret[] {
  return secrets.filter(({ ready }) => !ready);
}

export function unsignedServersOf({ signIns }: StartCheck): StartSignIn[] {
  return signIns.filter(({ signedIn }) => !signedIn);
}

export function toolsAskedOf({ tools }: StartCheck): StartTool[] {
  return tools?.questions ?? [];
}

export function withoutTheTools(
  check: StartCheck,
  leftOut: readonly string[],
): StartCheck {
  const { tools } = check;
  if (tools === null || leftOut.length === 0) return check;
  return {
    ...check,
    tools: {
      ...tools,
      questions: tools.questions.filter(({ name }) => !leftOut.includes(name)),
    },
  };
}

export function startsWithQuestion(check: StartCheck): boolean {
  return (
    check.refused !== null ||
    check.missing.length > 0 ||
    lackingSecretsOf(check).length > 0 ||
    unsignedServersOf(check).length > 0 ||
    check.questions.length > 0 ||
    toolsAskedOf(check).length > 0
  );
}
