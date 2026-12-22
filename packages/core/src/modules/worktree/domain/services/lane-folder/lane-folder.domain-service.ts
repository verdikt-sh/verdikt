import { isAbsolute, relative, sep } from "node:path";

import { Injectable } from "@nestjs/common";

const LANES_SUFFIX = ".lanes";
const RUN_KEY_LENGTH = 8;
const PARENT = "..";
const SEGMENTS = /[\\/]/u;

export interface LaneFolderInput {
  taskWorktree: string;
  runId: string;
  name: string;
}

export interface LaneFolderRemovalInput {
  path: string;
  realPath: string | null;
  realLanesFolder: string | null;
}

@Injectable()
export class LaneFolderDomainService {
  public lanesFolderOf(taskWorktree: string): string {
    return `${taskWorktree}${LANES_SUFFIX}`;
  }

  public laneFolderOf({ taskWorktree, runId, name }: LaneFolderInput): string {
    return `${this.lanesFolderOf(taskWorktree)}/${runId.slice(0, RUN_KEY_LENGTH)}/${name}`;
  }

  public mayRemove({
    path,
    realPath,
    realLanesFolder,
  }: LaneFolderRemovalInput): boolean {
    if (
      !isAbsolute(path) ||
      path.split(SEGMENTS).includes(PARENT) ||
      realPath === null ||
      realLanesFolder === null
    ) {
      return false;
    }
    const inside = relative(realLanesFolder, realPath);
    return (
      inside !== "" &&
      !isAbsolute(inside) &&
      inside !== PARENT &&
      !inside.startsWith(`${PARENT}${sep}`)
    );
  }
}
