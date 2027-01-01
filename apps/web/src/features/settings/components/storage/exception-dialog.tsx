import type { StorageException } from "@repo/sdk";
import { useState } from "react";

import { useRepos } from "~/api/repo.queries";
import { ConfirmDialog } from "~/components/confirm-dialog";
import { useTeammates } from "~/features/settings/api/device-storage.queries";
import { SettingLine } from "~/features/settings/components/setting-line";
import { PlainSelect } from "~/features/settings/components/storage/plain-select";
import {
  DialogLines,
  focusOf,
} from "~/features/settings/components/storage/storage-dialogs";
import {
  type SubjectOption,
  SubjectPicker,
} from "~/features/settings/components/storage/subject-picker";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

type Act = StorageException["act"];

export const EXCEPTION_ACTS: Record<Act, { label: string; said: string }> = {
  "always-keep": {
    label: "Always keep",
    said: `always kept on ${THIS_DEVICE.device}`,
  },
  "never-ahead": {
    label: "Never download ahead",
    said: "never downloaded ahead",
  },
};

const ACTS = [
  { id: "always-keep", label: EXCEPTION_ACTS["always-keep"].label },
  { id: "never-ahead", label: EXCEPTION_ACTS["never-ahead"].label },
] as const satisfies readonly { id: Act; label: string }[];

type ExceptionDialogProps = {
  opener: HTMLElement | null;
  onClose: () => void;
  onAdd: (exception: StorageException) => void;
};

function useSubjects(): { subjects: SubjectOption[]; none: string } {
  const known = useRepos();
  const { teammates, isPending, isError } = useTeammates();
  const repos = known.data?.repos ?? [];
  const subjects = [
    ...[...new Set(repos.map(({ name }) => name))].map((name) => ({
      id: `repository:${name}`,
      label: `${name} (repository)`,
      subject: { type: "repository" as const, id: name, name },
    })),
    ...teammates.map(({ id, name }) => ({
      id: `member:${id}`,
      label: name,
      subject: { type: "member" as const, id, name },
    })),
  ];
  if (isPending || known.isPending) {
    return { subjects, none: "Reading your teammates and repositories…" };
  }
  return {
    subjects,
    none:
      isError || known.isError
        ? MESSAGES["DEVICE_STORAGE.SUBJECTS_NOT_LOADED"].text
        : "No teammate and no repository yet",
  };
}

export function ExceptionDialog({
  opener,
  onClose,
  onAdd,
}: ExceptionDialogProps) {
  const { subjects, none } = useSubjects();
  const [picked, setPicked] = useState<string | null>(null);
  const [act, setAct] = useState<Act>("always-keep");
  const chosen = subjects.find(({ id }) => id === picked) ?? subjects[0];
  return (
    <ConfirmDialog
      title="Add an exception"
      description="It wins over the rules for teammates' documents."
      confirmLabel="Add"
      variant="default"
      ready={chosen !== undefined}
      focus={focusOf(opener)}
      onClose={onClose}
      onConfirm={() => {
        if (chosen !== undefined) {
          onAdd({ subject: chosen.subject, act });
        }
      }}
    >
      <DialogLines>
        <SettingLine title="For">
          {chosen === undefined ? (
            <span role="status" className="text-intro-muted">
              {none}
            </span>
          ) : (
            <SubjectPicker
              label="For"
              chosen={chosen}
              subjects={subjects}
              onChoose={({ id }) => {
                setPicked(id);
              }}
            />
          )}
        </SettingLine>
        <SettingLine title="Do">
          <PlainSelect
            label="Do"
            value={act}
            options={ACTS}
            onChoose={({ id }) => {
              setAct(id);
            }}
          />
        </SettingLine>
      </DialogLines>
    </ConfirmDialog>
  );
}
