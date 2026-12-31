import { implement, type Router } from "@orpc/server";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { PrunableKind } from "@repo/core/modules/server/domain/server/server-insights.types";
import {
  keyOf,
  notCalled,
  refusedOr,
  type StubContext,
  valueOf,
} from "@repo/core/test-utils/contract-server-answers";
import { insightsContract } from "@repo/server-contract/insights.contract";
import {
  storageContract,
  type StorageLimitsInput,
} from "@repo/server-contract/storage.contract";

function insightsRouterOf({
  insights,
}: ServerApiPort): Router<typeof insightsContract, StubContext> {
  const os = implement(insightsContract).$context<StubContext>();
  return {
    filters: os.filters.handler(async ({ context, errors }) =>
      refusedOr(await insights.filters(keyOf(context)), {
        forbidden: errors["AUTH.FORBIDDEN"],
      }),
    ),
    frictions: os.frictions.handler(async ({ context, input, errors }) =>
      refusedOr(await insights.frictions(keyOf(context), input), {
        forbidden: errors["AUTH.FORBIDDEN"],
      }),
    ),
    conversations: os.conversations.handler(
      async ({ context, input, errors }) =>
        refusedOr(await insights.conversations(keyOf(context), input), {
          forbidden: errors["AUTH.FORBIDDEN"],
        }),
    ),
    comments: os.comments.handler(async ({ context, input, errors }) =>
      refusedOr(await insights.comments(keyOf(context), input), {
        forbidden: errors["AUTH.FORBIDDEN"],
      }),
    ),
    skills: os.skills.handler(async ({ context, input, errors }) =>
      refusedOr(await insights.skills(keyOf(context), input), {
        forbidden: errors["AUTH.FORBIDDEN"],
      }),
    ),
    load: os.load.handler(async ({ context, input, errors }) =>
      refusedOr(await insights.load(keyOf(context), input), {
        forbidden: errors["AUTH.FORBIDDEN"],
      }),
    ),
    overview: os.overview.handler(async ({ context, input, errors }) =>
      refusedOr(await insights.overview(keyOf(context), input), {
        forbidden: errors["AUTH.FORBIDDEN"],
      }),
    ),
  };
}

function prunableOf(kind: StorageLimitsInput["kind"]): PrunableKind {
  return kind === "replaced-documents" ? notCalled() : kind;
}

function storageRouterOf({
  insights,
}: ServerApiPort): Router<typeof storageContract, StubContext> {
  const os = implement(storageContract).$context<StubContext>();
  return {
    read: os.read.handler(async ({ context, input, errors }) =>
      refusedOr(await insights.storage(keyOf(context), input), {
        forbidden: errors["AUTH.FORBIDDEN"],
      }),
    ),
    status: os.status.handler(async ({ context }) =>
      valueOf(await insights.storageStatus(keyOf(context))),
    ),
    previewPolicy: os.previewPolicy.handler(
      async ({ context, input, errors }) =>
        refusedOr(
          await insights.previewStoragePolicy(keyOf(context), {
            ...input,
            kind: prunableOf(input.kind),
          }),
          {
            forbidden: errors["AUTH.FORBIDDEN"],
          },
        ),
    ),
    setPolicy: os.setPolicy.handler(async ({ context, input, errors }) =>
      refusedOr(
        await insights.setStoragePolicy(keyOf(context), {
          ...input,
          kind: prunableOf(input.kind),
        }),
        {
          forbidden: errors["AUTH.FORBIDDEN"],
          "confirmation-needed": errors["STORAGE.CONFIRMATION_NEEDED"],
          "policy-changed": errors["STORAGE.POLICY_CHANGED"],
        },
      ),
    ),
    policies: os.policies.handler(notCalled),
    undoPolicy: os.undoPolicy.handler(notCalled),
    previewLimit: os.previewLimit.handler(notCalled),
    setLimit: os.setLimit.handler(notCalled),
    breakdown: os.breakdown.handler(notCalled),
  };
}

interface InsightsRouters {
  insights: Router<typeof insightsContract, StubContext>;
  storage: Router<typeof storageContract, StubContext>;
}

export function insightsRoutersOf(api: ServerApiPort): InsightsRouters {
  return { insights: insightsRouterOf(api), storage: storageRouterOf(api) };
}
