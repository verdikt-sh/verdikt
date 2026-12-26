import { Query } from "@nestjs/cqrs";
import type { FindLaunchScriptResponseDto } from "@repo/core/modules/flow/queries/find-launch-script/find-launch-script.response.dto";

export interface FindLaunchScriptProps {
  repoId: string;
  startRef: string | null;
}

export class FindLaunchScriptQuery extends Query<FindLaunchScriptResponseDto> {
  public constructor(public readonly props: FindLaunchScriptProps) {
    super();
  }
}
