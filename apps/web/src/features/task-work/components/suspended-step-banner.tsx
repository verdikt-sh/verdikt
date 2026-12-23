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
import { Badge } from "~/components/ui/badge";
import { bannerVariants } from "~/components/ui/banner";
import { Button } from "~/components/ui/button";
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
import { messageText } from "~/lib/message-text";
import { notifyFailure } from "~/lib/notify";
import { stepLink } from "~/lib/step-link";

const CONTINUE_LABEL = "Continue";

type Filled = Readonly<Record<string, string>>;

export function SuspendedStepBanner({
  taskId,
  run,
}: {
  taskId: string;
  run: FlowRun;
}) {
  if (run.suspension === null) {
    return run.answer === null ? null : (
      <AnsweredLine
        answer={run.answer}
        asked={run.steps[run.stepIndex]?.kind ?? null}
      />
    );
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
    <AskBanner
      key={`${run.runId}:${String(run.seq)}`}
      runId={run.runId}
      seq={run.seq}
      ask={run.suspension}
    />
  ) : (
    <ApprovalBanner
      taskId={taskId}
      runId={run.runId}
      seq={run.seq}
      approval={run.suspension}
    />
  );
}

function SuspendedBadge() {
  return <Badge variant="hint">Suspended</Badge>;
}

function labelOf(field: AskField): string {
  return field.label ?? field.name;
}

function placeholderOf(field: AskField): string {
  return `${labelOf(field)} ${field.required ? "*" : "(optional)"}`;
}

function AnswerButton({
  label,
  reason,
  pending,
  onSend,
}: {
  label: string;
  reason: string | null;
  pending: boolean;
  onSend: () => void;
}) {
  const reasonId = useId();
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="xs"
            variant="outline"
            type="button"
            disabled={pending}
            aria-disabled={reason === null ? undefined : true}
            aria-describedby={reason === null ? undefined : reasonId}
            aria-busy={pending ? true : undefined}
            onClick={() => {
              if (reason === null) onSend();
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

function AskBanner({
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
      className={bannerVariants({ tone: "warning", edge: "top", fit: "line" })}
      onSubmit={(event) => {
        event.preventDefault();
        const [only] = ask.buttons;
        if (ask.buttons.length === 1 && only !== undefined && reason === null) {
          send(only);
        }
      }}
    >
      <MessageSquare aria-hidden="true" className="text-warning" />
      <SuspendedBadge />
      <Tooltip>
        <TooltipTrigger asChild>
          <p className="min-w-48 flex-1 truncate font-medium">{ask.question}</p>
        </TooltipTrigger>
        <TooltipContent className="max-w-md">{ask.question}</TooltipContent>
      </Tooltip>
      <NotifyLine choice={ask} />
      {ask.fields.map((field) => (
        <FieldInput
          key={field.name}
          field={field}
          value={filled[field.name] ?? ""}
          onChange={(value) => {
            setFilled((before) => ({ ...before, [field.name]: value }));
          }}
        />
      ))}
      <div className="flex shrink-0 items-center gap-1.5">
        {ask.buttons.map((button) => (
          <AnswerButton
            key={button}
            label={ask.continues ? CONTINUE_LABEL : button}
            reason={reason}
            pending={answer.isPending}
            onSend={() => {
              send(button);
            }}
          />
        ))}
      </div>
    </form>
  );
}

function FieldInput({
  field,
  value,
  onChange,
}: {
  field: AskField;
  value: string;
  onChange: (value: string) => void;
}) {
  const label = labelOf(field);
  if (field.type === "choice") {
    return (
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          size="sm"
          aria-label={label}
          aria-required={field.required || undefined}
          className="max-w-48"
        >
          <SelectValue placeholder={placeholderOf(field)} />
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          {field.options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  return (
    <Input
      aria-label={label}
      aria-required={field.required || undefined}
      placeholder={placeholderOf(field)}
      className="h-7 w-64 min-w-24 shrink"
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}

function ApprovalBanner({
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
    <div
      role="group"
      aria-label="Approve the step"
      className={bannerVariants({ tone: "warning", edge: "top", fit: "line" })}
    >
      <ShieldQuestion aria-hidden="true" className="text-warning" />
      <SuspendedBadge />
      <Tooltip>
        <TooltipTrigger asChild>
          <p className="min-w-0 flex-1 truncate font-mono">
            {approval.payload}
          </p>
        </TooltipTrigger>
        <TooltipContent className="max-w-lg whitespace-pre-wrap">
          <span className="font-mono">{approval.payload}</span>
        </TooltipContent>
      </Tooltip>
      <NotifyLine choice={approval} />
      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          size="xs"
          variant="outline"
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
        <Button
          size="xs"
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
      </div>
    </div>
  );
}
