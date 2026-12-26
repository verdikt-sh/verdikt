import type {
  ApprovalSuspension,
  AskField,
  AskSuspension,
  FlowRun,
  StepTarget,
} from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";
import { MessageSquare, ShieldQuestion } from "lucide-react";
import { useId, useState } from "react";

import {
  useAnswerStep,
  useApproveStep,
  useRejectStep,
} from "~/api/flow.mutations";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import {
  AnsweredLine,
  ChoiceCard,
  NotifyLine,
} from "~/features/task-work/components/choice-card";
import { StepCard } from "~/features/task-work/components/step-card";
import { messageText } from "~/lib/message-text";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";
import { stepLink } from "~/lib/step-link";

const CONTINUE_LABEL = "Continue";

type Filled = Readonly<Record<string, string>>;

export function AnsweredStep({ run }: { run: FlowRun }) {
  const asked = run.steps[run.stepIndex]?.kind;
  return run.suspension !== null ||
    run.answer === null ||
    asked === "ask" ||
    asked === "choose" ? null : (
    <AnsweredLine answer={run.answer} />
  );
}

export function SuspendedStep({
  taskId,
  run,
}: {
  taskId: string;
  run: FlowRun;
}) {
  if (run.suspension === null) {
    return null;
  }
  if (run.suspension.kind === "choice") {
    return (
      <ChoiceCard
        key={`${run.runId}:${String(run.seq)}`}
        taskId={taskId}
        run={run}
        choice={run.suspension}
      />
    );
  }
  return run.suspension.kind === "ask" ? (
    <AskCard
      key={`${run.runId}:${String(run.seq)}`}
      runId={run.runId}
      seq={run.seq}
      ask={run.suspension}
    />
  ) : (
    <ApprovalCard
      key={`${run.runId}:${String(run.seq)}`}
      taskId={taskId}
      runId={run.runId}
      seq={run.seq}
      approval={run.suspension}
    />
  );
}

function labelOf(field: AskField): string {
  return field.label ?? field.name;
}

function shownLabelOf(field: AskField): string {
  return `${labelOf(field)} ${field.required ? "*" : "(optional)"}`;
}

function AnswerButton({
  label,
  primary,
  reason,
  pending,
  onSend,
}: {
  label: string;
  primary: boolean;
  reason: string | null;
  pending: boolean;
  onSend: (() => void) | null;
}) {
  const reasonId = useId();
  const variant = primary ? "default" : "outline";
  const type = onSend === null ? "submit" : "button";
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="sm"
            variant={variant}
            type={type}
            disabled={pending}
            aria-disabled={reason === null ? undefined : true}
            aria-describedby={reason === null ? undefined : reasonId}
            aria-busy={pending ? true : undefined}
            onClick={() => {
              if (reason === null) onSend?.();
            }}
          >
            {label}
          </Button>
        </TooltipTrigger>
        {reason !== null && <TooltipContent>{reason}</TooltipContent>}
      </Tooltip>
      {reason !== null && (
        <span id={reasonId} className="sr-only">
          {reason}
        </span>
      )}
    </>
  );
}

