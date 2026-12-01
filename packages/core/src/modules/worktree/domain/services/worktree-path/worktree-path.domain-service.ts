import { basename, dirname, extname, isAbsolute } from "node:path";

import { Injectable } from "@nestjs/common";
import { TASKS_FOLDER } from "@repo/core/modules/worktree/domain/worktree/worktree.types";

const SEPARATOR = "/";
const NUL = "\0";
const HERE = ".";
const PARENT = "..";
const BACKSLASH = "\\";

export interface TaskFolderName {
  slug: string;
  name: string;
}

export interface TakenFoldersInput {
  folder: string;
  real: string | null;
  onDisk: readonly string[];
  kept: readonly string[];
  held: readonly string[];
}

@Injectable()
export class WorktreePathDomainService {
  public safe(path: string): string | null {
    if (path.includes(NUL) || path.startsWith(SEPARATOR) || isAbsolute(path)) {
      return null;
    }
    const segments = path
      .split(SEPARATOR)
      .filter((segment) => segment !== "" && segment !== HERE);
    if (segments.length === 0 || segments.includes(PARENT)) {
      return null;
    }
    return segments.join(SEPARATOR);
  }

  public takenFolders({
    folder,
    real,
    onDisk,
    kept,
    held,
  }: TakenFoldersInput): string[] {
    const inFolder = (path: string): boolean => dirname(path) === folder;
    const inEither = (path: string): boolean =>
      inFolder(path) || dirname(path) === real;
    return [
      ...onDisk,
      ...kept.filter(inFolder).map((path) => basename(path)),
      ...held.filter(inEither).map((path) => basename(path)),
    ];
  }

  public absolute(path: string): string | null {
    return isAbsolute(path) && !path.includes(NUL) ? path : null;
  }

  public taskFolder(slug: string): string {
    return `${TASKS_FOLDER}/${slug}`;
  }

  public taskFolderFileOf(path: string): TaskFolderName | null {
    const prefix = `${TASKS_FOLDER}${SEPARATOR}`;
    if (!path.startsWith(prefix)) {
      return null;
    }
    const [slug, name, ...deeper] = path.slice(prefix.length).split(SEPARATOR);
    return slug === undefined ||
      name === undefined ||
      deeper.length > 0 ||
      !this.isSegment(slug) ||
      !this.isSegment(name)
      ? null
      : { slug, name };
  }

  public isSegment(name: string): boolean {
    return (
      name !== "" &&
      name !== HERE &&
      name !== PARENT &&
      !name.includes(SEPARATOR) &&
      !name.includes(BACKSLASH) &&
      !name.includes(NUL)
    );
  }

  public taskFolderNameOf(path: string): string | null {
    return this.taskFolderFileOf(path)?.name ?? null;
  }

  public withExtensions(
    extensions: readonly string[],
  ): (name: string) => boolean {
    const wanted = new Set(
      extensions.map((extension) => extension.toLowerCase()),
    );
    return (name) => wanted.has(extname(name).toLowerCase());
  }

  public document({ slug, name }: TaskFolderName): string | null {
    if (
      name.includes(SEPARATOR) ||
      name.includes(NUL) ||
      name === "" ||
      name === HERE ||
      name === PARENT
    ) {
      return null;
    }
    return this.safe(`${this.taskFolder(slug)}/${name}`);
  }
}
