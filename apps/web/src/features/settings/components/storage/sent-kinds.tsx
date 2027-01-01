import type { ScopeSettings, SendKind } from "@repo/sdk";
import { Lock } from "lucide-react";

import { useSendRulesOf } from "~/api/server-storage.queries";
import { Badge } from "~/components/ui/badge";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import {
  SettingLine,
  SettingSwitch,
} from "~/features/settings/components/setting-line";
import { PlainSelect } from "~/features/settings/components/storage/plain-select";
import { useStorageChange } from "~/features/settings/hooks/use-storage-change";
import {
  defaultSendDetail,
  heldText,
  isSentByDefault,
  type NameOfScope,
  organisationSendDetail,
  sendChange,
  sendChoiceIn,
  sendChoices,
  sendRuleIn,
} from "~/features/settings/lib/send-choices";
import { sendsByDefault } from "~/features/settings/lib/storage-change";
import { SHARED_STORAGE_SETTINGS } from "~/features/settings/lib/storage-settings";
import type { StorageView } from "~/features/settings/lib/storage-view";
import { messageOf } from "~/lib/messages";
import { ALWAYS_SENT, SENT_KINDS } from "~/lib/sent-kinds";

function HeldNotes({
  kind,
  of,
  nameOf,
}: {
  kind: SendKind;
  of: readonly ScopeSettings[];
  nameOf: NameOfScope;
}) {
  const rules = useSendRulesOf(of.map(({ scope }) => scope));
  return of.map((settings) => {
    const { scope } = settings;
    const said = heldText(kind, {
      settings,
      rules: rules.get(scope) ?? null,
      name: nameOf(scope),
    });
    return said === null ? null : (
      <span key={scope} className="mt-0.5 block text-warning">
        {said}
      </span>
    );
  });
}

function SentByDefault({ view }: { view: StorageView }) {
  const change = useStorageChange();
  const { defaults, choices, organisations, nameOf } = view;
  return (
    <>
      {SENT_KINDS.map((sent) => (
        <SettingSwitch
          key={sent.kind}
          title={sent.name}
          detail={
            <>
              {defaultSendDetail(sent, { defaults, choices, nameOf })}
              <HeldNotes kind={sent.kind} of={organisations} nameOf={nameOf} />
            </>
          }
          checked={isSentByDefault(defaults, sent.kind)}
          disabled={
            sent.kind === "side" && !sendsByDefault(defaults, "conversations")
          }
          onCheckedChange={(checked) => {
            change.mutate(
              sendChange("default", {
                kind: sent.kind,
                choice: checked ? "send" : "keep",
              }),
            );
          }}
        />
      ))}
      <SettingNote>
        Used by every organization that leaves you the choice, and by those you
        join later. Personal tasks are never sent.
      </SettingNote>
    </>
  );
}

function SentControl({
  kind,
  name,
  view: { scope, settings, defaults, name: organisation },
}: {
  kind: SendKind;
  name: string;
  view: StorageView;
}) {
  const change = useStorageChange();
  const rule = sendRuleIn(settings, kind);
  if (rule === "unread") {
    return <span className="text-intro-muted">Rules not read yet</span>;
  }
  if (rule !== "choice") {
    return (
      <Badge variant="tag">
        <Lock aria-hidden="true" />
        {rule === "required"
          ? `Required by ${organisation}`
          : `Not accepted by ${organisation}`}
      </Badge>
    );
  }
  return (
    <PlainSelect
      label={name}
      value={sendChoiceIn(settings, kind)}
      options={sendChoices(defaults, kind)}
      onChoose={({ id }) => {
        change.mutate(sendChange(scope, { kind, choice: id }));
      }}
    />
  );
}

function SentToOne({
  view,
  isReachable,
}: {
  view: StorageView;
  isReachable: boolean;
}) {
  const { name, settings, scope, nameOf } = view;
  const isOffered = useSendRulesOf([scope]).get(scope)?.isOffered ?? true;
  return (
    <>
      {isReachable ? null : (
        <SettingNote>
          {
            messageOf("DEVICE_STORAGE.RULES_OUT_OF_REACH", {
              organisation: name,
            }).text
          }
        </SettingNote>
      )}
      {isOffered ? null : (
        <SettingNote>
          {
            messageOf("DEVICE_STORAGE.RULES_TOO_OLD", { organisation: name })
              .text
          }
        </SettingNote>
      )}
      <SettingLine title={ALWAYS_SENT.name} detail={ALWAYS_SENT.detail}>
        <span className="text-intro-muted">Always</span>
      </SettingLine>
      {SENT_KINDS.map((sent) => (
        <SettingLine
          key={sent.kind}
          title={sent.name}
          detail={
            <>
              {organisationSendDetail(sent, settings)}
              <HeldNotes kind={sent.kind} of={[settings]} nameOf={nameOf} />
            </>
          }
        >
          <SentControl kind={sent.kind} name={sent.name} view={view} />
        </SettingLine>
      ))}
      <SettingNote>Turning one off keeps what {name} already has.</SettingNote>
    </>
  );
}

export function SentKinds({
  view,
  isReachable,
}: {
  view: StorageView;
  isReachable: boolean;
}) {
  const setting = SHARED_STORAGE_SETTINGS["storage-sent"];
  return view.isDefault ? (
    <SettingGroup setting={setting}>
      <SentByDefault view={view} />
    </SettingGroup>
  ) : (
    <SettingGroup title={`Sent to ${view.name}`}>
      <SentToOne view={view} isReachable={isReachable} />
    </SettingGroup>
  );
}
