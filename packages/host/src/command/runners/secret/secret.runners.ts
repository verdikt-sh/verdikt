import { settledOr } from "@repo/host/command/call-outcome";
import { fromCard } from "@repo/host/command/card-runner";
import type { RunnersOf } from "@repo/host/command/command-plan";
import { SecretDeleteRunner } from "@repo/host/command/runners/secret/secret-delete.runner";
import { SecretListRunner } from "@repo/host/command/runners/secret/secret-list.runner";
import { SecretSetRunner } from "@repo/host/command/runners/secret/secret-set.runner";

const inFile = settledOr(
  "kept",
  "Secrets stay where they are: this device can keep them safer than in a file.",
);

export const secretRunners: RunnersOf<"secret"> = {
  "secret list": new SecretListRunner(),
  "secret set": new SecretSetRunner(),
  "secret delete": new SecretDeleteRunner(),
  "secret keep-in-file": fromCard("secret keep-in-file", {
    after: ({ answers }) => inFile(answers),
  }),
};
