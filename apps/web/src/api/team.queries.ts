import type { MemberDocumentPathInput, PickUpRepo } from "@repo/sdk";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";

import { memberDocumentPathQuery, pickUpRepoQuery } from "~/lib/host-queries";

const NO_DOCUMENT: MemberDocumentPathInput = { taskId: "", path: "" };

export function useMemberDocumentPath(
  document: MemberDocumentPathInput | null,
): string | null {
  const query = useQuery({
    ...memberDocumentPathQuery(document ?? NO_DOCUMENT),
    enabled: document !== null,
    refetchOnWindowFocus: false,
  });
  return document === null ? null : (query.data?.path ?? null);
}

export function usePickUpRepo(taskId: string): UseQueryResult<PickUpRepo> {
  return useQuery(pickUpRepoQuery(taskId));
}
