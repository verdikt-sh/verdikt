import {
  createFileRoute,
  type SearchSchemaInput,
} from "@tanstack/react-router";

import { automationQuery } from "~/lib/automation-queries";

type EditAutomationSearch = {
  fill?: string | undefined;
  turnOn?: boolean | undefined;
};

export const Route = createFileRoute("/_app/automations/$automationId_/edit")({
  validateSearch: (
    search: EditAutomationSearch & SearchSchemaInput,
  ): EditAutomationSearch => ({
    ...(typeof search.fill === "string" ? { fill: search.fill } : {}),
    ...(search.turnOn === true ? { turnOn: true } : {}),
  }),
  loader: ({ context, params: { automationId } }) => {
    void context.queryClient
      .query(automationQuery(automationId))
      .catch(() => null);
  },
  staticData: { rightPanel: false },
});
