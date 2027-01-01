import type { CustomRule, CustomRulePreview } from "@repo/sdk";
import { useId, useRef, useState } from "react";

import { ConfirmDialog, type ConfirmFocus } from "~/components/confirm-dialog";
import { Input } from "~/components/ui/input";
import { useCustomRulePreview } from "~/features/settings/api/device-storage.queries";
import { ListState } from "~/features/settings/components/list-state";
import { SettingLine } from "~/features/settings/components/setting-line";
import { PlainSelect } from "~/features/settings/components/storage/plain-select";
import {
  DialogLines,
  DialogSize,
} from "~/features/settings/components/storage/storage-dialogs";
import {
  isRuleTaken,
  patternProblem,
  type TypedRule,
} from "~/features/settings/lib/rule-pattern";
import type { NameOfScope } from "~/features/settings/lib/send-choices";
import { useNow } from "~/hooks/use-now";
import { useSettled } from "~/hooks/use-settled";
import { DAY_MS } from "~/lib/date-format";
import {
  formatCount,
  formatCounted,
  formatNames,
  formatStoredBytes,
} from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";
import { COMMENTS_STILL_GO } from "~/lib/sent-kinds";

const SHOWN_AT_MOST = 4;

export const UNUSED_DAYS = [
  { id: "1", days: 1, label: "1 day without use" },
  { id: "7", days: 7, label: "7 days without use" },
  { id: "30", days: 30, label: "30 days without use" },
  { id: "90", days: 90, label: "90 days without use" },
] as const;

const ACTIONS = [
  { id: "remove", label: "Remove from worktrees" },
  { id: "never-send", label: "Never send" },
] as const;

type CustomRuleDialogProps = {
  rule: TypedRule;
  rules: readonly CustomRule[];
  requiredBy: readonly string[];
  nameOf: NameOfScope;
  focus: ConfirmFocus;
  onClose: () => void;
  onSave: (rule: TypedRule, leavesNow: boolean) => void;
};

type Match = CustomRulePreview["matches"][number];

type FateOf = (match: Match) => string;

function scopeText(scope: string, nameOf: NameOfScope): string {
  if (scope === "all") {
    return `For all your tasks on ${THIS_DEVICE.device}.`;
  }
  return scope === "personal"
    ? "For Personal tasks only."
    : `For ${nameOf(scope)} only.`;
}

function removalText({ isInUse, leavesAt }: Match, now: number): string {
  if (isInUse) {
    return "Stays, its task is on.";
  }
  if (leavesAt === null) {
    return "Stays, you always keep it.";
  }
  const left = Date.parse(leavesAt) - now;
  return left <= 0
    ? "Leaves now."
    : `Leaves after ${formatCounted(Math.ceil(left / DAY_MS), { one: "more day", other: "more days" })} without use.`;
}

function sendingText(scope: string, requiredBy: readonly string[]): string {
  if (requiredBy.length === 0) {
    return "Not sent any more.";
  }
  const names = formatNames(requiredBy);
  return scope === "all"
    ? `Not sent any more, except to ${names}.`
    : `Still sent, ${names} requires it.`;
}

function hasLeaving(preview: CustomRulePreview, now: number): boolean {
  return preview.matches.some(
    ({ leavesAt }) => leavesAt !== null && Date.parse(leavesAt) <= now,
  );
}

function MatchesNow({
  preview,
  noun,
  fateOf,
}: {
  preview: CustomRulePreview;
  noun: string;
  fateOf: FateOf;
}) {
  const { bytes, count, matches, notIgnored } = preview;
  const more = count - Math.min(matches.length, SHOWN_AT_MOST);
  return (
    <section aria-label="Matches now" className="border-t border-border/60">
      <div className="flex min-h-8 items-baseline gap-x-3 border-b pt-4 pb-2">
        <p className="text-group-title">Matches now</p>
        <span role="status" className="text-item-detail-muted tabular-nums">
          {count === 0
            ? "Nothing"
            : `${formatCounted(count, { one: noun, other: `${noun}s` })}, ${formatStoredBytes(bytes)}`}
        </span>
      </div>
      <DialogLines>
        {matches.slice(0, SHOWN_AT_MOST).map((match) => (
          <SettingLine
            key={`${match.taskId ?? ""}:${match.path}`}
            title={
              <span className="font-mono text-command wrap-anywhere">
                {match.path}
              </span>
            }
            detail={[
              ...(match.taskTitle === null ? [] : [`${match.taskTitle}.`]),
              fateOf(match),
            ].join(" ")}
          >
            <DialogSize bytes={match.bytes} />
          </SettingLine>
        ))}
      </DialogLines>
      {more > 0 ? (
        <p className="py-3 text-note-muted">And {formatCount(more)} more.</p>
      ) : null}
      {notIgnored > 0 ? (
        <p className="py-3 text-note-muted">
          Git does not ignore{" "}
          {formatCounted(notIgnored, { one: "match", other: "matches" })},{" "}
          {notIgnored === 1 ? "it stays" : "they stay"}.
        </p>
      ) : null}
    </section>
  );
}

