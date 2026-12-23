export type FlowEditSearch = { conversation?: string };

export function validateFlowEditSearch(
  search: Record<string, unknown>,
): FlowEditSearch {
  const { conversation } = search;
  return typeof conversation === "string" && conversation !== ""
    ? { conversation }
    : {};
}
