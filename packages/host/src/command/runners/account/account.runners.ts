import type { RunnersOf } from "@repo/host/command/command-plan";
import { AccountAddRunner } from "@repo/host/command/runners/account/account-add.runner";
import { AccountListRunner } from "@repo/host/command/runners/account/account-list.runner";
import { AccountRemoveRunner } from "@repo/host/command/runners/account/account-remove.runner";
import { AccountSignInRunner } from "@repo/host/command/runners/account/account-sign-in.runner";
import { AccountUseRunner } from "@repo/host/command/runners/account/account-use.runner";

export const accountRunners: RunnersOf<"account"> = {
  "account list": new AccountListRunner(),
  "account add": new AccountAddRunner(),
  "account sign-in": new AccountSignInRunner(),
  "account remove": new AccountRemoveRunner(),
  "account use": new AccountUseRunner(),
};
