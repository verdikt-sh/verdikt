import {
  useKnownConnections,
  useSignedOutOrganisations,
} from "~/api/server.queries";
import type { NameOfScope } from "~/features/settings/lib/send-choices";
import { DEFAULT_SCOPE } from "~/lib/storage-search";

export function useScopeName(): NameOfScope {
  const { connections } = useKnownConnections();
  const signedOut = useSignedOutOrganisations();
  return (scope) => {
    if (scope === DEFAULT_SCOPE) {
      return "Default";
    }
    if (scope === "personal") {
      return "Personal tasks";
    }
    return (
      connections?.find(({ orgId }) => orgId === scope)?.organisation.name ??
      signedOut.find(({ orgId }) => orgId === scope)?.name ??
      "Unknown organization"
    );
  };
}
