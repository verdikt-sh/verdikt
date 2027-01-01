import { Injectable } from "@nestjs/common";
import { TASKS_FOLDER } from "@repo/core/modules/worktree/domain/worktree/worktree.types";

@Injectable()
export class DocumentNameDomainService {
  public nameOf(path: string): string {
    if (!path.startsWith(`${TASKS_FOLDER}/`)) {
      return path;
    }
    const [, ...name] = path.slice(TASKS_FOLDER.length + 1).split("/");
    return name.join("/");
  }
}
