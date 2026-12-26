import { FindLaunchScriptQuery } from "@repo/core/modules/flow/queries/find-launch-script/find-launch-script.query";
import type { FindLaunchScriptResponseDto } from "@repo/core/modules/flow/queries/find-launch-script/find-launch-script.response.dto";
import type { FindLaunchScriptInput, LaunchScriptFound } from "@repo/sdk";

export function toFindLaunchScriptQuery(
  input: FindLaunchScriptInput,
): FindLaunchScriptQuery {
  return new FindLaunchScriptQuery({
    repoId: input.repoId,
    startRef: input.startRef,
  });
}

export function toLaunchScriptFound({
  found,
}: FindLaunchScriptResponseDto): LaunchScriptFound {
  return { found };
}
