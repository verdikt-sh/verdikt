import type {
  Diagnostics,
  DiagnosticsInput,
  Report,
  ReportDraftInput,
  ReportWriting,
} from "@repo/sdk";
import {
  queryOptions,
  skipToken,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { orpc } from "~/lib/host";

export function useGatherDiagnostics() {
  const queryClient = useQueryClient();
  return (input: DiagnosticsInput): Promise<Diagnostics> =>
    queryClient.query({
      ...orpc.problemReport.diagnostics.queryOptions({ input }),
      staleTime: 0,
      gcTime: 0,
      retry: false,
    });
}

export function useReportDiagnostics(input: DiagnosticsInput | null) {
  return useQuery({
    ...orpc.problemReport.diagnostics.queryOptions({
      input: input ?? skipToken,
    }),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export function useReportTracker() {
  return useQuery({
    ...orpc.problemReport.tracker.queryOptions(),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export function useReportDraft(input: ReportDraftInput | null) {
  return useQuery({
    ...orpc.problemReport.draft.queryOptions({ input: input ?? skipToken }),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

async function writtenOnce(
  draft: Report,
  signal: AbortSignal,
): Promise<ReportWriting> {
  const writing = await orpc.problemReport.watchWriting.call(
    { draft },
    { signal },
  );
  const end = () => {
    void writing.return().catch(() => undefined);
  };
  signal.addEventListener("abort", end, { once: true });
  try {
    signal.throwIfAborted();
    const { value, done } = await writing.next();
    return done === true ? { kind: "unavailable" } : value;
  } finally {
    signal.removeEventListener("abort", end);
    end();
  }
}

export function useReportWriting(draft: Report | null) {
  return useQuery(
    queryOptions({
      queryKey: orpc.problemReport.watchWriting.queryKey({
        input: draft === null ? skipToken : { draft },
      }),
      queryFn:
        draft === null ? skipToken : ({ signal }) => writtenOnce(draft, signal),
      staleTime: Infinity,
      gcTime: 0,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    }),
  );
}
