import { exceptionCodeOf } from "@repo/sdk/exception-codes";

import type { notify, notifyFailure } from "~/lib/notify";

export function failureNoticeOn(
  shown: (...notice: Parameters<typeof notify>) => void,
): typeof notifyFailure {
  return (error, fallback) => {
    const refused = exceptionCodeOf(error);
    if (typeof fallback === "string") {
      shown(refused ?? fallback);
      return;
    }
    shown(refused ?? fallback.code, fallback.values);
  };
}
