export interface ConversationTotals {
  conversations: number;
  tasks: number;
  bytes: number;
}

interface MemberConversations extends ConversationTotals {
  memberId: string;
  name: string | null;
}

interface RepoConversations extends ConversationTotals {
  repo: string | null;
}

export interface GetConversationInsightsResponseDto {
  conversations: number;
  tasks: number;
  storedBytes: number;
  averageBytes: number;
  byMember: MemberConversations[];
  byRepo: RepoConversations[];
}
