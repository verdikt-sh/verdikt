import type { KeptSecret, SecretPlace } from "@repo/sdk";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";

import {
  useDeleteSecret,
  useKeepSecretsInFile,
  useSetSecret,
} from "~/api/secret.mutations";
import { useSecrets } from "~/api/secret.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { ConfirmDialog } from "~/components/confirm-dialog";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import { SecretDialog } from "~/features/settings/components/secret-dialog";
import { SecretNotices } from "~/features/settings/components/secret-notices";
import {
  KeptSecretRows,
  ShellSecretRows,
} from "~/features/settings/components/secret-rows";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { useFocusAfterRead } from "~/features/settings/hooks/use-focus-after-read";
import { useNow } from "~/hooks/use-now";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";
import { THIS_DEVICE } from "~/lib/secret-place";
import type { SecretsPageSpace } from "~/lib/settings-section";

type Editing = { secret: KeptSecret | null; opener: HTMLElement | null };

type Deleting = { secret: KeptSecret; opener: HTMLElement };

type SecretsPageProps = { space: SecretsPageSpace; note?: string };

const SECRETS_INTRO =
  "Handed to the tools and the scripts of your flows that name them. Agents never get one.";

const PLACES = {
  keychain: {
    note: `encrypted by ${THIS_DEVICE.keyring}`,
    kept: `Kept on ${THIS_DEVICE.device}, encrypted by ${THIS_DEVICE.keyring}.`,
  },
  file: {
    note: "in secrets.env, plain text, readable by you only",
    kept: "Kept in secrets.env, in plain text, readable by you only. A secret input typed when a flow starts is kept in flow-run-inputs.json, next to it, as long as its run exists.",
  },
} as const satisfies Record<SecretPlace, { note: string; kept: string }>;

function notifyRefusal(error: unknown): void {
  notifyFailure(error, "UNEXPECTED");
}

function deletionDescription(secret: KeptSecret): string {
  return secret.usedBy.length === 0 && secret.usedByTools.length === 0
    ? `Its value is erased from ${THIS_DEVICE.device}. This can't be undone.`
    : `Its value is erased from ${THIS_DEVICE.device}. Flows and tools that name it ask for it before they run. This can't be undone.`;
}

function notifyNotDeleted(error: unknown, name: string): void {
  notifyFailure(error, {
    code: "SECRET.NOT_DELETED",
    values: { name, device: THIS_DEVICE.device },
  });
}

export function SecretsPage({ space, note }: SecretsPageProps) {
  const secrets = useSecrets(space);
  const save = useSetSecret(space);
  const remove = useDeleteSecret(notifyNotDeleted, space);
  const keepInFile = useKeepSecretsInFile(notifyRefusal);
  const now = useNow();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const tryAgain = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const followFocus = useFocusAfterRead(
    Math.max(secrets.dataUpdatedAt, secrets.errorUpdatedAt),
    [tryAgain, addButton, pageTitle],
  );
  const readAgain = (): void => {
    if (secrets.isFetching) {
      return;
    }
    followFocus();
    void secrets.refetch();
  };
  const list = secrets.data;
  const place = list?.place ?? null;
  const readFailed =
    secrets.isError || (secrets.isPending && secrets.errorUpdateCount > 0);

  return (
    <Page>
      <PageHeader
        title="Secrets"
        titleRef={pageTitle}
        description={
          note === undefined ? SECRETS_INTRO : `${SECRETS_INTRO} ${note}`
        }
      />
      {secrets.isPending && !readFailed && <LoadingIndicator />}
      {readFailed && (
        <SettingLine title={MESSAGES["SECRET.NOT_LOADED"].text}>
          <Button
            size="sm"
            variant="outline"
            aria-disabled={secrets.isFetching}
            ref={tryAgain}
            onClick={readAgain}
          >
            Try again
          </Button>
        </SettingLine>
      )}
      {list !== undefined && (
        <SecretNotices
          list={list}
          reading={secrets.isFetching}
          keeping={keepInFile.isPending}
          onReadAgain={readAgain}
          onEnterAgain={() => {
            setEditing({ secret: null, opener: null });
          }}
          onKeepInFile={() => {
            followFocus();
            keepInFile.mutate();
          }}
        />
      )}
      {list !== undefined && place !== null && (
        <SettingGroup
          title={`On ${THIS_DEVICE.device}`}
          note={PLACES[place].note}
          action={
            <Button
              ref={addButton}
              size="sm"
              variant="outline"
              onClick={(event) => {
                setEditing({ secret: null, opener: event.currentTarget });
              }}
            >
              <Plus aria-hidden="true" />
              Add a secret
            </Button>
          }
        >
          <KeptSecretRows
            label={`Secrets kept on ${THIS_DEVICE.device}`}
            secrets={list.kept}
            now={now}
            onReplace={(secret, opener) => {
              setEditing({ secret, opener });
            }}
            onDelete={(secret, opener) => {
              setDeleting({ secret, opener });
            }}
          />
        </SettingGroup>
      )}
      {list !== undefined && list.shell.length > 0 && (
        <SettingGroup
          title="From your shell"
          note="read, not kept. Agents see these"
        >
          <ShellSecretRows secrets={list.shell} />
        </SettingGroup>
      )}
      <p className="text-note-muted">
        A value is never shown again. Verdikt masks it in what scripts print, in
        step outputs and in the conversations it sends, as best it can.
      </p>
      {editing !== null && list !== undefined && place !== null && (
        <SecretDialog
          replacing={editing.secret}
          flows={list.flows}
          tools={list.tools}
          keptWhere={PLACES[place].kept}
          spaceNote={note}
          shortest={list.shortest}
          opener={editing.opener}
          pending={save.isPending}
          onSave={(input) =>
            save.mutateAsync(input).catch((error: unknown) => {
              notifyRefusal(error);
              throw error;
            })
          }
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
      {deleting !== null && (
        <ConfirmDialog
          title={`Delete ${deleting.secret.name}?`}
          description={deletionDescription(deleting.secret)}
          confirmLabel="Delete"
          focus={{
            opener: deleting.opener,
            moveOn: () => addButton.current?.focus(),
          }}
          onClose={() => {
            setDeleting(null);
          }}
          onConfirm={() => {
            remove.mutate(deleting.secret.name);
          }}
        />
      )}
    </Page>
  );
}
