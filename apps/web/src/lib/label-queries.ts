import { orpc } from "~/lib/host";
import type { Space } from "~/lib/in-space";

export function taskLabelsQuery(orgId: Space) {
  return orpc.label.tasks.queryOptions({ input: { orgId } });
}

export function usedLabelsQuery(orgId: Space) {
  return orpc.label.used.queryOptions({ input: { orgId } });
}
