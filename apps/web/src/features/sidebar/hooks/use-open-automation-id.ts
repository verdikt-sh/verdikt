import { useParams, useSearch } from "@tanstack/react-router";

import { useRunOfTask } from "~/api/automation.queries";

type OpenAutomationId = { id: string | null; ofArchivedRun: boolean };

export function useOpenAutomationId(): OpenAutomationId {
  const id = useParams({
    strict: false,
    select: (params) => params.automationId ?? null,
  });
  const archivedTaskId = useParams({
    strict: false,
    select: (params) => params.archivedTaskId ?? null,
  });
  const fromAutomation = useSearch({
    strict: false,
    select: (search) => search.from === "automation",
  });
  const run = useRunOfTask(fromAutomation ? archivedTaskId : null);
  return {
    id: id ?? run?.automationId ?? null,
    ofArchivedRun: id === null && run?.automationId !== undefined,
  };
}
