import type {
  AnswerToolQuestionInput,
  ToolConfirmAsk,
  ToolQuestion,
  ToolSecretAsk,
  ToolTrustAsk,
} from "@repo/sdk";
import { type RefObject, useEffect, useId, useRef, useState } from "react";

import { ChangedFilesLine } from "~/components/changed-files-line";
import { ErrorLine } from "~/components/error-line";
import { ScriptQuestionDialog } from "~/components/script-question-dialog";
import { ScriptToTrustCard } from "~/components/script-to-trust-card";
import { Card } from "~/components/ui/card";
import { Checkbox } from "~/components/ui/checkbox";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { callerName } from "~/features/tools/lib/tool-call-text";
import {
  scriptOf,
  whyConfirmAsked,
  whySecretAsked,
  whyTrustAsked,
} from "~/features/tools/lib/tool-question";
import { useSettledPresses } from "~/hooks/use-settled-presses";
import { formatCounted } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";
import { LOADS_OUTSIDE, shownApproval } from "~/lib/tool-approval";

export type ToolAnswer = Omit<AnswerToolQuestionInput, "questionId">;

type ToolQuestionDialogProps = {
  question: ToolQuestion;
  repoName: string | null;
  answering: boolean;
  changedMeanwhile: boolean;
  notSaved: string | null;
  focusWithoutOpener: RefObject<HTMLElement | null>;
  onAnswer: (answer: ToolAnswer) => void;
};

type Asked<Ask> = ToolQuestionDialogProps & { ask: Ask };

const BODY = "flex min-h-0 flex-col gap-3 overflow-y-auto px-5";

const LINE = { one: "line", other: "lines" };

const NO: ToolAnswer = { answer: "no", keepWhileEditing: false, secret: null };

const YES: ToolAnswer = {
  answer: "yes",
  keepWhileEditing: false,
  secret: null,
};

function lineCountOf(content: string): number {
  return content.trimEnd().split("\n").length;
}

function Reach({ ask }: { ask: ToolTrustAsk }) {
  const rows = [
    { title: "Gets", names: ask.secrets },
    { title: "Also trusts", names: ask.helpers },
  ].filter(({ names }) => names.length > 0);
  if (rows.length === 0) return null;
  return (
    <dl className="grid shrink-0 grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-item">
      {rows.map(({ title, names }) => (
        <div key={title} className="contents">
          <dt className="text-muted-foreground">{title}</dt>
          <dd className="font-mono wrap-anywhere">{names.join(", ")}</dd>
        </div>
      ))}
    </dl>
  );
}

function Trust({
  question,
  ask,
  answering,
  changedMeanwhile,
  focusWithoutOpener,
  onAnswer,
}: Asked<ToolTrustAsk>) {
  const [keep, setKeep] = useState(true);
  const content = shownApproval(ask.content);
  const script = scriptOf(question.file);
  const id = useId();
  return (
    <ScriptQuestionDialog
      title={`Trust the ${ask.trust} tool ${question.name}?`}
      description={whyTrustAsked(question, ask)}
      focusWithoutOpener={focusWithoutOpener}
      safe={{
        label: "Don't run",
        onClick: () => {
          onAnswer(NO);
        },
      }}
      trust={{
        label: "Trust and run",
        disabled: answering,
        onClick: () => {
          onAnswer({ ...YES, keepWhileEditing: ask.mayKeep && keep });
        },
      }}
    >
      <div className={BODY}>
        {changedMeanwhile && (
          <ErrorLine
            id={`${id}-changed`}
            text={MESSAGES["TOOL.QUESTION_CHANGED"].text}
          />
        )}
        <div className="shrink-0">
          <ChangedFilesLine script={script} diff={ask.diff} />
          <ScriptToTrustCard
            script={script}
            trust={ask.trust}
            content={content}
            diff={ask.diff}
            end={formatCounted(lineCountOf(content), LINE)}
            className="max-h-80"
          />
        </div>
        {ask.loadsOutside && (
          <p className="shrink-0 text-note-muted">{LOADS_OUTSIDE}</p>
        )}
        <Reach ask={ask} />
        {ask.mayKeep && (
          <Field orientation="horizontal" className="shrink-0 pb-0.5 pl-0.5">
            <Checkbox
              id={`${id}-keep`}
              checked={keep}
              onCheckedChange={(checked) => {
                setKeep(checked === true);
              }}
            />
            <FieldLabel htmlFor={`${id}-keep`} tone="item">
              Keep trusting it while {callerName(question.caller)} edits it in
              this task
            </FieldLabel>
          </Field>
        )}
      </div>
    </ScriptQuestionDialog>
  );
}

