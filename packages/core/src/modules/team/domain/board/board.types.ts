import type { DocumentKind } from "@repo/core/libs/document-kind/document-kind";
import type { RunStatus } from "@repo/core/modules/task-activity/domain/task-activity/task-activity.types";

export interface BoardViewer {
  orgId: string;
  memberId: string;
}

export interface BoardMember {
  id: string;
  name: string;
  you: boolean;
}

export interface CardFlow {
  name: string | null;
  personal: boolean;
  status: RunStatus;
  step: string | null;
  round: number;
  index: number;
  count: number;
  paused: boolean;
}

export interface CardActivity {
  flow: CardFlow | null;
  sessions: number;
  working: number;
  needsInput: number;
  failed: number;
  unread: number;
}

export interface CardDocuments {
  count: number;
  awayBytes: number;
  isLoading: boolean;
  keptUntil: Date | null;
  isPinned: boolean;
}

export interface Card {
  taskId: string;
  memberId: string;
  title: string;
  documents: CardDocuments;
  changedAt: Date;
  activity: CardActivity | null;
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

export interface MemberDocumentCopyState {
  isAway: boolean;
  isLoading: boolean;
  keptUntil: Date | null;
  isPinned: boolean;
}

export interface ShownMemberDocument extends MemberDocumentFacts {
  keeping: MemberDocumentCopyState;
}

export interface MemberTaskDetail {
  task: MemberTaskFacts;
  member: { id: string; name: string };
  activity: CardActivity | null;
  documents: ShownMemberDocument[];
}

export interface MemberTaskRead extends MemberTaskDetail {
  next: number;
}

export interface CardView extends Omit<Card, "changedAt" | "documents"> {
  changedAt: string;
  documents: Omit<CardDocuments, "keptUntil"> & { keptUntil: string | null };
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
  keeping: Omit<MemberDocumentCopyState, "keptUntil"> & {
    keptUntil: string | null;
  };
}

export interface MemberTaskView {
  task: MemberTaskFactsView;
  member: { id: string; name: string };
  activity: CardActivity | null;
  documents: MemberDocumentFactsView[];
  next: number;
}
