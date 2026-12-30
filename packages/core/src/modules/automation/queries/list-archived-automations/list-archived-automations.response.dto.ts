export interface ArchivedAutomationResponseDto {
  automationId: string;
  name: string;
  flowName: string;
  repoName: string;
  removed: boolean;
  runs: number;
  runsFound: number;
  lastRunAt: Date;
  orgId: string | null;
}

export interface ListArchivedAutomationsResponseDto {
  search: string;
  automations: ArchivedAutomationResponseDto[];
}
