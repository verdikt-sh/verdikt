import { Entity } from "@repo/core/libs/ddd/entity.base";
import {
  readVisibility,
  type Visibility,
} from "@repo/core/libs/visibility/visibility";
import { TaskNotPersonalException } from "@repo/core/modules/task/domain/task/task.exceptions";
import type { TaskState } from "@repo/core/modules/task/domain/task/task.types";

const TITLE_LENGTH = 120;

const ELLIPSIS = "…";

export function taskTitleOf(prompt: string, reserved = 0): string {
  const firstLine = prompt.split("\n").find((line) => line.trim() !== "");
  const letters = Array.from((firstLine ?? "").trim());
  const longest = TITLE_LENGTH - reserved;
  if (letters.length <= longest) {
    return letters.join("");
  }
  const cut = letters.slice(0, longest - ELLIPSIS.length).join("");
  const next = letters[longest - ELLIPSIS.length] ?? "";
  const whole = /\s/u.test(next) ? cut : cut.replace(/\S+$/u, "");
  const kept = (whole.length < longest / 2 ? cut : whole)
    .trimEnd()
    .replace(/[,;:.\-–—]+$/u, "");
  return `${kept}${ELLIPSIS}`;
}

export interface TaskRetitling {
  from: string;
  to: string;
}

export interface TaskOwnership {
  orgId: string;
  owner: string;
}

export interface TaskOrganisationMove {
  to: TaskOwnership;
  attached: ReadonlySet<string>;
  at: Date;
}

export interface TaskProps extends TaskOwnership {
  visibility: string;
  title: string;
  repoName: string;
  repoRemote: string | null;
  branch: string | null;
  position: number;
  deletedAt: Date | null;
  state: string;
  pinned: boolean;
  archivedAt: Date | null;
  archivedDocuments: number | null;
}

export interface TaskArchive {
  documents: number | null;
}

export interface CreateTaskInput {
  id: string;
  prompt: string;
  repoName: string;
  repoRemote: string | null;
  position: number;
  ownership: TaskOwnership;
  at: Date;
}

export class TaskAggregate extends Entity<TaskProps> {
  public static create(input: CreateTaskInput): TaskAggregate {
    return new TaskAggregate({
      id: input.id,
      props: {
        orgId: input.ownership.orgId,
        owner: input.ownership.owner,
        visibility: "organization",
        title: taskTitleOf(input.prompt),
        repoName: input.repoName,
        repoRemote: input.repoRemote,
        branch: null,
        position: input.position,
        deletedAt: null,
        state: "on",
        pinned: false,
        archivedAt: null,
        archivedDocuments: null,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get owner(): string {
    return this.props.owner;
  }

  public get visibility(): Visibility {
    return readVisibility(this.props.visibility);
  }

  public get storedVisibility(): string {
    return this.props.visibility;
  }

  public get title(): string {
    return this.props.title;
  }

  public get repoName(): string {
    return this.props.repoName;
  }

  public get repoRemote(): string | null {
    return this.props.repoRemote;
  }

  public get branch(): string | null {
    return this.props.branch;
  }

  public get position(): number {
    return this.props.position;
  }

  public get deletedAt(): Date | null {
    return this.props.deletedAt;
  }

  public get state(): TaskState {
    return this.props.state === "off" || this.isArchived() ? "off" : "on";
  }

  public get storedState(): string {
    return this.props.state;
  }

  public get pinned(): boolean {
    return this.props.pinned;
  }

  public get archivedAt(): Date | null {
    return this.props.archivedAt;
  }

  public get archivedDocuments(): number | null {
    return this.props.archivedDocuments;
  }

  public isArchived(): boolean {
    return this.props.archivedAt !== null;
  }

  public onBranch(branch: string, at: Date): void {
    if (this.props.branch === branch) {
      return;
    }
    this.props.branch = branch;
    this.touch(at);
  }

  public rename(title: string, at: Date): void {
    const next = taskTitleOf(title);
    if (next === "" || this.props.title === next) {
      return;
    }
    this.props.title = next;
    this.touch(at);
  }

  public static retitled(
    title: string,
    { from, to }: TaskRetitling,
  ): string | null {
    const next = taskTitleOf(to);
    return title !== from || next === "" || next === from ? null : next;
  }

  public retitle(retitling: TaskRetitling, at: Date): boolean {
    const next = TaskAggregate.retitled(this.props.title, retitling);
    if (next === null) {
      return false;
    }
    this.props.title = next;
    this.touch(at);
    return true;
  }

  public moveTo(position: number, at: Date): void {
    if (this.props.position === position) {
      return;
    }
    this.props.position = position;
    this.touch(at);
  }

  public static spaceOf(
    orgId: string,
    attached: ReadonlySet<string>,
  ): string | null {
    return attached.has(orgId) ? orgId : null;
  }

  public isPersonal(attached: ReadonlySet<string>): boolean {
    return TaskAggregate.spaceOf(this.props.orgId, attached) === null;
  }

  public moveToOrganisation({ to, attached, at }: TaskOrganisationMove): void {
    if (!this.isPersonal(attached)) {
      throw new TaskNotPersonalException(
        `task ${this.id} already belongs to an organisation`,
      );
    }
    this.props.orgId = to.orgId;
    this.props.owner = to.owner;
    this.touch(at);
  }

  public pin(at: Date): boolean {
    return this.setPinned(true, at);
  }

  public unpin(at: Date): boolean {
    return this.setPinned(false, at);
  }

  public archive(archive: TaskArchive, at: Date): boolean {
    if (this.isArchived()) {
      return false;
    }
    this.props.state = "archived";
    this.props.archivedAt = at;
    this.props.archivedDocuments = archive.documents;
    this.touch(at);
    return true;
  }

  public restore(at: Date): boolean {
    if (!this.isArchived()) {
      return false;
    }
    this.props.state = "off";
    this.props.archivedAt = null;
    this.props.archivedDocuments = null;
    this.touch(at);
    return true;
  }

  public turn(state: TaskState, at: Date): boolean {
    if (this.isArchived() || this.props.state === state) {
      return false;
    }
    this.props.state = state;
    this.touch(at);
    return true;
  }

  public delete(at: Date): void {
    if (this.props.deletedAt !== null) {
      return;
    }
    this.props.deletedAt = at;
    this.touch(at);
  }

  private setPinned(pinned: boolean, at: Date): boolean {
    if (this.props.pinned === pinned) {
      return false;
    }
    this.props.pinned = pinned;
    this.touch(at);
    return true;
  }
}
