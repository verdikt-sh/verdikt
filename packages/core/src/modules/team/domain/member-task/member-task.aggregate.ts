import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { MemberDocumentEntity } from "@repo/core/modules/team/domain/member-task/member-document/member-document.entity";

export type MemberTaskState = "on" | "off";

export interface MemberTaskProps {
  orgId: string;
  owner: string;
  title: string;
  repoName: string;
  repoRemote: string | null;
  branch: string | null;
  state: MemberTaskState;
  archivedAt: Date | null;
  documents: MemberDocumentEntity[];
}

export class MemberTaskAggregate extends Entity<MemberTaskProps> {
  readonly #received = new Set<string>();

  readonly #removed = new Set<string>();

  public get orgId(): string {
    return this.props.orgId;
  }

  public get owner(): string {
    return this.props.owner;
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

  public get state(): MemberTaskState {
    return this.props.state;
  }

  public get archivedAt(): Date | null {
    return this.props.archivedAt;
  }

  public get documents(): readonly MemberDocumentEntity[] {
    return this.props.documents;
  }

  public get receivedDocuments(): readonly MemberDocumentEntity[] {
    return this.props.documents.filter((document) =>
      this.#received.has(document.id),
    );
  }

  public get removedDocuments(): readonly string[] {
    return [...this.#removed];
  }

  public receive(document: MemberDocumentEntity): void {
    this.props.documents = [
      ...this.props.documents.filter((held) => held.id !== document.id),
      document,
    ];
    this.#removed.delete(document.id);
    this.#received.add(document.id);
  }

  public remove(documentId: string): void {
    this.props.documents = this.props.documents.filter(
      (held) => held.id !== documentId,
    );
    this.#received.delete(documentId);
    this.#removed.add(documentId);
  }
}