function Given({
  given,
  defaults,
}: Pick<ToolConfirmAsk, "given" | "defaults">) {
  const rows = Object.entries({
    ...given.values,
    ...(given.arguments.length > 0 ? { arguments: given.arguments } : {}),
  });
  if (rows.length === 0) return null;
  return (
    <Card size="list" edge="border" className="shrink-0">
      <dl aria-label="Values" className="divide-y">
        {rows.map(([name, values]) => (
          <div
            key={name}
            className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 px-3 py-2 font-mono text-item"
          >
            <dt className="truncate text-muted-foreground">{name}</dt>
            <dd className="whitespace-pre-wrap wrap-anywhere">
              {values.join("\n")}
              {defaults.includes(name) && (
                <span className="font-sans text-muted-foreground">
                  {" "}
                  default
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function Confirm({
  question,
  ask,
  focusWithoutOpener,
  onAnswer,
}: Asked<ToolConfirmAsk>) {
  return (
    <ScriptQuestionDialog
      title={`${callerName(question.caller)} wants to run ${question.name}`}
      description={
        question.description ?? "It says nothing about what it does."
      }
      focusWithoutOpener={focusWithoutOpener}
      safe={{
        label: "Don't run",
        onClick: () => {
          onAnswer(NO);
        },
      }}
      trust={{
        label: ask.confirm === "once" ? "Allow for this task" : "Run",
        onClick: () => {
          onAnswer(YES);
        },
      }}
    >
      <div className={BODY}>
        <Given given={ask.given} defaults={ask.defaults} />
        <p className="text-note-muted">
          {whyConfirmAsked(question.caller.kind, ask.confirm)}
        </p>
      </div>
    </ScriptQuestionDialog>
  );
}

function Secret({
  question,
  ask,
  repoName,
  answering,
  notSaved,
  focusWithoutOpener,
  onAnswer,
}: Asked<ToolSecretAsk>) {
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const id = useId();
  useEffect(() => {
    if (notSaved !== null) field.current?.focus();
  }, [notSaved]);
  return (
    <ScriptQuestionDialog
      title={`${question.name} needs ${ask.secret}`}
      description={whySecretAsked(ask, repoName)}
      initialFocus={field}
      focusWithoutOpener={focusWithoutOpener}
      safe={{
        label: "Don't run",
        onClick: () => {
          onAnswer(NO);
        },
      }}
      trust={{
        label: "Save and run",
        disabled: answering || value.trim() === "",
        onClick: () => {
          onAnswer({ ...YES, secret: value.trim() });
        },
      }}
    >
      <div className="flex flex-col gap-3 px-5">
        <Field>
          <FieldLabel htmlFor={id}>
            <span className="font-mono text-row">{ask.secret}</span>
          </FieldLabel>
          <Input
            ref={field}
            id={id}
            type="password"
            autoComplete="off"
            spellCheck={false}
            readOnly={answering}
            aria-invalid={notSaved === null ? undefined : true}
            aria-describedby={notSaved === null ? undefined : `${id}-error`}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
            }}
          />
          {notSaved !== null && (
            <ErrorLine id={`${id}-error`} text={notSaved} />
          )}
        </Field>
        <p className="text-note-muted">
          Kept {THIS_DEVICE.keptIn}, never given to the agent
        </p>
      </div>
    </ScriptQuestionDialog>
  );
}

function SettledPresses() {
  useSettledPresses();
  return null;
}

function Question(props: ToolQuestionDialogProps) {
  const { ask } = props.question;
  switch (ask.kind) {
    case "trust": {
      return <Trust {...props} ask={ask} />;
    }
    case "confirm": {
      return <Confirm {...props} ask={ask} />;
    }
    case "secret": {
      return <Secret {...props} ask={ask} />;
    }
  }
}

export function ToolQuestionDialog(props: ToolQuestionDialogProps) {
  return (
    <>
      <SettledPresses key={props.question.id} />
      <Question {...props} />
    </>
  );
}
