import type { MemberDocumentPathInput } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { memberDocumentPathQuery } from "~/lib/host-queries";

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
