import type { CustomRule } from "@repo/sdk";
import { type Ref, useRef, useState } from "react";

import { ShowAllToggle } from "~/components/show-all-toggle";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { useCustomRulePreviews } from "~/features/settings/api/device-storage.queries";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import {
  CustomRuleDialog,
  UNUSED_DAYS,
} from "~/features/settings/components/storage/custom-rule-dialog";
import { useNeighbourFocus } from "~/features/settings/hooks/use-neighbour-focus";
import { useStorageChange } from "~/features/settings/hooks/use-storage-change";
import type { TypedRule } from "~/features/settings/lib/rule-pattern";
import { sendRuleIn } from "~/features/settings/lib/send-choices";
import { isUnsavedRule } from "~/features/settings/lib/storage-change";
import { STORAGE_SETTINGS } from "~/features/settings/lib/storage-settings";
import type { StorageView } from "~/features/settings/lib/storage-view";
import { whenSaved } from "~/features/settings/lib/when-saved";
import { useFirstShown } from "~/hooks/use-first-shown";
import { formatNames, formatStoredBytes } from "~/lib/format";
import { notify, notifyWithAction } from "~/lib/notify";
import { THIS_DEVICE } from "~/lib/secret-place";
import { COMMENTS_STILL_GO } from "~/lib/sent-kinds";

const RULES_AT_MOST = 20;

type EditedRule = { rule: TypedRule; opener: HTMLElement | null };

function requiredIn(
  { scope }: Pick<CustomRule, "scope">,
  view: StorageView,
): string[] {
  return view.organisations
    .filter(
      (settings) =>
        sendRuleIn(settings, "documents") === "required" &&
        (scope === "all" || scope === settings.scope) &&
        (view.isDefault || view.scope === settings.scope),
    )
    .map((settings) => view.nameOf(settings.scope));
}

function removalText(
  { action }: CustomRule,
  bytes: number | undefined,
): string {
  if (action.type === "never-send") {
    return `Never sent. ${COMMENTS_STILL_GO}`;
  }
  const after = UNUSED_DAYS.find(({ days }) => days === action.unusedDays);
  const rule = `Removed from worktrees after ${after?.label ?? "some days without use"}.`;
  if (bytes === undefined) {
    return rule;
  }
  return bytes === 0
    ? `${rule} Nothing matches now.`
    : `${rule} ${formatStoredBytes(bytes)} matches now.`;
}

function scopeSeen({ scope }: CustomRule, view: StorageView): string {
  return view.isDefault ? scope : view.scope;
}

function useMatchedBytes(
  rules: readonly CustomRule[],
  view: StorageView,
): (rule: CustomRule) => number | undefined {
  const { data } = useCustomRulePreviews(
    rules.flatMap((rule) =>
      rule.action.type === "remove"
        ? [
            {
              pattern: rule.pattern,
              scope: scopeSeen(rule, view),
              action: rule.action,
            },
          ]
        : [],
    ),
  );
  return (rule) =>
    data?.previews.find(
      ({ pattern, scope }) =>
        pattern === rule.pattern && scope === scopeSeen(rule, view),
    )?.bytes;
}

function RuleTag({ rule, view }: { rule: CustomRule; view: StorageView }) {
  if (rule.scope === "all") {
    return view.isDefault ? null : <Badge variant="tag">Default</Badge>;
  }
  return view.isDefault ? (
    <Badge variant="tag">{view.nameOf(rule.scope)} only</Badge>
  ) : null;
}

