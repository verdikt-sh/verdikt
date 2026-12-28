import type {
  FrictionsReportInput,
  FrictionsStored,
} from "@repo/server-contract/frictions.contract";

import type { Viewer } from "~/access/viewer";
import { ReportFrictionsCommand } from "~/frictions/commands/report-frictions/report-frictions.command";
import type { ReportFrictionsResponseDto } from "~/frictions/commands/report-frictions/report-frictions.response.dto";

export function toReportFrictionsCommand(
  input: FrictionsReportInput,
  viewer: Viewer,
): ReportFrictionsCommand {
  return new ReportFrictionsCommand({
    memberId: viewer.memberId,
    frictions: input.frictions.map((friction) => ({
      id: friction.id,
      reportedAt: new Date(friction.reportedAt),
      sentence: friction.sentence,
      taskId: friction.taskId,
      sessionId: friction.sessionId,
      repoName: friction.repo.name,
      repoRemote: friction.repo.remote,
      model: friction.model,
      claudeCodeVersion: friction.claudeCodeVersion,
      agent: friction.agent ?? null,
      agentVersion: friction.agentVersion ?? null,
    })),
  });
}

export function toFrictionsStored(
  reported: ReportFrictionsResponseDto,
): FrictionsStored {
  return { stored: reported.stored };
}
