import type {
  CommandQuestion,
  CommandQuestionShown,
  ScriptName,
  StartCheck,
} from "@repo/sdk";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";

import { FlowScriptsTrustDialog } from "~/components/flow-scripts-trust-dialog";
import {
  type FocusTarget,
  ScriptQuestionDialog,
} from "~/components/script-question-dialog";
import { Card } from "~/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { useScriptRun } from "~/features/task-work/api/script.queries";
import { ScriptTrustDialog } from "~/features/task-work/components/script-trust-dialog";
import { formatCount } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { notify } from "~/lib/notify";

const NOTHING_ELSE = {
  flow: null,
  refused: null,
  missing: [],
  missingAgents: [],
  secrets: [],
  signIns: [],
  tools: null,
  flowTrusts: [],
} satisfies Omit<StartCheck, "questions">;

const ABOUT = {
  step: {
    description: MESSAGES["COMMAND_QUESTION.STEP"].text,
    label: "What it goes on with",
  },
  scripts: {
    description: MESSAGES["COMMAND_QUESTION.DETAILS"].text,
    label: "What you allow",
  },
  details: {
    description: MESSAGES["COMMAND_QUESTION.DETAILS"].text,
    label: "Details",
  },
} as const;

type Answers = {
  onAllow: (hidden?: string) => void;
  onDeny: () => void;
  onClose: () => void;
  focusWithoutOpener: FocusTarget;
};

type CommandQuestionReviewProps = Answers & {
  shown: CommandQuestionShown | null;
  hidden: CommandQuestion["hidden"];
  title: string;
  note: string | undefined;
};

type ScriptReviewProps = Answers & {
  taskId: string;
  script: ScriptName;
  fingerprint: string;
};

type TextReviewProps = Answers & {
  note: string | undefined;
  text: string;
  about: "step" | "scripts" | "details";
  title: string;
};

type HiddenReviewProps = Answers & {
  hidden: NonNullable<CommandQuestion["hidden"]>;
  title: string;
  note: string | undefined;
};

function withNote(text: string, note: string | undefined): string {
  return note === undefined ? text : `${text} ${note}`;
}

function trustedCheckOf({
  questions,
  tools,
  covered,
  flowTrusts,
}: Extract<CommandQuestionShown, { kind: "scripts" }>): StartCheck {
  return {
    ...NOTHING_ELSE,
    questions,
    flowTrusts,
    tools: {
      branch: null,
      questions: [...tools, ...covered],
      canLeaveOut: false,
      secrets: [],
    },
  };
}

export function CommandQuestionReview({
  shown,
  hidden,
  title,
  note,
  ...answers
}: CommandQuestionReviewProps) {
  if (hidden !== null) {
    return (
      <HiddenReview hidden={hidden} title={title} note={note} {...answers} />
    );
  }
  switch (shown?.kind) {
    case "scripts":
      return (
        <FlowScriptsTrustDialog
          check={trustedCheckOf(shown)}
          about={shown.test ? "test" : "trust"}
          onTrust={answers.onAllow}
          onCancel={answers.onClose}
          onSignIn={answers.onClose}
          signingIn={null}
          focusWithoutOpener={answers.focusWithoutOpener}
        />
      );
    case "script":
      return (
        <ScriptReview
          taskId={shown.taskId}
          script={shown.script}
          fingerprint={shown.fingerprint}
          {...answers}
        />
      );
    case "text":
      return (
        <TextReview
          text={shown.text}
          about={shown.about}
          title={title}
          note={note}
          {...answers}
        />
      );
    case "report":
    case undefined:
      return null;
  }
}

function ScriptReview({
  taskId,
  script,
  fingerprint,
  onAllow,
  onDeny,
  onClose,
  focusWithoutOpener,
}: ScriptReviewProps) {
  const { data: run, isError } = useScriptRun({ taskId, script });
  const question = run?.state.question ?? null;
  const changed =
    isError || (run !== undefined && question?.fingerprint !== fingerprint);
  const leave = useEffectEvent(() => {
    notify("COMMAND_QUESTION.SCRIPT_CHANGED");
    onClose();
  });
  useEffect(() => {
    if (changed) {
      leave();
    }
  }, [changed]);
  return run === undefined || question === null || changed ? null : (
    <ScriptTrustDialog
      run={run}
      question={question}
      onTrust={onAllow}
      onDecline={onDeny}
      onClose={onClose}
      focusWithoutOpener={focusWithoutOpener}
    />
  );
}

function TextReview({
  text,
  about,
  title,
  note,
  onAllow,
  onClose,
  focusWithoutOpener,
}: TextReviewProps) {
  const { description, label } = ABOUT[about];
  return (
    <ScriptQuestionDialog
      title={title}
      description={withNote(description, note)}
      safe={{ label: "Cancel", onClick: onClose }}
      trust={{
        label: "Allow",
        onClick: () => {
          onAllow();
        },
      }}
      focusWithoutOpener={focusWithoutOpener}
    >
      <Card size="list" className="mx-5 min-h-0">
        <div
          role="region"
          aria-label={label}
          tabIndex={0}
          className="overflow-y-auto px-3 py-2.5 text-body wrap-anywhere whitespace-pre-wrap"
        >
          {text}
        </div>
      </Card>
    </ScriptQuestionDialog>
  );
}

function HiddenReview({
  hidden: { label, atLeast },
  title,
  note,
  onAllow,
  onClose,
  focusWithoutOpener,
}: HiddenReviewProps) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const allow = (): void => {
    if (value.length < atLeast) {
      field.current?.focus();
    } else {
      onAllow(value);
    }
  };
  return (
    <ScriptQuestionDialog
      title={title}
      description={withNote(MESSAGES["COMMAND_QUESTION.HIDDEN"].text, note)}
      safe={{ label: "Cancel", onClick: onClose }}
      trust={{ label: "Allow", onClick: allow }}
      initialFocus={field}
      focusWithoutOpener={focusWithoutOpener}
    >
      <div className="px-5">
        <Field>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <Input
            id={id}
            ref={field}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
            }}
            aria-describedby={`${id}-length`}
          />
          <FieldDescription id={`${id}-length`}>
            {`At least ${formatCount(atLeast)} ${atLeast === 1 ? "character" : "characters"}.`}
          </FieldDescription>
        </Field>
      </div>
    </ScriptQuestionDialog>
  );
}
