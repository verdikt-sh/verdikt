import { useServer } from "~/api/server.queries";
import { connectionOf } from "~/hooks/use-current-connection";

const UNNAMED = "your organisation";

export function useOrganisationName(orgId: string | null): string {
  return connectionOf(useServer().data, orgId)?.organisation?.name ?? UNNAMED;
}
