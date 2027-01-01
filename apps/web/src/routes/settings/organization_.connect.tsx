import type { SearchSchemaInput } from "@tanstack/react-router";
import { createFileRoute } from "@tanstack/react-router";

type ConnectSearch = { to?: string };

function validateConnectSearch(
  search: ConnectSearch & SearchSchemaInput,
): ConnectSearch {
  return typeof search.to === "string" ? { to: search.to } : {};
}

export const Route = createFileRoute("/settings/organization_/connect")({
  validateSearch: validateConnectSearch,
});
