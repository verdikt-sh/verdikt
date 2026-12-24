import type { StartCheck, StartSecret, StartSignIn } from "@repo/sdk";

export function lackingSecretsOf({ secrets }: StartCheck): StartSecret[] {
  return secrets.filter(({ ready }) => !ready);
}

export function unsignedServersOf({ signIns }: StartCheck): StartSignIn[] {
  return signIns.filter(({ signedIn }) => !signedIn);
}

export function startsWithQuestion(check: StartCheck): boolean {
  return (
    check.refused !== null ||
    check.missing.length > 0 ||
    lackingSecretsOf(check).length > 0 ||
    unsignedServersOf(check).length > 0 ||
    check.questions.length > 0
  );
}
