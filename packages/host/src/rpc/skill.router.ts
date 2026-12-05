import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toListSkillsQuery,
  toSkillList,
} from "@repo/host/rpc/mappers/skill.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const skillRouter = {
  list: os.skill.list.handler(async ({ context, input }) =>
    toSkillList(await context.queryBus.execute(toListSkillsQuery(input))),
  ),
};
