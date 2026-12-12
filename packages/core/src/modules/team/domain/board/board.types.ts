import type { DocumentKind } from "@repo/core/libs/document-kind/document-kind";

export interface BoardViewer {
  orgId: string;
  memberId: string;
}

export interface BoardMember {
  id: string;
  name: string;
  you: boolean;
}

export interface Card {
  taskId: string;
  memberId: string;
  title: string;
  documents: number;
  openComments: number;
  changedAt: Date;
}

export interface Board {
  members: BoardMember[];
  cards: Card[];
  next: number;
}

export interface BoardChange {
  members: BoardMember[] | null;
  cards: Card[];
  removed: string[];
  next: number;
}

export interface MemberTaskFacts {
  taskId: string;
  title: string;
  repoName: string;
  repoRemote: string | null;
  branch: string | null;
  state: "on" | "off";
  createdAt: Date;
  archivedAt: Date | null;
}

export interface MemberDocumentFacts {
  id: string;
  path: string;
  kind: DocumentKind;
  size: number;
  updatedAt: Date;
  openComments: number;
  contentHash: string;
  title: string | null;
  excerpt: string | null;
}

export interface MemberTaskDetail {
  task: MemberTaskFacts;
  member: { id: string; name: string };
  documents: MemberDocumentFacts[];
}

export interface MemberTaskRead extends MemberTaskDetail {
  next: number;
}

export interface CardView extends Omit<Card, "changedAt"> {
  changedAt: string;
}

export interface BoardChangeView extends Omit<BoardChange, "cards"> {
  cards: CardView[];
}

export interface MemberTaskFactsView extends Omit<
  MemberTaskFacts,
  "state" | "createdAt" | "archivedAt"
> {
  createdAt: string;
  archivedAt: string | null;
}

export interface MemberDocumentFactsView extends Omit<
  MemberDocumentFacts,
  "updatedAt" | "contentHash"
> {
  updatedAt: string;
}

export interface MemberTaskView {
  task: MemberTaskFactsView;
  member: { id: string; name: string };
  documents: MemberDocumentFactsView[];
  next: number;
}