function RuleMatches({
  preview: { data, isError, isFetching, refetch },
  noun,
  fateOf,
}: {
  preview: ReturnType<typeof useCustomRulePreview>;
  noun: string;
  fateOf: FateOf;
}) {
  if (isError) {
    return (
      <ListState
        text={MESSAGES["DEVICE_STORAGE.MATCHES_NOT_LOADED"].text}
        failed
        retrying={isFetching}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }
  return data === undefined ? null : (
    <MatchesNow preview={data} noun={noun} fateOf={fateOf} />
  );
}

function problemOf(
  typed: TypedRule,
  rules: readonly CustomRule[],
): ReturnType<typeof patternProblem> {
  return isRuleTaken(rules, typed)
    ? { said: "You already have this rule." }
    : patternProblem(typed.pattern);
}

export function CustomRuleDialog({
  rule,
  rules,
  requiredBy,
  nameOf,
  focus,
  onClose,
  onSave,
}: CustomRuleDialogProps) {
  const now = useNow().getTime();
  const field = useRef<HTMLInputElement>(null);
  const problemId = useId();
  const [pattern, setPattern] = useState(rule.pattern);
  const [action, setAction] = useState<CustomRule["action"]>(rule.action);
  const [days, setDays] = useState(
    rule.action.type === "remove" ? rule.action.unusedDays : 7,
  );
  const typed: TypedRule = { ...rule, pattern: pattern.trim(), action };
  const refused = problemOf(typed, rules);
  const said = refused === null || refused === "empty" ? null : refused.said;
  const settled = useSettled(typed.pattern);
  const isRead = refused === null && patternProblem(settled) === null;
  const preview = useCustomRulePreview(
    isRead ? { pattern: settled, scope: rule.scope, action } : null,
  );
  const isRemoval = action.type === "remove";
  const shown =
    !preview.isPlaceholderData && settled === typed.pattern
      ? preview.data
      : undefined;
  return (
    <ConfirmDialog
      title={rule.id === null ? "Add a rule" : "Edit the rule"}
      description={scopeText(rule.scope, nameOf)}
      confirmLabel={rule.id === null ? "Add rule" : "Save"}
      variant="default"
      ready={refused === null && (shown !== undefined || !isRemoval)}
      focus={focus}
      initialFocus={field}
      onClose={onClose}
      onConfirm={() => {
        onSave(typed, shown !== undefined && hasLeaving(shown, now));
      }}
    >
      <DialogLines>
        <SettingLine title="Name or pattern">
          <Input
            ref={field}
            variant="code"
            aria-label="Name or pattern"
            aria-invalid={said === null ? undefined : true}
            aria-describedby={said === null ? undefined : problemId}
            placeholder="node_modules"
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            className="h-7 w-51"
            value={pattern}
            onChange={(event) => {
              setPattern(event.target.value);
            }}
          />
        </SettingLine>
        <SettingLine
          title="Do"
          detail={
            isRemoval
              ? "Only what git ignores."
              : `The documents of a task that match stay on ${THIS_DEVICE.device}. What was already sent stays. ${COMMENTS_STILL_GO}`
          }
        >
          {rule.scope === "personal" ? (
            <span className="text-intro-muted">Remove from worktrees</span>
          ) : (
            <PlainSelect
              label="Do"
              value={action.type}
              options={ACTIONS}
              onChoose={({ id }) => {
                setAction(
                  id === "remove"
                    ? { type: "remove", unusedDays: days }
                    : { type: "never-send" },
                );
              }}
            />
          )}
        </SettingLine>
        {isRemoval ? (
          <SettingLine title="After">
            <PlainSelect
              label="After"
              value={String(days)}
              options={UNUSED_DAYS}
              onChoose={(chosen) => {
                setDays(chosen.days);
                setAction({ type: "remove", unusedDays: chosen.days });
              }}
            />
          </SettingLine>
        ) : null}
      </DialogLines>
      {said === null ? null : (
        <p
          id={problemId}
          role="alert"
          className="py-3 text-command text-warning"
        >
          {said}
        </p>
      )}
      {isRead ? (
        <RuleMatches
          preview={preview}
          noun={isRemoval ? "item" : "document"}
          fateOf={(match) =>
            isRemoval
              ? removalText(match, now)
              : sendingText(rule.scope, requiredBy)
          }
        />
      ) : null}
    </ConfirmDialog>
  );
}
