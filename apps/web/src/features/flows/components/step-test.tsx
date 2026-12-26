import type {
  StepTest,
  StepTestFailure,
  StepTestFrom,
  StepTestPrepared,
  StepTestTarget,
} from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { FastForward, X } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { ErrorLine } from "~/components/error-line";
import { FlowScriptsTrustDialog } from "~/components/flow-scripts-trust-dialog";
import { LongText } from "~/components/long-text";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { VirtualList } from "~/components/virtual-list";
import { useStepTestRun } from "~/features/flows/hooks/use-step-test-run";
import { useClose } from "~/hooks/use-close";
import { useSelectedRows } from "~/hooks/use-selected-rows";
import { cn } from "~/lib/cn";
import { formatDayTime } from "~/lib/date-format";
import { formatSeconds } from "~/lib/format";
import { type Message, messageOf, MESSAGES } from "~/lib/messages";

type Given = Pick<StepTestPrepared, "inputs" | "argument">;

type ShownFailure = Exclude<StepTestFailure, { kind: "untrusted" | "changed" }>;

const BEFORE_FIRST_RUN =
  "Runs the script for real, with the input of the last run or an example. You can change the input after.";

type LogLine = StepTest["log"]["lines"][number];

const LINE_HEIGHT = 16;

const CHARACTERS_PER_LINE = 90;

