import type {
  LoadHoursInput,
  LoadHoursStored,
  LoadSharingInput,
} from "@repo/server-contract/load.contract";

import type { Viewer } from "~/access/viewer";
import { ShareLoadCommand } from "~/load/commands/share-load/share-load.command";
import { StoreLoadHoursCommand } from "~/load/commands/store-load-hours/store-load-hours.command";
import type { StoreLoadHoursResponseDto } from "~/load/commands/store-load-hours/store-load-hours.response.dto";

export function toStoreLoadHoursCommand(
  input: LoadHoursInput,
  viewer: Viewer,
): StoreLoadHoursCommand {
  return new StoreLoadHoursCommand({
    memberId: viewer.memberId,
    deviceId: viewer.sessionId,
    hours: input.rows.map((row) => ({
      hour: new Date(row.hour),
      subject: row.subject,
      subjectKey: row.subjectKey,
      part: row.part,
      repoName: row.repoName,
      repoRemote: row.repoRemote,
      taskId: row.taskId,
      cpuMedian: row.cpuMedian,
      cpuPeak: row.cpuPeak,
      memoryMedian: row.memoryMedian,
      memoryPeak: row.memoryPeak,
      minutes: row.minutes,
      versions: row.versions,
      commits: row.commits,
      skills: row.skills,
      flows: row.flows,
      machine: row.machine,
    })),
  });
}

export function toLoadHoursStored(
  stored: StoreLoadHoursResponseDto,
): LoadHoursStored {
  return { stored: stored.stored };
}

export function toShareLoadCommand(
  input: LoadSharingInput,
  viewer: Viewer,
): ShareLoadCommand {
  return new ShareLoadCommand({
    memberId: viewer.memberId,
    deviceId: viewer.sessionId,
    shares: input.shares,
  });
}
