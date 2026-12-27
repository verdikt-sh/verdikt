import { renderHook } from "@testing-library/react";

import { useAccountSignInActions } from "~/hooks/use-account-sign-ins";

export function forgetSignIns(keys: readonly string[]): void {
  const { result } = renderHook(() => useAccountSignInActions());
  for (const key of keys) {
    result.current.drop(key);
  }
}
