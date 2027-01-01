import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

import { Injectable } from "@nestjs/common";
import { RUN_REFS } from "@repo/core/modules/worktree/domain/worktree/worktree.types";

const LANE_REFS = "lanes";
const LAST_LEFT = "last";
const AWAY_HEAD = "head";
const LANES_SUFFIX = ".lanes";
const RUN_KEY_LENGTH = 12;
const EARLIER_KEY_LENGTH = 8;
const HEAD_LENGTH = 12;
const ARTIFACTS = ".verdikt/runs";
const DOCUMENTS = [".verdikt/tasks", ARTIFACTS];
const GIT_LINK = "gitdir: ";
const PARENT = "..";
const SEGMENTS = /[\\/]/u;

export interface LaneFolderInput {
  taskWorktree: string;
  runId: string;
  name: string;
}

export interface MadeLaneInput {
  path: string;
  runId: string;
  name: string;
}

export interface LaneRefsInput {
  laneId: string;
  taskId: string;
}

export interface LaneRefInput extends LaneRefsInput {
  head: string;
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
    return `${this.lanesFolderOf(taskWorktree)}/${runId.slice(-RUN_KEY_LENGTH)}/${name}`;
  }

  public isLaneFolder({ path, runId, name }: MadeLaneInput): boolean {
    return (
      isAbsolute(path) &&
      !path.split(SEGMENTS).includes(PARENT) &&
      [runId.slice(-RUN_KEY_LENGTH), runId.slice(0, EARLIER_KEY_LENGTH)].some(
        (key) => path.endsWith(`${LANES_SUFFIX}/${key}/${name}`),
      )
    );
  }

  public foldersAbove(lane: MadeLaneInput): string[] {
    if (!this.isLaneFolder(lane)) {
      return [];
    }
    const run = dirname(lane.path);
    return [run, dirname(run)];
  }

  public leftRefOf({ head, ...lane }: LaneRefInput): string {
    return `${this.laneRefsOf(lane)}/${head.slice(0, HEAD_LENGTH)}`;
  }

  public lastLeftRefOf(lane: LaneRefsInput): string {
    return `${this.laneRefsOf(lane)}/${LAST_LEFT}`;
  }

  public awayHeadRefOf(lane: LaneRefsInput): string {
    return `${this.laneRefsOf(lane)}/${AWAY_HEAD}`;
  }

  public gitFolderOf(path: string, link: string): string | null {
    return link.startsWith(GIT_LINK)
      ? resolve(path, link.slice(GIT_LINK.length).trim())
      : null;
  }

  public ignoredKeptOf(state: readonly string[]): string[] {
    return [...DOCUMENTS, ...state];
  }

  public archivedKeptOf(state: readonly string[]): string[] {
    return [ARTIFACTS, ...state];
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

  private laneRefsOf({ taskId, laneId }: LaneRefsInput): string {
    return `${RUN_REFS}/${taskId}/${LANE_REFS}/${laneId}`;
  }
}
