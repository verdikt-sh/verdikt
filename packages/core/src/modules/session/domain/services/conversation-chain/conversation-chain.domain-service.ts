import { Injectable } from "@nestjs/common";

export interface ConversationLink {
  id: string;
  conversationId: string;
  resumedConversationId: string | null;
  createdAt: Date;
}

@Injectable()
export class ConversationChainDomainService {
  public begunAt(
    session: ConversationLink,
    sessions: readonly ConversationLink[],
  ): Date | null {
    const seen = new Set<string>([session.id]);
    const wanted = [session];
    let begun = session.createdAt;
    for (const { conversationId, resumedConversationId, createdAt } of wanted) {
      begun = createdAt < begun ? createdAt : begun;
      const earlier = sessions.filter(
        (each) =>
          each.conversationId === conversationId ||
          each.conversationId === resumedConversationId,
      );
      const isFound =
        resumedConversationId === null ||
        resumedConversationId === conversationId ||
        earlier.some((each) => each.conversationId === resumedConversationId);
      if (!isFound) {
        return null;
      }
      for (const each of earlier) {
        if (!seen.has(each.id)) {
          seen.add(each.id);
          wanted.push(each);
        }
      }
    }
    return begun;
  }
}
