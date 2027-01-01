import { implement, type Router } from "@orpc/server";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { StoragePolicyLimits } from "@repo/core/modules/server/domain/server/server-storage.types";
import {
  keyOf,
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

function storageRouterOf({
  storage,
}: ServerApiPort): Router<typeof storageContract, StubContext> {
  const os = implement(storageContract).$context<StubContext>();
  return {
    read: os.read.handler(async ({ context, input, errors }) => {
      const { kinds, limit, ...read } = refusedOr(
        await storage.read(keyOf(context), input),
        { forbidden: errors["AUTH.FORBIDDEN"] },
      );
      return {
        ...read,
        ...(limit === null ? {} : { limit }),
        kinds: kinds.map(({ heldBytes, ...kind }) => ({
          ...kind,
          ...(heldBytes === null ? {} : { heldBytes }),
        })),
      };
    }),
    status: os.status.handler(async ({ context }) =>
      valueOf(await storage.status(keyOf(context))),
    ),
    policies: os.policies.handler(async ({ context }) => {
      const { kinds, limit, heldUntil, now } = valueOf(
        await storage.policies(keyOf(context)),
      );
      return {
        kinds: kinds.map(({ kind, pending, ...rules }) => ({
          kind,
          policy: { ...rules, revision: 0 },
          pending,
        })),
        limit: { ...limit, revision: 0 },
        heldUntil,
        now,
      };
    }),
    previewPolicy: os.previewPolicy.handler(
      async ({ context, input, errors }) => {
        const { heldBytes, ...preview } = refusedOr(
          await storage.previewPolicy(keyOf(context), limitsOf(input)),
          { forbidden: errors["AUTH.FORBIDDEN"] },
        );
        return { ...preview, ...(heldBytes === null ? {} : { heldBytes }) };
      },
    ),
    setPolicy: os.setPolicy.handler(async ({ context, input, errors }) =>
      refusedOr(
        await storage.setPolicy(keyOf(context), {
          ...limitsOf(input),
          confirmed: input.confirmed,
          revision: input.revision,
        }),
        {
          forbidden: errors["AUTH.FORBIDDEN"],
          "confirmation-needed": errors["STORAGE.CONFIRMATION_NEEDED"],
          "policy-changed": errors["STORAGE.POLICY_CHANGED"],
        },
      ),
    ),
    undoPolicy: os.undoPolicy.handler(async ({ context, input, errors }) =>
      refusedOr(
        await storage.undoPolicy(keyOf(context), {
          kind: input.kind,
          revision: input.revision ?? 0,
        }),
        {
          forbidden: errors["AUTH.FORBIDDEN"],
          "nothing-pending": errors["STORAGE.NOTHING_PENDING"],
          "policy-changed": errors["STORAGE.POLICY_CHANGED"],
        },
      ),
    ),
    previewLimit: os.previewLimit.handler(async ({ context, input, errors }) =>
      refusedOr(await storage.previewLimit(keyOf(context), input.maxBytes), {
        forbidden: errors["AUTH.FORBIDDEN"],
      }),
    ),
    setLimit: os.setLimit.handler(async ({ context, input, errors }) =>
      refusedOr(await storage.setLimit(keyOf(context), input), {
        forbidden: errors["AUTH.FORBIDDEN"],
        "policy-changed": errors["STORAGE.POLICY_CHANGED"],
      }),
    ),
    breakdown: os.breakdown.handler(async ({ context, errors }) =>
      refusedOr(await storage.breakdown(keyOf(context)), {
        forbidden: errors["AUTH.FORBIDDEN"],
      }),
    ),
  };
}

function limitsOf(input: StorageLimitsInput): StoragePolicyLimits {
  return {
    kind: input.kind,
    keep: input.keep,
    maxAgeDays: input.maxAgeDays,
    afterArchiveDays: input.afterArchiveDays ?? null,
    maxBytes: input.maxBytes,
    whenFull: input.whenFull ?? "delete",
  };
}

interface InsightsRouters {
  insights: Router<typeof insightsContract, StubContext>;
  storage: Router<typeof storageContract, StubContext>;
}

export function insightsRoutersOf(api: ServerApiPort): InsightsRouters {
  return { insights: insightsRouterOf(api), storage: storageRouterOf(api) };
}
