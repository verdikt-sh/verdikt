import {
  ConversationChainDomainService,
  type ConversationLink,
} from "@repo/core/modules/session/domain/services/conversation-chain/conversation-chain.domain-service";
import { describe, expect, it } from "vitest";

const chain = new ConversationChainDomainService();

function link(
  id: string,
  { hour, ...changes }: Partial<ConversationLink> & { hour: number },
): ConversationLink {
  return {
    id,
    conversationId: id,
    resumedConversationId: null,
    createdAt: new Date(Date.UTC(2026, 11, 22, hour)),
    ...changes,
  };
}

describe("ConversationChainDomainService", () => {
  it("begins a conversation with its session when it goes on from none", () => {
    const session = link("b", { hour: 9 });

    expect(chain.begunAt(session, [link("a", { hour: 8 }), session])).toEqual(
      session.createdAt,
    );
  });

  it("begins a forked conversation with the first one it goes on from", () => {
    const first = link("a", { hour: 7 });
    const second = link("b", { hour: 8, resumedConversationId: "a" });
    const third = link("c", { hour: 9, resumedConversationId: "b" });

    expect(chain.begunAt(third, [third, second, first])).toEqual(
      first.createdAt,
    );
  });

  it("begins a conversation two sessions share with the earliest of them", () => {
    const first = link("a", { hour: 7 });
    const again = link("b", {
      hour: 9,
      conversationId: "a",
      resumedConversationId: "a",
    });

    expect(chain.begunAt(again, [again, first])).toEqual(first.createdAt);
  });

  it("does not know when a conversation began once the one it goes on from is gone", () => {
    const session = link("b", { hour: 9, resumedConversationId: "a" });

    expect(chain.begunAt(session, [session])).toBeNull();
  });
});
