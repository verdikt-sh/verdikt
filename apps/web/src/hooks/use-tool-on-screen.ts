import { useParams, useSearch } from "@tanstack/react-router";

import { useToolGroups } from "~/api/tool.queries";
import { type ListedTool, toolAt } from "~/lib/tool-ref";

export function useToolOnScreen(): {
  name: string;
  address: string;
  listed: ListedTool | null;
  loading: boolean;
  failed: boolean;
} {
  const name = useParams({
    strict: false,
    select: ({ _splat }) => _splat ?? "",
  });
  const repo = useSearch({ strict: false, select: (search) => search.repo });
  const { groups, failed } = useToolGroups();
  return {
    name,
    address: `${repo ?? ""}:${name}`,
    listed: groups === null ? null : toolAt(groups, { name, repo }),
    loading: groups === null && !failed,
    failed: groups === null && failed,
  };
}
