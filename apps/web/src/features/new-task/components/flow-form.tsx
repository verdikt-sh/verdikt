import type { FlowDetail, FlowSummary, LaunchFrom } from "@repo/sdk";
import { useSearch } from "@tanstack/react-router";
import {
  type RefObject,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { type OfferedSkills, useSkills } from "~/api/skill.queries";
import { DraftLabels } from "~/components/app-shell/draft-labels";
import { ErrorLine } from "~/components/error-line";
import { FlowFields } from "~/components/flow-fields/flow-fields";
import { LaunchTextField } from "~/components/flow-fields/launch-text-field";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { FlowNotLoaded } from "~/features/new-task/components/flow-asks";
import type { ShownView } from "~/features/new-task/components/flow-pane-header";
import { FormRepository } from "~/features/new-task/components/form-repository";
import {
  type BackToList,
  FillHeader,
} from "~/features/new-task/components/launch-breadcrumb";
import { LaunchPane } from "~/features/new-task/components/launch-frame";
import { ModelNotOffered } from "~/features/new-task/components/model-not-offered";
import { NothingToFill } from "~/features/new-task/components/nothing-to-fill";
import { StepsPane } from "~/features/new-task/components/steps-pane";
import { useFlowStart } from "~/features/new-task/hooks/use-flow-start";
import { useHeldPress } from "~/features/new-task/hooks/use-held-press";
import type { LaunchedFlow } from "~/features/new-task/hooks/use-launched-flow";
import { useSingleEnter } from "~/features/new-task/hooks/use-single-enter";
import type { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import {
  branchGoneOf,
  flowMissingOf,
} from "~/features/new-task/lib/start-branch-problem";
import {
  useFlowFill,
  useFlowFillActions,
} from "~/features/new-task/stores/flow-fills";
import { useConfirm } from "~/hooks/use-confirm";
import {
  type FlowFill,
  type FormValues,
  initialValuesOf,
  unmetOf,
  refusedOf,
  offersSkills,
  waitsForSource,
} from "~/lib/flow-form";
import {
  hasLocalCopy,
  launchFromOf,
  launchProblemOf,
  LOCAL_COPY,
} from "~/lib/flow-launch-from";
import { launchTextErrorOf } from "~/lib/launch-ask";
import { messageOf } from "~/lib/messages";
import { flowSetLabels, takenKeys } from "~/lib/new-task-labels";
import { goneSkillsOf } from "~/lib/skill-picks";
import { startAskOf } from "~/lib/start-ask";
import type { NewTask } from "~/lib/task-cache";

const FIRST_CONTROL =
  "input:not([tabindex='-1']), textarea, [role=radio], button:not([tabindex='-1'])";

type FlowFormProps = {
  id: string;
  summary: FlowSummary | null;
  read: LaunchedFlow;
  from: LaunchFrom;
  onFrom: (from: LaunchFrom) => void;
  back: BackToList;
  shown: ShownView;
  starting: boolean;
  onLaunch: (start: NewTask) => void;
};

function repoProblemOf(
  flow: Pick<FlowSummary, "id" | "token">,
  { flows, home, repo }: ReturnType<typeof useTaskRepo>,
): string | null {
  if (home !== null) {
    return flows.flows.some(
      ({ level, token }) => level === "personal" && token === flow.token,
    )
      ? messageOf("FLOW_FORM.REPLACED", { flow: flow.token }).text
      : null;
  }
  const offered =
    flows.failed ||
    flows.loading ||
    flows.flows.some(({ id }) => id === flow.id);
  return offered || repo === null
    ? null
    : messageOf("FLOW_FORM.OTHER_REPO", { flow: flow.token, repo: repo.name })
        .text;
}

function firstControlIn(
  area: HTMLElement | null,
): HTMLElement | null | undefined {
  const first = area?.querySelector<HTMLElement>(FIRST_CONTROL);
  return (
    first
      ?.closest("[role=radiogroup]")
      ?.querySelector<HTMLElement>("[role=radio][aria-checked=true]") ?? first
  );
}

function putCaretAtEnd(field: HTMLElement | null | undefined): void {
  if (
    (field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement) &&
    field.selectionEnd !== null
  ) {
    field.setSelectionRange(field.value.length, field.value.length);
  }
}

function focusField(id: string): void {
  const field = document.getElementById(id);
  (field?.matches("input, textarea, button") === true
    ? field
    : firstControlIn(field)
  )?.focus();
  putCaretAtEnd(field);
  requestAnimationFrame(() => {
    field?.closest("[data-slot=field]")?.scrollIntoView({ block: "nearest" });
  });
}

function isUnreadable(id: string): boolean {
  const field = document.getElementById(id);
  return field instanceof HTMLInputElement && field.validity.badInput;
}

function useFirstFocus(
  { known, read }: { known: boolean; read: boolean },
  {
    fields,
    launch,
  }: {
    fields: RefObject<HTMLDivElement | null>;
    launch: RefObject<HTMLButtonElement | null>;
  },
): void {
  const focusFirst = useEffectEvent(() => {
    const first = firstControlIn(fields.current) ?? launch.current;
    first?.focus();
    putCaretAtEnd(first);
  });
  useLayoutEffect(() => {
    if (known) {
      focusFirst();
    }
  }, [known]);
  useLayoutEffect(() => {
    if (read && document.activeElement === document.body) {
      focusFirst();
    }
  }, [read]);
}

function shownFillOf(
  known: FlowDetail | FlowSummary,
  { text, values }: FlowFill,
): FlowFill {
  const source = "source" in known ? known.source : null;
  return {
    text,
    values: {
      ...initialValuesOf({ inputs: known.inputs, source }),
      ...values,
    },
  };
}

function wrongValuesOf(
  known: FlowDetail | FlowSummary,
  { values, skills }: Pick<FlowFill, "values"> & { skills: OfferedSkills },
): FormValues {
  const inputs =
    "source" in known
      ? known.inputs
      : known.inputs.filter((input) => !waitsForSource(input));
  return {
    ...unmetOf({ token: known.token, inputs }, values),
    ...refusedOf(inputs, values),
    ...goneSkillsOf(inputs, { values, skills }),
  };
}

function problemOf({
  flow,
  known,
  from,
  chosen,
}: {
  flow: FlowDetail | null;
  known: FlowDetail | FlowSummary | null;
  from: LaunchFrom;
  chosen: ReturnType<typeof useTaskRepo>;
}): string | null {
  if (known === null) {
    return null;
  }
  if (known.level === "personal") {
    const here = chosen.flows.flows.find(({ id }) => id === known.id);
    if (here !== undefined) {
      return here.problem;
    }
  }
  const own = flow === null ? known.problem : launchProblemOf(flow, from);
  return own ?? repoProblemOf(known, chosen);
}

function LaunchLabel({
  known,
  from,
}: {
  known: FlowDetail | FlowSummary | null;
  from: LaunchFrom;
}) {
  if (from !== "local" || known === null || !hasLocalCopy(known)) {
    return "Launch";
  }
  return (
    <span>
      Launch{" "}
      <span className="sr-only @2xl/launch:not-sr-only">from {LOCAL_COPY}</span>
    </span>
  );
}

function FormBody({
  form: { flow, known, chosen, kept, tried, unfinished },
  ids: { idOf, textId },
  skills,
  onEdited,
  onChange,
}: {
  form: {
    flow: FlowDetail | null;
    known: FlowDetail | FlowSummary;
    chosen: ReturnType<typeof useTaskRepo>;
    kept: FlowFill;
    tried: boolean;
    unfinished: readonly string[];
  };
  ids: { idOf: (input: string) => string; textId: string };
  skills: OfferedSkills;
  onEdited: () => void;
  onChange: (fill: FlowFill) => void;
}) {
  switch (known.launchAsk) {
    case "nothing": {
      return <NothingToFill token={known.token} />;
    }
    case "text": {
      const error = tried ? launchTextErrorOf(known.token, kept.text) : null;
      return (
        <LaunchTextField
          steps={flow?.steps ?? []}
          id={textId}
          value={kept.text}
          error={error ?? undefined}
          skills={skills}
          onChange={(text) => {
            onChange({ ...kept, text });
          }}
        />
      );
    }
    case "inputs": {
      const fill = shownFillOf(known, kept);
      const unread = Object.fromEntries(
        unfinished.map((name) => [
          name,
          messageOf("FLOW_FORM.UNREADABLE").text,
        ]),
      );
      return (
        <FlowFields
          flow={known}
          repo={chosen.repo}
          values={fill.values}
          errors={
            tried
              ? { ...wrongValuesOf(known, { ...fill, skills }), ...unread }
              : refusedOf(known.inputs, fill.values)
          }
          skills={skills}
          idOf={idOf}
          onEdited={onEdited}
          onChange={(input, value) => {
            onEdited();
            onChange({ ...kept, values: { ...kept.values, [input]: value } });
          }}
        />
      );
    }
  }
}

export function FlowForm({
  id,
  summary,
  read: { flow, loading: reading, failed },
  from: chosenFrom,
  onFrom,
  back,
  shown,
  starting,
  onLaunch,
}: FlowFormProps) {
  const known = flow ?? summary;
  const from = known === null ? chosenFrom : launchFromOf(known, chosenFrom);
  const { chosen, offered, loading, startOf } = useFlowStart(id);
  const skills = useSkills(
    offersSkills(known) ? (chosen.repo?.id ?? null) : null,
    startAskOf(chosen.repo),
  );
  const { repo } = useSearch({ from: "/_app/new-task" });
  const kept = useFlowFill(id);
  const { change } = useFlowFillActions();
  const [tried, setTried] = useState(false);
  const [unfinished, setUnfinished] = useState<readonly string[]>([]);
  const formId = useId();
  const idOf = (input: string): string => `${formId}-${input}`;
  const textId = `${formId}:text`;
  const fields = useRef<HTMLDivElement>(null);
  const launchButton = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useSingleEnter(form);
  useFirstFocus(
    { known: known !== null, read: flow !== null },
    { fields, launch: launchButton },
  );

  const gone = branchGoneOf(chosen.repo, chosen.flows);
  const problem = gone ?? problemOf({ flow, known, from, chosen });

  const unreadNames = (): string[] =>
    (known?.inputs ?? [])
      .map(({ name }) => name)
      .filter((name) => isUnreadable(idOf(name)));

  const forgetFinished = (): void => {
    const unread = unreadNames();
    setUnfinished((current) =>
      current.length === 0
        ? current
        : current.filter((name) => unread.includes(name)),
    );
  };

  const refuses = (given: FlowFill): boolean => {
    if (known === null) {
      return false;
    }
    setTried(true);
    const unread = unreadNames();
    setUnfinished(unread);
    const wrongValues = wrongValuesOf(known, {
      ...shownFillOf(known, given),
      skills,
    });
    const wrong =
      unread[0] ?? known.inputs.find(({ name }) => name in wrongValues)?.name;
    if (wrong !== undefined) {
      focusField(idOf(wrong));
      return true;
    }
    if (
      known.launchAsk === "text" &&
      launchTextErrorOf(known.token, given.text) !== null
    ) {
      focusField(textId);
      return true;
    }
    return false;
  };

  const launch = (given: FlowFill): void => {
    if (flow === null || refuses(given)) {
      return;
    }
    const start =
      problem === null && !starting
        ? startOf(flow, { from, fill: shownFillOf(flow, given) })
        : null;
    if (start !== null) {
      onLaunch(start);
    }
  };
  const { press, forget } = useHeldPress<FlowFill>(
    { on: repo, loading: reading || loading || chosen.flows.loading },
    launch,
  );
  const attempt = (): void => {
    if (refuses(kept)) {
      forget();
    } else {
      press(kept);
    }
  };
  useConfirm(attempt, true);

  return (
    <>
      <form
        ref={form}
        aria-label={known === null ? "Your inputs" : `Inputs of ${known.token}`}
        className="grid min-h-0 min-w-0"
        onSubmit={(event) => {
          event.preventDefault();
          attempt();
        }}
      >
        <LaunchPane
          label="Your inputs"
          header={<FillHeader title="Your inputs" back={back} />}
          footer={
            <>
              <FormRepository chosen={chosen} />
              <Button
                ref={launchButton}
                type="submit"
                size="sm"
                disabled={problem !== null || (flow === null && !reading)}
                aria-disabled={starting ? true : undefined}
              >
                <LaunchLabel known={known} from={from} />
                <ShortcutHint
                  id="confirm"
                  tone="on-primary"
                  className="ml-0.5 hidden @2xl/launch:inline-flex"
                />
              </Button>
            </>
          }
        >
          {flow === null && !reading ? (
            <FlowNotLoaded
              text={gone ?? flowMissingOf({ flowId: id, failed }, chosen.home)}
            />
          ) : (
            <div className="flex min-h-full flex-col gap-4 p-4 pt-2">
              {problem !== null && (
                <ErrorLine id="flow-launch-problem" text={problem} />
              )}
              {!offered && <ModelNotOffered />}
              {known !== null && (
                <>
                  <div ref={fields} className="contents">
                    <FormBody
                      form={{ flow, known, chosen, kept, tried, unfinished }}
                      ids={{ idOf, textId }}
                      skills={skills}
                      onEdited={forgetFinished}
                      onChange={(fill) => {
                        change(id, fill);
                      }}
                    />
                  </div>
                  <DraftLabels
                    draft={id}
                    fromFlow={flowSetLabels(
                      known,
                      shownFillOf(known, kept).values,
                    )}
                    taken={takenKeys(known)}
                  />
                </>
              )}
            </div>
          )}
        </LaunchPane>
      </form>
      {known !== null && (
        <StepsPane
          known={known}
          flow={flow}
          from={from}
          onFrom={onFrom}
          shown={shown}
        />
      )}
    </>
  );
}
