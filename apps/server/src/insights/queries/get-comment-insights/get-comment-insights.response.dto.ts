export interface MemberComments {
  memberId: string;
  name: string | null;
  threads: number;
  comments: number;
}

export interface DocumentComments {
  taskId: string;
  taskTitle: string;
  path: string;
  repo: string;
  threads: number;
  open: number;
  lastAt: Date;
}

export interface GetCommentInsightsResponseDto {
  threads: number;
  previousThreads: number;
  comments: number;
  open: number;
  documents: number;
  byMember: MemberComments[];
  byDocument: DocumentComments[];
}
