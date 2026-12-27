import { Inject, Injectable } from "@nestjs/common";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  SCRIPT_DISK_PORT,
  type ScriptDiskPort,
  type ScriptFile,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import type { ScriptName } from "@repo/core/modules/script/script.config";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  type WorktreePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

interface TaskScript {
  taskId: string;
  script: ScriptName;
}

@Injectable()
export class ScriptFileService {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
    private readonly trust: TrustService,
    @Inject(SCRIPT_DISK_PORT) private readonly disk: ScriptDiskPort,
    private readonly interpreters: ScriptInterpreterDomainService,
  ) {}

  public async isThere({ taskId, script }: TaskScript): Promise<boolean> {
    const place = await this.worktrees.placeOf(taskId);
    return (
      place !== null &&
      (await this.fileIn(place, { taskId, script })).kind !== "absent"
    );
  }

  public async read(
    place: WorktreePlace,
    script: TaskScript,
  ): Promise<{ root: string; file: ScriptFile }> {
    const root =
      place.repoId === null
        ? place.path
        : (await this.repos.get(place.repoId)).root;
    return { root, file: await this.fileIn(place, script) };
  }

  public async runsUnasked({ taskId, script }: TaskScript): Promise<boolean> {
    const place = await this.worktrees.placeOf(taskId);
    if (place === null) {
      return true;
    }
    const { root, file } = await this.read(place, { taskId, script });
    if (file.kind !== "found") {
      return file.kind === "absent";
    }
    const answer = await this.trust.check({
      root,
      script,
      content: file.content,
    });
    return answer.trusted !== null;
  }

  private async fileIn(
    place: WorktreePlace,
    { taskId, script }: TaskScript,
  ): Promise<ScriptFile> {
    return (await this.worktrees.ownsFolder(taskId))
      ? this.disk.read({
          worktree: place.path,
          path: this.interpreters.pathOf(script),
        })
      : { kind: "absent" };
  }
}
