import { DeleteSecretCommand } from "@repo/core/modules/flow-secret/commands/delete-secret/delete-secret.command";
import { KeepSecretsInFileCommand } from "@repo/core/modules/flow-secret/commands/keep-secrets-in-file/keep-secrets-in-file.command";
import { SetSecretCommand } from "@repo/core/modules/flow-secret/commands/set-secret/set-secret.command";
import type { SecretSetResult } from "@repo/core/modules/flow-secret/flow-secret.service";
import { ListSecretsQuery } from "@repo/core/modules/flow/queries/list-secrets/list-secrets.query";
import type {
  KeptSecretResponseDto,
  SecretsResponseDto,
} from "@repo/core/modules/flow/queries/list-secrets/list-secrets.response.dto";
import type {
  DeleteSecretInput,
  KeptSecret,
  ListSecretsInput,
  SecretDeleted,
  SecretOverview,
  SecretSet,
  SecretsInEverySpace,
  SecretsInFile,
  SetSecretInput,
} from "@repo/sdk";

export function toListSecretsQuery({
  from,
}: ListSecretsInput): ListSecretsQuery {
  return new ListSecretsQuery({ from: { ...from } });
}

export function toListSecretsInEverySpaceQuery(): ListSecretsQuery {
  return new ListSecretsQuery({ from: { kind: "every" } });
}

function keptSecretOf(secret: KeptSecretResponseDto): KeptSecret {
  return {
    name: secret.name,
    preview: secret.preview,
    flows: secret.flows === null ? null : [...secret.flows],
    tools: [...secret.tools],
    setAt: secret.setAt.toISOString(),
    replacedAt: secret.replacedAt?.toISOString() ?? null,
    usedAt: secret.usedAt?.toISOString() ?? null,
    usedBy: [...secret.usedBy],
    usedByTools: [...secret.usedByTools],
  };
}

export function toSecretsInEverySpace(
  secrets: SecretsResponseDto,
): SecretsInEverySpace {
  return {
    place: secrets.place,
    fileOffered: secrets.fileOffered,
    file: secrets.file,
    unreadable: secrets.unreadable,
    shell: secrets.shell.map(({ name, usedBy }) => ({
      name,
      usedBy: [...usedBy],
    })),
    flows: [...secrets.flows],
    tools: [...secrets.tools],
    shortest: secrets.shortest,
    kept: secrets.kept.map((secret) => ({
      name: secret.name,
      preview: secret.preview,
      flows: secret.flows === null ? null : [...secret.flows],
      tools: [...secret.tools],
      setAt: secret.setAt.toISOString(),
      replacedAt: secret.replacedAt?.toISOString() ?? null,
      usedAt: secret.usedAt?.toISOString() ?? null,
      usedBy: [...secret.usedBy],
      usedByTools: [...secret.usedByTools],
      orgId: secret.space,
    })),
  };
}

export function toSecretOverview(secrets: SecretsResponseDto): SecretOverview {
  return {
    place: secrets.place,
    fileOffered: secrets.fileOffered,
    file: secrets.file,
    unreadable: secrets.unreadable,
    kept: secrets.kept.map(keptSecretOf),
    shell: secrets.shell.map(({ name, usedBy }) => ({
      name,
      usedBy: [...usedBy],
    })),
    flows: [...secrets.flows],
    tools: [...secrets.tools],
    shortest: secrets.shortest,
  };
}

export function toSetSecretCommand(input: SetSecretInput): SetSecretCommand {
  return new SetSecretCommand({
    from: { ...input.from },
    name: input.name,
    value: input.value,
    flows: input.flows === null ? null : [...input.flows],
    tools: [...input.tools],
  });
}

export function toSecretSet(result: SecretSetResult): SecretSet {
  return {
    state: result.state,
    refusal: result.state === "refused" ? result.reason : null,
  };
}

export function toDeleteSecretCommand(
  input: DeleteSecretInput,
): DeleteSecretCommand {
  return new DeleteSecretCommand({
    from: { ...input.from },
    name: input.name,
  });
}

export function toSecretDeleted(deleted: boolean): SecretDeleted {
  return { deleted };
}

export function toKeepSecretsInFileCommand(): KeepSecretsInFileCommand {
  return new KeepSecretsInFileCommand();
}

export function toSecretsInFile(kept: boolean): SecretsInFile {
  return { kept };
}
