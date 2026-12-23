import type {
  StepTest,
  StepTestFailure,
  StepTestFrom,
  StepTestTarget,
} from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { FastForward } from "lucide-react";
import { useId, useState } from "react";

import { useTestStep } from "~/api/step-test.mutations";
import { useStepTest } from "~/api/step-test.queries";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/cn";
import { formatDayTime } from "~/lib/date-format";
import { formatSeconds } from "~/lib/format";
import { type Message, messageOf } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

type StepTestProps = {
  test: StepTest;
  starting: boolean;
  onRunAgain: (inputs: Record<string, string>) => void;
};

const STATUSES = {
  running: { label: "Running", variant: "caution" },
  passed: { label: "Passed", variant: "yours" },
  failed: { label: "Failed", variant: "change" },
} as const;

function fromLineOf(from: StepTestFrom): string {
  const input =
    from.kind === "run"
      ? `Input from the last run · ${formatDayTime(new Date(from.at).getTime())}`
      : "Input from an example";
  return `${input} · working tree · runs for real, as in a run`;
}

function endLineOf(test: StepTest): string {
  const seconds =
    test.durationMs === null
      ? null
      : `${formatSeconds(test.durationMs / 1000)} s`;
  if (test.status === "running") {
    return "Running…";
  }
  const exit =
    test.exitCode === null
      ? test.signal === null
        ? null
        : test.signal
      : `exit ${String(test.exitCode)}`;
  return [exit, seconds].filter((part) => part !== null).join(" · ");
}

function FailureBox({
  failure,
  script,
}: {
  failure: StepTestFailure;
  script: string;
}) {
  const message: Message =
    failure.kind === "untrusted"
      ? messageOf("STEP_TEST.UNTRUSTED", { path: script })
      : failure.kind === "changed"
        ? messageOf("STEP_TEST.CHANGED", { path: script })
        : failure.kind === "worktree"
          ? messageOf("STEP_TEST.WORKTREE")
          : failure.kind === "timeout"
            ? messageOf("STEP_TEST.TIMEOUT")
            : failure.missing.length > 0
              ? messageOf("STEP_TEST.SECRETS_MISSING", {
                  names: failure.missing.join(", "),
                })
              : messageOf("STEP_TEST.SECRETS_UNREADABLE");
  return (
    <Card size="tile" tone="destructive" role="alert">
      <p className="text-item font-medium">{message.text}</p>
      {message.detail !== undefined && (
        <p className="text-note-muted">{message.detail}</p>
      )}
      {failure.kind === "secrets" && (
        <Link
          to="/settings/secrets"
          className="text-note underline underline-offset-2"
        >
          Settings › Secrets
        </Link>
      )}
    </Card>
  );
}

function TestLog({ test }: { test: StepTest }) {
  if (test.log.lines.length === 0 && test.status !== "running") {
    return null;
  }
  return (
    <ol
      role="log"
      aria-label={`${test.stepId} test log`}
      className="max-h-64 overflow-auto rounded-md bg-code py-2 font-mono text-detail"
    >
      {test.log.dropped > 0 && (
        <li className="px-3 text-muted-foreground">
          {`… ${String(test.log.dropped)} earlier lines`}
        </li>
      )}
      {test.log.lines.map((line) => (
        <li
          key={line.n}
          className={cn(
            "px-3 whitespace-pre-wrap",
            line.stream === "err" &&
              test.status === "failed" &&
              "text-destructive",
          )}
        >
          {line.text || " "}
        </li>
      ))}
    </ol>
  );
}

function InputFields({
  test,
  values,
  onChange,
}: {
  test: StepTest;
  values: Record<string, string>;
  onChange: (name: string, value: string) => void;
}) {
  const id = useId();
  if (test.inputs.length === 0) {
    return (
      <p className="text-note-muted">
        {test.argument === ""
          ? "This flow takes no input."
          : `Argument: ${test.argument}`}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-item">
        Input{" "}
        <span className="text-note-muted">
          stdin of the script · change a field, then run again
        </span>
      </p>
      {test.inputs.map((input) => (
        <Field key={input.name} orientation="horizontal">
          <FieldLabel htmlFor={`${id}-${input.name}`} className="w-28 shrink-0">
            <span className="truncate font-mono text-note-muted">
              {input.name}
            </span>
          </FieldLabel>
          <Input
            id={`${id}-${input.name}`}
            type={input.secret ? "password" : "text"}
            value={values[input.name] ?? ""}
            placeholder={input.secret ? "secret · never kept" : undefined}
            onChange={(event) => {
              onChange(input.name, event.currentTarget.value);
            }}
          />
        </Field>
      ))}
    </div>
  );
}

function StepTestCard({ test, starting, onRunAgain }: StepTestProps) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(test.inputs.map(({ name, value }) => [name, value])),
  );
  const status = STATUSES[test.status];
  return (
    <Card role="region" aria-label={`Test ${test.stepId}`}>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-item font-medium">
              Test <span className="font-mono">{test.stepId}</span>
            </p>
            <Badge
              variant={status.variant}
              data-tone={test.status === "failed" ? "destructive" : undefined}
            >
              {status.label}
            </Badge>
          </div>
          <p className="text-note-muted">{fromLineOf(test.from)}</p>
        </div>
        <InputFields
          test={test}
          values={values}
          onChange={(name, value) => {
            setValues((before) => ({ ...before, [name]: value }));
          }}
        />
        <p aria-label="Test result" className="text-note-muted tabular-nums">
          {endLineOf(test)}
        </p>
        <TestLog test={test} />
        {test.outputs.length > 0 && (
          <div className="flex flex-col gap-0.5">
            <p className="text-detail-muted">What was sent</p>
            <ul aria-label="What was sent" className="flex flex-col gap-0.5">
              {test.outputs.map((output) => (
                <li key={output.key} className="text-note">
                  <span className="font-mono text-note-muted">
                    {output.key}
                  </span>{" "}
                  {output.value}
                </li>
              ))}
            </ul>
          </div>
        )}
        {test.failure !== null && (
          <FailureBox failure={test.failure} script={test.script} />
        )}
        <div className="flex justify-end">
          <Button
            size="sm"
            disabled={starting}
            onClick={() => {
              onRunAgain(values);
            }}
          >
            Run again
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function StepTestButton({ flowId, stepId }: StepTestTarget) {
  const testStep = useTestStep();
  return (
    <Button
      size="xs"
      variant="outline"
      aria-label={`Test ${stepId}`}
      disabled={testStep.isPending}
      onClick={() => {
        testStep.mutate(
          { flowId, stepId, inputs: null },
          {
            onError: (error) => {
              notifyFailure(error, "STEP_TEST.NOT_STARTED");
            },
          },
        );
      }}
    >
      <FastForward aria-hidden="true" />
      Test
    </Button>
  );
}

export function StepTestPanel({
  flowId,
  stepId,
  className,
}: StepTestTarget & { className?: string }) {
  const { test } = useStepTest({ flowId, stepId });
  const testStep = useTestStep();
  if (test === null) {
    return null;
  }
  return (
    <div className={className}>
      <StepTestCard
        key={test.startedAt}
        test={test}
        starting={testStep.isPending}
        onRunAgain={(inputs) => {
          testStep.mutate(
            { flowId, stepId, inputs },
            {
              onError: (error) => {
                notifyFailure(error, "STEP_TEST.NOT_STARTED");
              },
            },
          );
        }}
      />
    </div>
  );
}
