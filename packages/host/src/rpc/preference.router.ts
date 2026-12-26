import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toGetPreferencesQuery,
  toPickThemeCommand,
  toPreferenceDone,
  toPreferences,
  toSetPreferenceCommand,
} from "@repo/host/rpc/mappers/preference.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const preferenceRouter = {
  get: os.preference.get.handler(async ({ context }) =>
    toPreferences(await context.queryBus.execute(toGetPreferencesQuery())),
  ),
  set: os.preference.set.handler(async ({ context, input }) =>
    toPreferenceDone(
      await context.commandBus.execute(toSetPreferenceCommand(input)),
    ),
  ),
  pickTheme: os.preference.pickTheme.handler(async ({ context, input }) =>
    toPreferenceDone(
      await context.commandBus.execute(toPickThemeCommand(input)),
    ),
  ),
};