const STATUSES = {
  running: { label: "Running", variant: "caution" },
  passed: { label: "Passed", variant: "yours" },
  failed: { label: "Failed", variant: "change" },
  "needs-you": { label: "Needs you", variant: "caution" },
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

function FailureBox({ failure }: { failure: ShownFailure }) {
  const message: Message =
    failure.kind === "worktree"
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

function lineKey(line: LogLine): string {
  return String(line.n);
}

function lineHeight(line: LogLine): number {
  return Math.ceil(line.text.length / CHARACTERS_PER_LINE || 1) * LINE_HEIGHT;
}

function TestLog({ test }: { test: StepTest }) {
  const [log, setLog] = useState<HTMLElement | null>(null);
  const selected = useSelectedRows(log, {
    rows: test.log.lines,
    rowKey: lineKey,
  });
  if (test.log.lines.length === 0 && test.status !== "running") {
    return null;
  }
  return (
    <div
      ref={setLog}
      role="log"
      aria-label={`${test.stepId} test log`}
      className="max-h-64 overflow-auto rounded-md bg-code py-2 font-mono text-detail"
    >
      {test.log.dropped > 0 && (
        <div className="px-3 text-muted-foreground">
          {`… ${String(test.log.dropped)} earlier lines`}
        </div>
      )}
      <VirtualList
        measured
        scrollParent={log}
        rows={test.log.lines}
        rowKey={lineKey}
        rowHeight={lineHeight}
        keepMounted={selected}
        keepVisible={null}
        renderRow={(line) => (
          <div
            className={cn(
              "px-3 whitespace-pre-wrap",
              line.stream === "err" &&
                test.status === "failed" &&
                "text-destructive",
            )}
          >
            {line.text || " "}
          </div>
        )}
      />
    </div>
  );
}

function InputFields({
  given: { inputs, argument },
  values,
  onChange,
}: {
  given: Given;
  values: Record<string, string>;
  onChange: (name: string, value: string) => void;
}) {
  const id = useId();
  if (inputs.length === 0) {
    return (
      <p className="text-note-muted">
        {argument === ""
          ? "This flow takes no input."
          : `Argument: ${argument}`}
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
      {inputs.map((input) => (
        <Field key={input.name} orientation="horizontal">
          <FieldLabel htmlFor={`${id}-${input.name}`} className="w-28 shrink-0">
            <span className="truncate font-mono text-note-muted">
              {input.name}
            </span>
          </FieldLabel>
          <Input
            id={`${id}-${input.name}`}
            type={input.secret ? "password" : "text"}
            value={values[input.name] ?? input.value}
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

function TestResult({ test }: { test: StepTest }) {
  const { failure } = test;
  return (
    <>
      <p aria-label="Test result" className="text-note-muted tabular-nums">
        {endLineOf(test)}
      </p>
      <TestLog test={test} />
      {test.outputs.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <p className="text-detail-muted">What was sent</p>
          <ul aria-label="What was sent" className="flex flex-col gap-0.5">
            {test.outputs.map((output) => (
              <li key={`${test.startedAt}:${output.key}`} className="text-note">
                <LongText lines={6}>
                  <span className="font-mono text-note-muted">
                    {output.key}
                  </span>{" "}
                  {output.value}
                </LongText>
              </li>
            ))}
          </ul>
        </div>
      )}
      {failure !== null &&
        failure.kind !== "untrusted" &&
        failure.kind !== "changed" && <FailureBox failure={failure} />}
    </>
  );
}

function ReviewBox({
  script,
  starting,
  button,
  onReview,
}: {
  script: string;
  starting: boolean;
  button: RefObject<HTMLButtonElement | null>;
  onReview: () => void;
}) {
  return (
    <Card size="tile" tone="code">
      <p className="text-item font-medium">
        <span className="font-mono">{`./${script}`}</span> is not approved yet
      </p>
      <Button
        ref={button}
        size="xs"
        variant="outline"
        className="self-start"
        aria-disabled={starting ? true : undefined}
        onClick={onReview}
      >
        Review and run
      </Button>
    </Card>
  );
}

function StatusBadge({ status }: { status: keyof typeof STATUSES }) {
  const { label, variant } = STATUSES[status];
  return (
    <Badge
      variant={variant}
      data-tone={status === "failed" ? "destructive" : undefined}
    >
      {label}
    </Badge>
  );
}

function testButtonIdOf(stepId: string): string {
  return `test-step-${stepId}`;
}

export function StepTestButton({
  stepId,
  open,
  onToggle,
}: {
  stepId: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      id={testButtonIdOf(stepId)}
      size="xs"
      variant="outline"
      aria-label={`Test ${stepId}`}
      aria-expanded={open}
      onClick={onToggle}
    >
      <FastForward aria-hidden="true" />
      Test
    </Button>
  );
}

function SourceLine({
  given,
  runButton,
}: {
  given: Pick<StepTestPrepared, "from"> | null;
  runButton: ReactNode;
}) {
  if (given !== null) {
    return <p className="text-note-muted">{fromLineOf(given.from)}</p>;
  }
  return (
    <div className="flex items-end justify-between gap-4">
      <p className="text-note-muted">{BEFORE_FIRST_RUN}</p>
      {runButton}
    </div>
  );
}

export function StepTestPanel({
  flowId,
  stepId,
  onClose,
  className,
}: StepTestTarget & { onClose: () => void; className?: string }) {
  const {
    test,
    prepared,
    notPrepared,
    needsYou,
    starting,
    asked,
    run,
    trust,
    cancel,
  } = useStepTestRun({ flowId, stepId });
  const [values, setValues] = useState<Record<string, string>>({});
  const close = (): void => {
    onClose();
    document.getElementById(testButtonIdOf(stepId))?.focus();
  };
  useClose(
    (event) => {
      event.preventDefault();
      close();
    },
    { layer: true },
  );
  const review = useRef<HTMLButtonElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!needsYou && document.activeElement === document.body) {
      again.current?.focus();
    }
  }, [needsYou]);
  const read = test ?? prepared;
  const given = test === null && !needsYou ? null : read;
  const start = (): void => {
    run({
      ...Object.fromEntries(
        (read?.inputs ?? []).map(({ name, value }) => [name, value]),
      ),
      ...values,
    });
  };
  const runButton = (
    <Button
      ref={again}
      size="sm"
      disabled={read === null && !notPrepared}
      aria-disabled={starting ? true : undefined}
      onClick={start}
    >
      {test === null ? "Run test" : "Run again"}
    </Button>
  );
  const status = needsYou ? "needs-you" : (test?.status ?? null);
  return (
    <div className={className}>
      <Card role="region" aria-label={`Test ${stepId}`}>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 truncate text-item font-medium">
                Test <span className="font-mono">{stepId}</span>
              </p>
              {status !== null && <StatusBadge status={status} />}
              <Button
                variant="ghost-muted"
                size="icon-xs"
                aria-label="Close the test"
                onClick={close}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
            <SourceLine given={given} runButton={runButton} />
          </div>
          {given !== null && (
            <InputFields
              given={given}
              values={values}
              onChange={(name, value) => {
                setValues((before) => ({ ...before, [name]: value }));
              }}
            />
          )}
          {read === null && notPrepared && (
            <ErrorLine
              id="step-test-not-prepared"
              text={MESSAGES["STEP_TEST.NOT_STARTED"].text}
            />
          )}
          {needsYou && read !== null ? (
            <ReviewBox
              script={read.script}
              starting={starting}
              button={review}
              onReview={start}
            />
          ) : (
            test !== null && <TestResult test={test} />
          )}
          {!needsYou && given !== null && (
            <div className="flex justify-end">{runButton}</div>
          )}
        </CardContent>
      </Card>
      {asked !== null && (
        <FlowScriptsTrustDialog
          check={asked}
          about="test"
          onTrust={trust}
          onCancel={cancel}
          signingIn={null}
          onSignIn={cancel}
          focusWithoutOpener={review}
        />
      )}
    </div>
  );
}