function AskCard({
  runId,
  seq,
  ask,
}: {
  runId: string;
  seq: number;
  ask: AskSuspension;
}) {
  const [filled, setFilled] = useState<Filled>({});
  const answer = useAnswerStep();
  const lone = ask.buttons.length === 1 ? (ask.buttons[0] ?? null) : null;
  const missing = ask.fields.filter(
    (field) => field.required && (filled[field.name] ?? "").trim() === "",
  );
  const reason =
    missing.length === 0
      ? null
      : messageText("FLOW_STEP.FILL_FIRST", {
          fields: missing.map(labelOf).join(", "),
        });
  const send = (picked: string) => {
    const fields = Object.fromEntries(
      Object.entries(filled)
        .map(([name, value]) => [name, value.trim()] as const)
        .filter(([, value]) => value !== ""),
    );
    answer.mutate(
      { runId, seq, answer: picked, fields },
      {
        onSuccess: ({ handled }) => {
          if (!handled) {
            notifyFailure(null, "FLOW.STEP_NOT_ANSWERED");
          }
        },
        onError: (error) => {
          notifyFailure(error, "FLOW.STEP_NOT_ANSWERED");
        },
      },
    );
  };
  return (
    <form
      aria-label="Answer the step"
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        if (lone !== null && reason === null) send(lone);
      }}
    >
      <StepCard
        icon={MessageSquare}
        title={ask.question}
        notify={<NotifyLine choice={ask} />}
        buttons={ask.buttons.map((button) => (
          <AnswerButton
            key={button}
            label={ask.continues ? CONTINUE_LABEL : button}
            primary={ask.continues}
            reason={reason}
            pending={answer.isPending}
            onSend={
              lone === null
                ? () => {
                    send(button);
                  }
                : null
            }
          />
        ))}
      >
        {ask.fields.length === 0
          ? undefined
          : ask.fields.map((field) => (
              <AnswerField
                key={field.name}
                field={field}
                value={filled[field.name] ?? ""}
                onChange={(value) => {
                  setFilled((before) => ({ ...before, [field.name]: value }));
                }}
              />
            ))}
      </StepCard>
    </form>
  );
}

function AnswerField({
  field,
  value,
  onChange,
}: {
  field: AskField;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id} tone="muted">
        {shownLabelOf(field)}
      </FieldLabel>
      {field.type === "choice" ? (
        <Select value={value} onValueChange={onChange}>
          <SelectTrigger
            id={id}
            size="sm"
            aria-required={field.required || undefined}
          >
            <SelectValue placeholder="Choose…" />
          </SelectTrigger>
          <SelectContent position="popper" align="start">
            {field.options.map((option) => (
              <SelectItem key={option} value={option}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input
          id={id}
          aria-required={field.required || undefined}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

function ApprovalCard({
  taskId,
  runId,
  seq,
  approval,
}: {
  taskId: string;
  runId: string;
  seq: number;
  approval: ApprovalSuspension;
}) {
  const approve = useApproveStep();
  const reject = useRejectStep();
  const navigate = useNavigate();
  const busy = approve.isPending || reject.isPending;
  const goTo = (target: StepTarget | null) => {
    if (target !== null) {
      void navigate(stepLink(taskId, target));
    }
  };
  return (
    <StepCard
      label="Approve the step"
      icon={ShieldQuestion}
      title="Run this step?"
      description={MESSAGES["FLOW_STEP.AWAITS_APPROVAL"].text}
      notify={<NotifyLine choice={approval} />}
      buttons={
        <>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            aria-busy={reject.isPending ? true : undefined}
            onClick={() => {
              reject.mutate(
                { runId, seq },
                {
                  onSuccess: ({ handled }) => {
                    if (!handled) {
                      notifyFailure(null, "FLOW.STEP_NOT_REJECTED");
                    }
                  },
                  onError: (error) => {
                    notifyFailure(error, "FLOW.STEP_NOT_REJECTED");
                  },
                },
              );
            }}
          >
            Reject
          </Button>
          <Button
            size="sm"
            disabled={busy}
            aria-busy={approve.isPending ? true : undefined}
            onClick={() => {
              approve.mutate(
                { runId, seq },
                {
                  onSuccess: ({ target }) => {
                    if (target === null) {
                      notifyFailure(null, "FLOW.STEP_NOT_APPROVED");
                      return;
                    }
                    goTo(target);
                  },
                  onError: (error) => {
                    notifyFailure(error, "FLOW.STEP_NOT_APPROVED");
                  },
                },
              );
            }}
          >
            Approve
          </Button>
        </>
      }
    >
      <Card tone="code" size="snippet">
        <pre
          role="region"
          aria-label="What runs"
          tabIndex={0}
          className="px-3 py-2.5 font-mono wrap-anywhere whitespace-pre-wrap"
        >
          {approval.payload}
        </pre>
      </Card>
    </StepCard>
  );
}
