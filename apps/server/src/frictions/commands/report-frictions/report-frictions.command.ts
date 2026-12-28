import { Command } from "@nestjs/cqrs";

import type { ReportFrictionsResponseDto } from "~/frictions/commands/report-frictions/report-frictions.response.dto";

export interface ReportedFrictionProps {
  id: string;
  reportedAt: Date;
  sentence: string;
  taskId: string;
  sessionId: string;
  repoName: string;
  repoRemote: string | null;
  model: string | null;
  claudeCodeVersion: string | null;
  agent: string | null;
  agentVersion: string | null;
}

export interface ReportFrictionsProps {
  memberId: string;
  frictions: readonly ReportedFrictionProps[];
}

export class ReportFrictionsCommand extends Command<ReportFrictionsResponseDto> {
  public constructor(public readonly props: ReportFrictionsProps) {
    super();
  }
}
