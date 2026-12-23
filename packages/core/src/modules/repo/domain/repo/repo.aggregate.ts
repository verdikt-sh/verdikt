import { Entity } from "@repo/core/libs/ddd/entity.base";

export interface RepoProps {
  root: string;
  name: string;
  disconnectedAt: Date | null;
}

export interface AddRepoInput {
  id: string;
  root: string;
  at: Date;
}

function lastFolder(root: string): string {
  const folders = root.split("/").filter((folder) => folder !== "");
  return folders.at(-1) ?? root;
}

export class RepoAggregate extends Entity<RepoProps> {
  public static add({ id, root, at }: AddRepoInput): RepoAggregate {
    return new RepoAggregate({
      id,
      props: { root, name: lastFolder(root), disconnectedAt: null },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get root(): string {
    return this.props.root;
  }

  public get name(): string {
    return this.props.name;
  }

  public get disconnectedAt(): Date | null {
    return this.props.disconnectedAt;
  }

  public isConnected(): boolean {
    return this.props.disconnectedAt === null;
  }

  public disconnect(at: Date): boolean {
    if (!this.isConnected()) {
      return false;
    }
    this.props.disconnectedAt = at;
    this.touch(at);
    return true;
  }

  public reconnect(at: Date): boolean {
    if (this.isConnected()) {
      return false;
    }
    this.props.disconnectedAt = null;
    this.touch(at);
    return true;
  }
}
