import { exceptionCodeOf } from "@repo/sdk/electron-client";

const READ_AGAIN_MS = 2000;

export function isUnavailable(error: Error | null): boolean {
  return (
    error !== null && exceptionCodeOf(error) === "TEAM.DOCUMENT_UNAVAILABLE"
  );
}

export function readsAgainWhile(canOpen: boolean) {
  return ({ state }: { state: { error: Error | null } }): number | false =>
    canOpen && isUnavailable(state.error) ? READ_AGAIN_MS : false;
}
