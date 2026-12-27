import {
  createFileRoute,
  type SearchSchemaInput,
} from "@tanstack/react-router";

type NewAutomationSearch = { flow?: string | undefined };

export const Route = createFileRoute("/_app/automations/new")({
  validateSearch: (
    search: NewAutomationSearch & SearchSchemaInput,
  ): NewAutomationSearch =>
    typeof search.flow === "string" ? { flow: search.flow } : {},
  staticData: { rightPanel: false },
});
