import type { FlowProblemDetail } from "@repo/sdk";

export function fixRequestOf({
  reason,
  files,
  place,
}: FlowProblemDetail): string {
  const where =
    place === null
      ? files.join(", ")
      : `${files[0] ?? ""}, line ${String(place.line)}`;
  return `Fix this error: ${reason}\nIt is in ${where}.`;
}
