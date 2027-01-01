import type {
  InsightsStorage,
  InsightsStorageInput,
  InsightsStoragePolicies,
} from "@repo/sdk";
import { useRef } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { Button } from "~/components/ui/button";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { PlainSelect } from "~/features/settings/components/storage/plain-select";
import {
  type LimitQuestion,
  useLimitChange,
} from "~/features/settings/hooks/use-limit-change";
import {
  sizeChoices,
  sizeId,
  sizeLabel,
} from "~/features/settings/lib/server-policy-choices";
import { formatLongDay } from "~/lib/date-format";
import { formatPercent, formatStoredBytes } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

type LimitControlProps = {
  input: InsightsStorageInput;
  storage: InsightsStorage;
  limit: Limit;
};

type Limit = NonNullable<InsightsStorage["limit"]>;

const LABEL = "Most the server may keep";

function LimitLine({ children }: { children: React.ReactNode }) {
  return (
    <SettingLine
      title={LABEL}
      detail="All kinds together. Admins are told when it is close to full. At the limit, each kind does what “When full” says."
    >
      {children}
    </SettingLine>
  );
}

function pendingTitle(bytes: number | null, effectiveAt: string): string {
  const day = formatLongDay(Date.parse(effectiveAt));
  if (bytes === 0) {
    return `The new limit starts on ${day}`;
  }
  return `Deletes ${bytes === null ? "some of it" : formatStoredBytes(bytes)} on ${day}`;
}

function questionText({ bytes, effectiveAt }: LimitQuestion): string {
  const day =
    effectiveAt === null ? null : formatLongDay(Date.parse(effectiveAt));
  if (bytes === 0) {
    return [
      "It deletes nothing today.",
      ...(day === null
        ? []
        : [`The new limit starts on ${day}: you can undo it until then.`]),
    ].join(" ");
  }
  return [
    `To make room, it deletes about ${formatStoredBytes(bytes)}, the oldest of each kind set to “Delete the oldest”, for every member.`,
    day === null
      ? "This server deletes it at once, and it cannot be undone."
      : `Nothing is deleted before ${day}: you can undo it until then.`,
  ].join(" ");
}

function LimitQuestionDialog({
  question,
  total,
  onClose,
  onConfirm,
}: {
  question: LimitQuestion;
  total: number;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { maxBytes, bytes, opener } = question;
  return (
    <ConfirmDialog
      title={
        maxBytes === null
          ? "Remove the limit of the server?"
          : `Limit the server to ${sizeLabel(maxBytes)}?`
      }
      description={`It keeps ${formatStoredBytes(total)} today. ${questionText(question)}`}
      confirmLabel={bytes === 0 ? "Apply" : "Delete and apply"}
      variant={bytes === 0 ? "default" : "destructive"}
      focus={{ opener, moveOn: () => opener?.focus() }}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}

function LimitControl({ input, storage, limit }: LimitControlProps) {
  const { maxBytes, pending, percent, runningOut } = limit;
  const control = useRef<HTMLButtonElement>(null);
  const { choice, question, choose, apply, forget } = useLimitChange(input);
  const shown = choice === null ? maxBytes : choice.maxBytes;
  return (
    <>
      <LimitLine>
        <PlainSelect
          saysChoice
          align="start"
          label={LABEL}
          control={control}
          value={sizeId(shown)}
          options={sizeChoices(shown, "total")}
          onChoose={({ value: next }, opener) => {
            void choose({ maxBytes: next, opener });
          }}
        />
      </LimitLine>
      {pending !== null && (
        <SettingLine
          title={pendingTitle(pending.bytes, pending.effectiveAt)}
          detail={`Until then nothing is deleted for it. Undo puts it back to ${sizeLabel(pending.replaces).toLowerCase()}.`}
        >
          <Button
            variant="outline"
            size="sm"
            aria-label="Undo the change of the limit"
            onClick={() => {
              apply(pending.replaces);
              control.current?.focus();
            }}
          >
            Undo
          </Button>
        </SettingLine>
      )}
      {runningOut && percent !== null && (
        <SettingLine
          title={percent > 100 ? "Over the limit" : "Close to the limit"}
          detail={`${formatPercent(percent / 100)} is used. Set a rule above, or raise the limit.`}
        />
      )}
      {question !== null && (
        <LimitQuestionDialog
          question={question}
          total={storage.total}
          onClose={forget}
          onConfirm={() => {
            apply(question.maxBytes);
          }}
        />
      )}
    </>
  );
}

export function LimitSection({
  input,
  storage,
}: {
  input: InsightsStorageInput;
  storage: InsightsStorage;
}) {
  return (
    <SettingGroup title="Limit">
      {storage.limit === null ? (
        <SettingNote>
          {MESSAGES["SERVER_STORAGE.LIMIT_TOO_OLD"].text}
        </SettingNote>
      ) : (
        <LimitControl input={input} storage={storage} limit={storage.limit} />
      )}
    </SettingGroup>
  );
}

export function LimitShown({
  limit: { maxBytes, pending },
}: {
  limit: InsightsStoragePolicies["limit"];
}) {
  return (
    <SettingGroup title="Limit">
      <LimitLine>
        <span className="text-item">{sizeLabel(maxBytes)}</span>
      </LimitLine>
      {pending !== null && (
        <SettingLine title={pendingTitle(null, pending.effectiveAt)} />
      )}
    </SettingGroup>
  );
}
