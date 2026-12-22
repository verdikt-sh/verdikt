import type { KeptSecret, SecretOverview, SecretPlace } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, KeyRound, Plus } from "lucide-react";
import { useRef, useState } from "react";

import { Page, PageHeader, PageSection } from "~/components/app-shell/page";
import { ConfirmDialog } from "~/components/confirm-dialog";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Banner } from "~/components/ui/banner";
import { Button } from "~/components/ui/button";
import { WarningDot } from "~/components/ui/warning-dot";
import {
  useDeleteSecret,
  useKeepSecretsInFile,
  useSetSecret,
} from "~/features/settings/api/secret.mutations";
import { SecretDialog } from "~/features/settings/components/secret-dialog";
import {
  KeptSecretRows,
  ShellSecretRows,
} from "~/features/settings/components/secret-rows";
import { useNow } from "~/hooks/use-now";
import { capitalized } from "~/lib/capitalized";
import { secretsQuery } from "~/lib/host-queries";
import { MESSAGES, messageOf } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";
import { THIS_DEVICE } from "~/lib/secret-place";

type Editing = { secret: KeptSecret | null; opener: HTMLElement | null };

type Deleting = { secret: KeptSecret; opener: HTMLElement };

const PLACES = {
  keychain: {
    note: `encrypted by ${THIS_DEVICE.keyring}`,
    kept: `Kept on ${THIS_DEVICE.device}, encrypted by ${THIS_DEVICE.keyring}.`,
  },
  file: {
    note: "secrets.env · 0600 · plain text",
    kept: "Kept in secrets.env, in plain text, readable by you only. A secret input typed when a flow starts is kept in flow-run-inputs.json, next to it, as long as its run exists.",
  },
} as const satisfies Record<SecretPlace, { note: string; kept: string }>;

function NoPlace({
  list,
  keeping,
  onKeepInFile,
}: {
  list: SecretOverview;
  keeping: boolean;
  onKeepInFile: () => void;
}) {
  if (!list.fileOffered) {
    const noKeyring = messageOf("SECRET.NO_KEYRING", {
      device: THIS_DEVICE.device,
    });
    return (
      <Banner
        tone="muted"
        role="status"
        edge="around"
        icon={<KeyRound aria-hidden="true" />}
        title={noKeyring.text}
        detail={noKeyring.detail}
      />
    );
  }
  const offered = messageOf(
    list.unreadable ? "SECRET.FILE_INSTEAD" : "SECRET.FILE_OFFERED",
    {
      device: THIS_DEVICE.device,
      keyring: THIS_DEVICE.keyring,
      file: list.file,
    },
  );
  return (
    <Banner
      tone="warning"
      role="status"
      edge="around"
      icon={<WarningDot />}
      title={offered.text}
      detail={offered.detail}
      actions={[
        {
          label: "Keep them in the file",
          onClick: onKeepInFile,
          busy: keeping,
        },
      ]}
    />
  );
}

function Unreadable({
  enterable,
  reading,
  onReadAgain,
  onEnterAgain,
}: {
  enterable: boolean;
  reading: boolean;
  onReadAgain: () => void;
  onEnterAgain: () => void;
}) {
  const { text, detail, action } =
    MESSAGES[enterable ? "SECRET.UNREADABLE_LOST" : "SECRET.UNREADABLE"];
  return (
    <Banner
      tone="destructive"
      role="alert"
      edge="around"
      icon={<CircleAlert aria-hidden="true" />}
      title={text}
      detail={detail}
      actions={[
        { label: action, busy: reading, onClick: onReadAgain },
        ...(enterable ? [{ label: "Enter again", onClick: onEnterAgain }] : []),
      ]}
    />
  );
}

function Intro() {
  return (
    <p className="text-row-muted">
      Values for the scripts of your flows, kept on {THIS_DEVICE.device} only.
      Verdikt hands a secret to a script that names it, as an environment
      variable, when it starts. Agents never get one. A value is never shown
      again.
    </p>
  );
}

export function SecretsContainer() {
  const secrets = useQuery(secretsQuery());
  const save = useSetSecret();
  const remove = useDeleteSecret();
  const keepInFile = useKeepSecretsInFile();
  const now = useNow();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const list = secrets.data;
  const place = list?.place ?? null;
  const isPlaceless =
    list?.place === null && (!list.unreadable || list.fileOffered);

  return (
    <Page>
      <PageHeader title="Secrets" />
      <div className="flex flex-col gap-6">
        <Intro />
        {secrets.isPending && <LoadingIndicator />}
        {secrets.isError && (
          <p className="text-row-muted">{MESSAGES["SECRET.NOT_LOADED"].text}</p>
        )}
        {list?.unreadable === true && (
          <Unreadable
            enterable={place !== null}
            reading={secrets.isFetching}
            onReadAgain={() => {
              void secrets.refetch();
            }}
            onEnterAgain={() => {
              setEditing({ secret: null, opener: null });
            }}
          />
        )}
        {isPlaceless && (
          <NoPlace
            list={list}
            keeping={keepInFile.isPending}
            onKeepInFile={() => {
              keepInFile.mutate(undefined, {
                onError: (error) => {
                  notifyFailure(error, "UNEXPECTED");
                },
              });
            }}
          />
        )}
        {list !== undefined && place !== null && (
          <PageSection
            title={capitalized(THIS_DEVICE.device)}
            description={PLACES[place].note}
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
          </PageSection>
        )}
        {list !== undefined && (
          <PageSection
            title="From your shell"
            description="read, not kept · agents see these too"
          >
            <ShellSecretRows secrets={list.shell} />
          </PageSection>
        )}
        <p className="text-note-muted">
          Verdikt masks a secret as •••• and its name in what a script prints,
          in step outputs and in the conversations it sends, its longest forms
          first, as best it can.
        </p>
      </div>
      {editing !== null && list !== undefined && place !== null && (
        <SecretDialog
          replacing={editing.secret}
          flows={list.flows}
          keptWhere={PLACES[place].kept}
          shortest={list.shortest}
          opener={editing.opener}
          pending={save.isPending}
          onSave={(input) =>
            save.mutateAsync(input).catch((error: unknown) => {
              notifyFailure(error, "UNEXPECTED");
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
          description={
            deleting.secret.usedBy.length === 0
              ? `Its value is erased from ${THIS_DEVICE.device}. This can't be undone.`
              : `Its value is erased from ${THIS_DEVICE.device}. Flows that name it ask for it before launch. This can't be undone.`
          }
          confirmLabel="Delete"
          focus={{
            opener: deleting.opener,
            moveOn: () => addButton.current?.focus(),
          }}
          onClose={() => {
            setDeleting(null);
          }}
          onConfirm={() => {
            remove.mutate(deleting.secret.name, {
              onError: (error) => {
                notifyFailure(error, "UNEXPECTED");
              },
            });
          }}
        />
      )}
    </Page>
  );
}