function CustomRuleLine({
  rule,
  view,
  bytes,
  removeRef,
  onEdit,
  onRemove,
}: {
  rule: CustomRule;
  view: StorageView;
  bytes: number | undefined;
  removeRef: Ref<HTMLButtonElement>;
  onEdit: (opener: HTMLElement) => void;
  onRemove: () => void;
}) {
  const { pattern, action } = rule;
  const isInherited = !view.isDefault && rule.scope === "all";
  const required = action.type === "never-send" ? requiredIn(rule, view) : [];
  const isUnsaved = isUnsavedRule(rule.id);
  return (
    <SettingLine
      title={
        <>
          <span className="min-w-0 font-mono text-command wrap-anywhere">
            {pattern}
          </span>
          <RuleTag rule={rule} view={view} />
        </>
      }
      detail={
        <>
          {removalText(rule, bytes)}
          {required.length === 0 ? null : (
            <span className="mt-0.5 block text-foreground">
              {formatNames(required)} require{required.length === 1 ? "s" : ""}{" "}
              documents: this rule does not apply there.
            </span>
          )}
        </>
      }
    >
      {isInherited ? null : (
        <>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Edit the rule for ${pattern}`}
            disabled={isUnsaved}
            onClick={(event) => {
              onEdit(event.currentTarget);
            }}
          >
            Edit
          </Button>
          <Button
            ref={removeRef}
            variant="ghost"
            size="sm"
            aria-label={`Remove the rule for ${pattern}`}
            disabled={isUnsaved}
            onClick={onRemove}
          >
            Remove
          </Button>
        </>
      )}
    </SettingLine>
  );
}

export function CustomRules({ view }: { view: StorageView }) {
  const add = useRef<HTMLButtonElement>(null);
  const [edited, setEdited] = useState<EditedRule | null>(null);
  const change = useStorageChange();
  const { scope, isDefault, choices } = view;
  const rules = choices.customRules.filter(
    (rule) => isDefault || rule.scope === "all" || rule.scope === scope,
  );
  const bytesOf = useMatchedBytes(rules, view);
  const { shown, toggle } = useFirstShown(rules, RULES_AT_MOST);
  const buttons = useNeighbourFocus([...shown]);
  const remove = (rule: CustomRule): void => {
    buttons.moveOn(rule, add.current);
    void whenSaved(
      change.mutateAsync({ type: "remove-rule", id: rule.id }),
      () => {
        notifyWithAction("DEVICE_STORAGE.RULE_REMOVED", {
          values: {},
          onAction: () => {
            change.mutate({ type: "save-rule", rule: { ...rule, id: null } });
          },
        });
      },
    );
  };
  return (
    <SettingGroup
      setting={STORAGE_SETTINGS["storage-custom-rules"]}
      action={
        <Button
          ref={add}
          variant="outline"
          size="sm"
          onClick={(event) => {
            setEdited({
              opener: event.currentTarget,
              rule: {
                id: null,
                pattern: "",
                scope: isDefault ? "all" : scope,
                action: { type: "remove", unusedDays: 7 },
              },
            });
          }}
        >
          Add a rule…
        </Button>
      }
    >
      {rules.length === 0 ? (
        <SettingNote>
          Remove or hold back any file or folder by its name. For example,
          remove node_modules after 7 days without use.
        </SettingNote>
      ) : (
        <>
          {shown.map((rule) => (
            <CustomRuleLine
              key={rule.id}
              rule={rule}
              view={view}
              bytes={bytesOf(rule)}
              removeRef={buttons.keep(rule)}
              onEdit={(opener) => {
                setEdited({ rule, opener });
              }}
              onRemove={() => {
                remove(rule);
              }}
            />
          ))}
          <div className="-ml-2">
            <ShowAllToggle of="rules" toggle={toggle} />
          </div>
        </>
      )}
      {edited === null ? null : (
        <CustomRuleDialog
          rule={edited.rule}
          rules={choices.customRules}
          requiredBy={requiredIn(edited.rule, view)}
          nameOf={view.nameOf}
          focus={{
            opener: edited.opener,
            moveOn: () => {
              (edited.opener ?? add.current)?.focus();
            },
          }}
          onClose={() => {
            setEdited(null);
          }}
          onSave={(rule, leavesNow) => {
            void whenSaved(
              change.mutateAsync({ type: "save-rule", rule }),
              () => {
                if (leavesNow) {
                  notify("DEVICE_STORAGE.RULE_REMOVES", {
                    device: THIS_DEVICE.device,
                  });
                }
              },
            );
          }}
        />
      )}
    </SettingGroup>
  );
}
