import type { SentFrictions } from "@repo/core/modules/friction/domain/friction-upload/friction-upload.types";
import type { PutFrictionsRefusal } from "@repo/core/modules/server/domain/server/server-answer.types";

export const FRICTIONS_REFUSALS: Record<
  PutFrictionsRefusal,
  () => { value: SentFrictions }
> = { invalid: () => ({ value: "invalid" }) };
