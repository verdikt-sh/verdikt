import { linkMade, signedOut } from "@repo/host/command/access-link-text";
import { fromCard } from "@repo/host/command/card-runner";
import type { RunnersOf } from "@repo/host/command/command-plan";
import { MemberListRunner } from "@repo/host/command/runners/member/member-list.runner";

export const memberRunners: RunnersOf<"member"> = {
  "member rename-me": fromCard("member rename-me"),
  "member list": new MemberListRunner(),
  "member remove": fromCard("member remove", { after: signedOut }),
  "member reset-password": fromCard("member reset-password", {
    after: signedOut,
  }),
  "member invite": fromCard("member invite", {
    after: linkMade("the person you invite"),
  }),
  "member reset-link": fromCard("member reset-link", {
    after: linkMade("this member"),
  }),
  "member revoke-link": fromCard("member revoke-link"),
};
