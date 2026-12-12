import type { Report } from "@repo/sdk";
import { useMutation } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

export function useCreateIssue() {
  return useMutation({
    mutationKey: orpc.problemReport.create.mutationKey(),
    mutationFn: (report: Report) => orpc.problemReport.create.call(report),
  });
}

export function useIssueFormLink() {
  return useMutation({
    mutationKey: orpc.problemReport.browserUrl.mutationKey(),
    mutationFn: (report: Report) => orpc.problemReport.browserUrl.call(report),
  });
}
