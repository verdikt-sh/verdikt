import { Injectable } from "@nestjs/common";
import type { VariantPlace } from "@repo/core/modules/flow/domain/flow/variant.types";
import { RUN_REFS } from "@repo/core/modules/worktree/domain/worktree/worktree.types";
import {
  absoluteVariantDirOf,
  namesAVariant,
  VARIANT_RUNS_FOLDER,
  VARIANT_START_FOLDER,
  type VariantDir,
  variantStepDirOf,
} from "@repo/sdk/variant-path";

const DOCUMENTS = "documents";
const STATE = "state";
const FILES = "files";

export const SET_ASIDE_FOLDERS = [DOCUMENTS, STATE, FILES] as const;

export interface VariantStepPlace {
  worktree: string;
  taskId: string;
  key: string;
  folder: string;
}

export interface VariantDirPlace {
  step: VariantStepPlace;
  slug: string;
}

export interface MergeAttempt {
  seq: number;
  lane: string | null;
  attempt: string | null;
}

@Injectable()
export class VariantPlaceDomainService {
  public stepOf(
    { worktree, taskId }: { worktree: string; taskId: string },
    place: VariantPlace,
  ): VariantStepPlace {
    return { worktree, taskId, key: place.key, folder: place.folder };
  }

  public dirPlaceOf(
    { worktree, taskId }: { worktree: string; taskId: string },
    { key, folder, slug }: VariantDir,
  ): VariantDirPlace | null {
    return namesAVariant({ key, folder, slug })
      ? { step: { worktree, taskId, key, folder }, slug }
      : null;
  }

  public pathIn(worktree: string, absolute: string): string {
    return absolute.slice(worktree.length + 1);
  }

  public runsFolder(worktree: string): string {
    return `${worktree}/${VARIANT_RUNS_FOLDER}`;
  }

  public taskRefs(taskId: string): string {
    return `${RUN_REFS}/${taskId}/`;
  }

  public startRef(step: VariantStepPlace): string {
    return this.refOf(step, VARIANT_START_FOLDER);
  }

  public refOf(step: VariantStepPlace, slug: string): string {
    return `${this.taskRefs(step.taskId)}${step.key}/${step.folder}/${slug}`;
  }

  public mergeRef(
    step: VariantStepPlace,
    { seq, lane, attempt }: MergeAttempt,
  ): string {
    const merge = this.mergeSlug(seq);
    if (attempt !== null) {
      const from = lane ?? VARIANT_START_FOLDER;
      return this.refOf(step, `${merge}.again/${attempt}/${from}`);
    }
    return this.refOf(step, lane === null ? merge : `${merge}.${lane}`);
  }

  public resetRefs(step: VariantStepPlace, slug: string): string {
    return this.refOf(step, `${VARIANT_START_FOLDER}.reset.${slug}`);
  }

  public resetRef(
    step: VariantStepPlace,
    { slug, playedAt }: { slug: string; playedAt: number },
  ): string {
    return `${this.resetRefs(step, slug)}/${String(playedAt)}`;
  }

  public resetLeftRef(
    step: VariantStepPlace,
    { slug, commit }: { slug: string; commit: string },
  ): string {
    return `${this.refOf(step, `${VARIANT_START_FOLDER}.left.${slug}`)}/${commit}`;
  }

  public keepRef(step: VariantStepPlace, seq: number): string {
    return this.refOf(step, `${VARIANT_START_FOLDER}.keep/${String(seq)}`);
  }

  public leftOutRef(
    step: VariantStepPlace,
    { seq, lane }: { seq: number; lane: string },
  ): string {
    return this.refOf(step, `${this.mergeSlug(seq)}.left-out/${lane}`);
  }

  public wroteRef(step: VariantStepPlace, seq: number): string {
    return this.refOf(step, `${VARIANT_START_FOLDER}.wrote-${String(seq)}`);
  }

  public mergeRefs(
    step: VariantStepPlace,
    { seq, lanes }: { seq: number; lanes: readonly string[] },
  ): string[] {
    const merge = this.mergeSlug(seq);
    return [
      merge,
      ...lanes.map((lane) => `${merge}.${lane}`),
      `${merge}.again/`,
      `${merge}.left-out/`,
    ]
      .map((slug) => this.refOf(step, slug))
      .concat(this.wroteRef(step, seq));
  }

  private mergeSlug(seq: number): string {
    return `${VARIANT_START_FOLDER}.merge-${String(seq)}`;
  }

  public startFolder(step: VariantStepPlace): string {
    return this.folderOf(step, VARIANT_START_FOLDER);
  }

  public stepFolder({ worktree, key, folder }: VariantStepPlace): string {
    return `${worktree}/${variantStepDirOf({ key, folder })}`;
  }

  public folderOf(step: VariantStepPlace, slug: string): string {
    const { worktree, key, folder } = step;
    return absoluteVariantDirOf(worktree, { key, folder, slug });
  }

  public documentsOf(folder: string): string {
    return `${folder}/${DOCUMENTS}`;
  }

  public stateOf(folder: string, path: string): string {
    return `${folder}/${STATE}/${path}`;
  }

  public filesOf(folder: string): string {
    return `${folder}/${FILES}`;
  }
}
