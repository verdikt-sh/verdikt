import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { MaskedFile } from "@repo/core/modules/conversation-upload/domain/masked-places/masked-places.types";

export interface MaskedPlacesProps {
  files: readonly MaskedFile[];
  databases: readonly string[];
}

export class MaskedPlacesAggregate extends Entity<MaskedPlacesProps> {
  public static of(conversationId: string, at: Date): MaskedPlacesAggregate {
    return new MaskedPlacesAggregate({
      id: conversationId,
      props: { files: [], databases: [] },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get files(): readonly MaskedFile[] {
    return this.props.files;
  }

  public get databases(): readonly string[] {
    return this.props.databases;
  }

  public get secrets(): ReadonlySet<number> {
    return new Set(
      this.files.flatMap(({ places }) => places.map(({ secret }) => secret)),
    );
  }

  public put({ path, places }: MaskedFile, at: Date): void {
    const others = this.files.filter((file) => file.path !== path);
    this.props.files =
      places.length === 0 ? others : [...others, { path, places }];
    this.touch(at);
  }

  public onlyBeside(paths: ReadonlySet<string>, at: Date): void {
    this.props.files = this.files.filter(
      ({ path }) => path === null || paths.has(path),
    );
    this.touch(at);
  }

  public holdBack(database: string, at: Date): void {
    this.props.databases = [...new Set([...this.databases, database])];
    this.touch(at);
  }
}
