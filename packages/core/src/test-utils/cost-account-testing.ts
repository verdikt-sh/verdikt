import { join } from "node:path";

import { ACCOUNT_PROVIDER_PORT } from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import { FakeAccountProviderAdapter } from "@repo/core/modules/agent-account/adapters/account-provider/fake-account-provider.adapter";
import {
  type AccountConversations,
  AgentAccountService,
} from "@repo/core/modules/agent-account/agent-account.service";
import { TOKEN_SOURCES } from "@repo/core/modules/cost/adapters/token-source/token-source.port";
import { CoreCostModule } from "@repo/core/modules/cost/cost.module";
import { CONVERSATION_STORE_PORT } from "@repo/core/modules/session/adapters/conversation-store/conversation-store.port";
import { FileConversationStoreAdapter } from "@repo/core/modules/session/adapters/conversation-store/file-conversation-store.adapter";
import { SessionConversationService } from "@repo/core/modules/session/services/session-conversation/session-conversation.service";
import { SessionWriteService } from "@repo/core/modules/session/services/session-write/session-write.service";
import { addSignedInAccount } from "@repo/core/test-utils/agent-account-testing";
import { claudeTokenSource } from "@repo/core/test-utils/cost-testing";
import { bootFlows, type FlowBed } from "@repo/core/test-utils/flow-testing";

export interface CostAccountBed {
  bed: FlowBed;
  own: AccountConversations;
  work: AccountConversations;
  workId: string;
  startsOn(sessionId: string, home: AccountConversations): Promise<void>;
}

export async function bootCostAccounts(root: string): Promise<CostAccountBed> {
  const projects = join(root, "own", "projects");
  const own = { folder: projects, seenAs: projects };
  const provider = new FakeAccountProviderAdapter({
    own: () => Promise.resolve(own),
    root,
  });
  const bed = await bootFlows({
    imports: [CoreCostModule],
    overrides: [
      {
        provide: TOKEN_SOURCES,
        useValue: { claude: claudeTokenSource(), codex: null },
      },
      { provide: ACCOUNT_PROVIDER_PORT, useValue: provider },
      {
        provide: CONVERSATION_STORE_PORT,
        useValue: new FileConversationStoreAdapter({
          root: join(root, "copies"),
        }),
      },
    ],
  });
  const accounts = bed.module.get(AgentAccountService, { strict: false });
  const conversations = bed.module.get(SessionConversationService, {
    strict: false,
  });
  const writer = bed.module.get(SessionWriteService, { strict: false });
  const workId = await addSignedInAccount(
    { accounts, provider },
    "work@example.com",
  );
  return {
    bed,
    own,
    work: await provider.conversationsOf({ id: workId, own: false }),
    workId,
    startsOn: (sessionId, home) =>
      writer.run(sessionId, (queued) =>
        conversations.followAccount(queued, home),
      ),
  };
}
