import { orpc } from "~/lib/host";

export function storageChoicesQuery() {
  return orpc.deviceStorage.choices.queryOptions();
}
