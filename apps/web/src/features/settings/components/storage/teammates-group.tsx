import type {
  DeviceStorageOverview,
  KeepRuleName,
  KeepRules,
  StorageException,
} from "@repo/sdk";
import { type ReactNode, useRef, useState } from "react";

import { ShowAllToggle } from "~/components/show-all-toggle";
import { Button } from "~/components/ui/button";
import { SettingGroup } from "~/features/settings/components/setting-group";
import {
  SettingLine,
  SettingSwitch,
} from "~/features/settings/components/setting-line";
import { DiffersNote } from "~/features/settings/components/storage/differs-note";
import {
  EXCEPTION_ACTS,
  ExceptionDialog,
} from "~/features/settings/components/storage/exception-dialog";
import { FamilyDot } from "~/features/settings/components/storage/family-dot";
import { KeepSelect } from "~/features/settings/components/storage/keep-select";
import type { KeepControls } from "~/features/settings/components/storage/kind-rows";
import { StoredSizeText } from "~/features/settings/components/storage/stored-size-text";
import { useStorageChange } from "~/features/settings/hooks/use-storage-change";
import { SHARED_STORAGE_SETTINGS } from "~/features/settings/lib/storage-settings";
import {
  sizeOfFamily,
  sizeOfKind,
  type StorageView,
} from "~/features/settings/lib/storage-view";
import { useFirstShown } from "~/hooks/use-first-shown";

const EXCEPTIONS_AT_MOST = 20;

const AHEAD_TEXTS: Record<KeepRules["ahead"], string> = {
  small:
    "Those of 1 MB or less come ahead. Larger ones wait until you need them.",
  none: "They wait until you need them.",
  all: "They all come ahead, whatever their size.",
};

function ExceptionsLine({
  exceptions,
}: {
  exceptions: readonly StorageException[];
}) {
  const add = useRef<HTMLButtonElement>(null);
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  const change = useStorageChange();
  const { shown, toggle } = useFirstShown(exceptions, EXCEPTIONS_AT_MOST);
  return (
    <SettingLine
      title="Exceptions"
      detail={
        exceptions.length === 0 ? (
          "Treat a person or a repository differently."
        ) : (
          <>
            <ul>
              {shown.map(({ subject, act }) => (
                <li
                  key={`${subject.type}:${subject.id}`}
                  className="flex items-baseline gap-x-2.5"
                >
                  <span className="min-w-0 wrap-anywhere">
                    {subject.name}: {EXCEPTION_ACTS[act].said}
                  </span>
                  <Button
                    variant="inline-link"
                    size="inline"
                    aria-label={`Remove the exception for ${subject.name}`}
                    onClick={() => {
                      add.current?.focus();
                      change.mutate({
                        type: "unexcept",
                        subject: { type: subject.type, id: subject.id },
                      });
                    }}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
            <div className="-ml-2">
              <ShowAllToggle of="exceptions" toggle={toggle} />
            </div>
          </>
        )
      }
    >
      <Button
        ref={add}
        variant="outline"
        size="sm"
        aria-label="Add an exception"
        onClick={(event) => {
          setOpener(event.currentTarget);
        }}
      >
        Add…
      </Button>
      {opener === null ? null : (
        <ExceptionDialog
          opener={opener}
          onClose={() => {
            setOpener(null);
          }}
          onAdd={(exception) => {
            change.mutate({ type: "except", exception });
          }}
        />
      )}
    </SettingLine>
  );
}

export function TeammatesGroup({
  view,
  overview,
  controls,
}: {
  view: StorageView;
  overview: DeviceStorageOverview | null;
  controls: KeepControls;
}) {
  const change = useStorageChange();
  const { scope, isDefault, settings, choices } = view;
  const ruleLine = (name: KeepRuleName, title: string): ReactNode => (
    <SettingLine
      title={title}
      detail={isDefault ? <DiffersNote name={name} view={view} /> : undefined}
    >
      <KeepSelect
        name={name}
        label={title}
        view={view}
        value={controls.shown(name)}
        onChoose={controls.choose}
      />
    </SettingLine>
  );
  return (
    <SettingGroup
      setting={SHARED_STORAGE_SETTINGS["storage-teammates"]}
      mark={<FamilyDot family="members" />}
      note={
        <StoredSizeText
          size={sizeOfFamily(overview, { family: "members", scope })}
        />
      }
    >
      <SettingLine
        title="Tasks, comments and labels"
        detail="Always here, so that the board opens at once."
      >
        <span className="text-item">
          <StoredSizeText
            size={sizeOfKind(overview, { kind: "member-rows", scope })}
          />
        </span>
      </SettingLine>
      <SettingLine title="Documents" detail={AHEAD_TEXTS[settings.keep.ahead]}>
        <span className="text-item">
          <StoredSizeText
            size={sizeOfKind(overview, { kind: "member-documents", scope })}
          />
        </span>
      </SettingLine>
      {ruleLine("ahead", "Download ahead")}
      {isDefault ? (
        <SettingSwitch
          title="Start when I point at a task"
          detail="Its documents are there by the time you click."
          checked={choices.loadOnHover}
          onCheckedChange={(loadOnHover) => {
            change.mutate({ type: "device", settings: { loadOnHover } });
          }}
        />
      ) : null}
      {ruleLine("documentDays", "Keep after I last opened them")}
      {ruleLine("onArchive", "Once their task is archived")}
      {isDefault ? <ExceptionsLine exceptions={choices.exceptions} /> : null}
    </SettingGroup>
  );
}
