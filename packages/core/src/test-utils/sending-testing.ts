import { CommandBus, QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { ChangeStorageChoicesCommand } from "@repo/core/modules/device-storage/commands/change-storage-choices/change-storage-choices.command";
import { SendRulesChangedEvent } from "@repo/core/modules/device-storage/domain/send-rules/send-rules-changed.event";
import { SendRulesAggregate } from "@repo/core/modules/device-storage/domain/send-rules/send-rules.aggregate";
import { GetSendRulesQuery } from "@repo/core/modules/device-storage/queries/get-send-rules/get-send-rules.query";
import type { HeldAmount } from "@repo/core/modules/device-storage/services/held-sending/held-sending.service";
import { SendingStateService } from "@repo/core/modules/device-storage/services/sending-state/sending-state.service";
import {
  SendingService,
  type SendKind,
} from "@repo/core/modules/device-storage/services/sending/sending.service";
import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import {
  SERVER_API_PORT,
  type ServerApiPort,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SEND_RULES_FEATURE } from "@repo/server-contract/protocol";
import type { SendRule } from "@repo/server-contract/send-rule";
import { expect, vi } from "vitest";

export interface SendRulesParams {
  orgId: string;
  rules?: Partial<Record<SendKind, SendRule>>;
  full?: readonly SendKind[];
}

export async function ruleSending(
  module: TestingModule,
  { orgId, rules = {}, full = [] }: SendRulesParams,
): Promise<void> {
  await module.get(SendingService, { strict: false }).keep(
    SendRulesAggregate.of({
      orgId,
      read: {
        rules: Object.entries(rules).map(([kind, rule]) => ({ kind, rule })),
        full: [...full],
        revision: 1,
      },
      at: new Date("2026-12-01T10:00:00.000Z"),
    }),
  );
  await module
    .get(SendingStateService, { strict: false })
    .handle(new SendRulesChangedEvent(orgId));
}

export async function heldSending(
  module: TestingModule,
  { orgId, kind }: { orgId: string; kind: SendKind },
): Promise<HeldAmount | null> {
  const { rules } = await module
    .get(QueryBus, { strict: false })
    .execute(new GetSendRulesQuery({ orgId }));
  return rules.find((rule) => rule.kind === kind)?.held ?? null;
}

export async function chooseSending(
  module: TestingModule,
  { orgId, send }: { orgId: string; send: Partial<Record<SendKind, boolean>> },
): Promise<void> {
  await module.get(CommandBus, { strict: false }).execute(
    new ChangeStorageChoicesCommand({
      change: { type: "choose", scope: orgId, keep: {}, send },
    }),
  );
}

export async function neverSendDocuments(
  module: TestingModule,
  pattern: string,
): Promise<void> {
  await module.get(CommandBus, { strict: false }).execute(
    new ChangeStorageChoicesCommand({
      change: {
        type: "save-rule",
        rule: {
          id: null,
          pattern,
          scope: "all",
          action: { type: "never-send" },
        },
      },
    }),
  );
}

export function keepRulesFresh(module: TestingModule): void {
  vi.spyOn(
    module.get(SendingService, { strict: false }),
    "areRulesFresh",
  ).mockReturnValue(true);
}

export interface AwayParams {
  module: TestingModule;
  orgId: string;
  kind: SendKind;
  features: readonly string[];
  was: SendRule;
  rule: SendRule;
  script: (
    changes: Partial<
      Pick<FakeServerScriptInput, "answers" | "features" | "sending">
    >,
  ) => Promise<void>;
  beforeLeaving?: () => Promise<void>;
  meanwhile: () => Promise<void>;
}

export async function backWithRulesUnread({
  module,
  orgId,
  kind,
  features,
  was,
  rule,
  script,
  beforeLeaving = () => Promise.resolve(),
  meanwhile,
}: AwayParams): Promise<() => Promise<void>> {
  const server = module.get(ServerService, { strict: false });
  const sending = module.get(SendingService, { strict: false });
  const answering = {
    features: [...features, SEND_RULES_FEATURE],
    sending: { rules: { [kind]: was }, revision: 1 },
  };
  const fresh = () =>
    vi.waitFor(() => {
      expect(sending.areRulesFresh(orgId)).toBe(true);
    });
  const { sending: rules } = module.get<symbol, ServerApiPort>(
    SERVER_API_PORT,
    { strict: false },
  );
  const answered = Promise.withResolvers<void>();
  const read = rules.rules.bind(rules);
  let asking = Promise.resolve();
  let reading = 0;
  vi.spyOn(rules, "rules").mockImplementation(async (session) => {
    await asking;
    reading += 1;
    try {
      return await read(session);
    } finally {
      reading -= 1;
    }
  });
  await script(answering);
  await server.check(orgId);
  await fresh();
  await beforeLeaving();
  await script({ ...answering, answers: "unreachable" });
  await server.check(orgId);
  await meanwhile();

  asking = answered.promise;
  await vi.waitFor(() => {
    expect(reading).toBe(0);
  });
  await script({
    ...answering,
    sending: { rules: { [kind]: rule }, revision: 2 },
  });
  await server.check(orgId);
  return async () => {
    answered.resolve();
    await fresh();
  };
}
