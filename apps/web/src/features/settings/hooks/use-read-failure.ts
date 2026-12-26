import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";

type Read = Pick<UseQueryResult, "error" | "errorUpdateCount" | "isPending">;

export function useReadFailure({
  error,
  errorUpdateCount,
  isPending,
}: Read): Error | null {
  const [last, setLast] = useState(error);
  if (error !== null && error !== last) {
    setLast(error);
  }
  return error ?? (isPending && errorUpdateCount > 0 ? last : null);
}
