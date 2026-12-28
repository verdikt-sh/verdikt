import type {
  SecretFound,
  StartCheck,
  StartSecret,
  StartSignIn,
} from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { useRef } from "react";

import {
  type FocusTarget,
  ScriptQuestionDialog,
} from "~/components/script-question-dialog";
import { StartAsks } from "~/components/start-asks";
import {
  focusSecret,
  StartSecretFields,
} from "~/components/start-secret-fields";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { useSecretEntry } from "~/hooks/use-secret-entry";
import { useSettledPresses } from "~/hooks/use-settled-presses";
import {
  flowTrustTitleOf,
  SCRIPTS,
  TOOLS,
  whyFlowAsked,
} from "~/lib/flow-trust-text";
import { formatCount, formatCounted } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";
import {
  lackingSecretsOf,
  preparesWorktree,
  toolsAskedOf,
  toolsByThemselvesOf,
  unsignedServersOf,
} from "~/lib/start-check";

type About = "start" | "test" | "trust" | "automation";

const GO_VERBS = {
  start: "start",
  test: "run",
  automation: "save",
} as const satisfies Record<Exclude<About, "trust">, string>;

type FlowScriptsTrustDialogProps = {
  check: StartCheck;
  about?: About;
  changedMeanwhile?: boolean;
  onTrust: () => void;
  onStartWithoutTools?: () => void;
  onAskForTools?: () => void;
  onCancel: () => void;
  onSignIn: (server: string) => void;
  signingIn: string | null;
  focusWithoutOpener?: FocusTarget | undefined;
};

const SECRET_CHIPS = {
  device: { label: THIS_DEVICE.device, variant: "yours", add: false },
  shell: { label: "shell", variant: "tag", add: false },
  "env-file": { label: ".env", variant: "tag", add: false },
  limited: { label: "other flows only", variant: "caution", add: true },
  missing: { label: "missing", variant: "destructive", add: true },
  unreadable: { label: "unreadable", variant: "destructive", add: true },
} as const satisfies Record<
  SecretFound,
  {
    label: string;
    variant: "yours" | "tag" | "caution" | "destructive";
    add: boolean;
  }
>;

type MissingOf = {
  agents: StartCheck["missingAgents"];
  commands: readonly string[];
};

function flowLabel(flow: string | null): string {
  return flow === null ? "This flow" : `/${flow}`;
}

function isLacking({ missing, missingAgents }: StartCheck): boolean {
  return missing.length + missingAgents.length > 0;
}

function readsNoSecret(check: StartCheck): boolean {
  return lackingSecretsOf(check).some(({ found }) => found === "unreadable");
}

function toolsTitleOf(
  { scripts, tools }: { scripts: number; tools: number },
  about: About,
): string {
  if (about === "trust" && scripts > 0) {
    return `Trust ${formatCounted(scripts, SCRIPTS)} and ${formatCounted(tools, TOOLS)}?`;
  }
  return scripts === 0
    ? `Trust ${formatCounted(tools, TOOLS)} of this branch?`
    : `Run ${formatCounted(scripts, SCRIPTS)} and trust ${formatCounted(tools, TOOLS)}?`;
}

function whyToolsAsked(tools: number, branch: string | null): string {
  const where = branch === null ? "" : ` on ${branch}`;
  return tools === 1
    ? `It is new or changed${where} since you last trusted it.`
    : `They are new or changed${where} since you last trusted them.`;
}

function titleOf(check: StartCheck, about: About): string {
  const { flow, refused, missing, missingAgents, questions } = check;
  if (refused !== null) {
    return MESSAGES["FLOW_START.REFUSED"].text;
  }
  if (missingAgents.length > 0) {
    const who = flow === null ? "This session" : flowLabel(flow);
    return missingAgents.length === 1
      ? `${who} needs an agent that is not installed`
      : `${who} needs agents that are not installed`;
  }
  if (missing.length > 0) {
    return missing.length === 1
      ? "This flow requires a command Verdikt cannot find"
      : "This flow requires commands Verdikt cannot find";
  }
  if (lackingSecretsOf(check).length > 0) {
    const lacking = lackingSecretsOf(check).length;
    return lacking === 1
      ? `${flowLabel(flow)} needs a secret`
      : `${flowLabel(flow)} needs ${formatCount(lacking)} secrets`;
  }
  const unsigned = unsignedServersOf(check).length;
  if (unsigned > 0) {
    return unsigned === 1
      ? `${flowLabel(flow)} needs you to sign in to a server`
      : `${flowLabel(flow)} needs you to sign in to ${formatCount(unsigned)} servers`;
  }
  if (about === "test") {
    return MESSAGES["FLOW_START.TEST_QUESTION"].text;
  }
  if (check.flowTrusts.length > 0) {
    return flowTrustTitleOf(check.flowTrusts, {
      scripts: questions.length,
      tools: toolsByThemselvesOf(check).length,
    });
  }
  const tools = toolsAskedOf(check).length;
  if (tools > 0) {
    return toolsTitleOf({ scripts: questions.length, tools }, about);
  }
  const owner = questions.some(preparesWorktree) ? "task" : "flow";
  if (about === "trust") {
    return questions.length === 1
      ? `Trust the script of this ${owner}?`
      : `Trust the ${formatCount(questions.length)} scripts of this ${owner}?`;
  }
  return questions.length === 1
    ? `Run the script of this ${owner}?`
    : `Run the ${formatCount(questions.length)} scripts of this ${owner}?`;
}

function whyFlowsAsked({ flowTrusts, questions }: StartCheck): string {
  const [first] = flowTrusts;
  const why =
    flowTrusts.length === 1 && first !== undefined
      ? whyFlowAsked(first)
      : "Each flow has a trust-tools line.";
  return questions.length === 0
    ? why
    : `${why} ${MESSAGES["FLOW_START.QUESTION"].text}`;
}

function descriptionOf(check: StartCheck, about: About): string {
  if (check.refused !== null) {
    return MESSAGES["FLOW_START.REFUSED"].detail;
  }
  if (check.missingAgents.length > 0 && check.missing.length === 0) {
    return MESSAGES["FLOW_START.AGENT_MISSING"].detail;
  }
  if (check.missing.length > 0) {
    return MESSAGES["FLOW_START.MISSING"].detail;
  }
  if (lackingSecretsOf(check).length > 0) {
    return readsNoSecret(check)
      ? MESSAGES["FLOW_START.SECRETS"].detail
      : MESSAGES["SECRET.ASKED"].text;
  }
  if (unsignedServersOf(check).length > 0) {
    return MESSAGES["FLOW_START.SIGN_IN"].detail;
  }
  if (check.flowTrusts.length > 0) {
    return whyFlowsAsked(check);
  }
  const tools = toolsAskedOf(check).length;
  if (tools > 0 && check.questions.length === 0) {
    return whyToolsAsked(tools, check.tools?.branch ?? null);
  }
  return about === "test"
    ? MESSAGES["FLOW_START.TEST_QUESTION"].detail
    : MESSAGES["FLOW_START.QUESTION"].text;
}

function SecretRows({
  secrets,
  onAdd,
}: {
  secrets: StartSecret[];
  onAdd: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Card size="list" role="list" aria-label="Secrets of this flow">
        {secrets.map(({ name, found }) => (
          <div
            role="listitem"
            key={name}
            className="flex min-h-11 items-center gap-3 px-4 py-2"
          >
            <span className="min-w-0 flex-1 truncate font-mono text-row">
              {name}
            </span>
            <Badge variant={SECRET_CHIPS[found].variant}>
              {SECRET_CHIPS[found].label}
            </Badge>
            {SECRET_CHIPS[found].add ? (
              <Button size="sm" variant="ghost" asChild>
                <Link
                  to="/settings/secrets"
                  aria-label={`Add ${name}`}
                  onClick={onAdd}
                >
                  Add
                </Link>
              </Button>
            ) : null}
          </div>
        ))}
      </Card>
      <p className="text-note-muted">
        Looked up on {THIS_DEVICE.device}, then in your shell.
      </p>
    </div>
  );
}

function hostOf(url: string): string {
  return URL.canParse(url) ? new URL(url).host : url;
}

function SignInRows({
  signIns,
  signingIn,
  onSignIn,
}: {
  signIns: StartSignIn[];
  signingIn: string | null;
  onSignIn: (server: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Card size="list" role="list" aria-label="MCP servers of this flow">
        {signIns.map(({ server, url, signedIn }) => (
          <div
            role="listitem"
            key={server}
            className="flex min-h-11 items-center gap-3 px-4 py-2"
          >
            <span className="min-w-0 flex-1 truncate font-mono text-row">
              {server}
              <span className="ml-2 text-note-muted">{hostOf(url)}</span>
            </span>
            {signedIn ? (
              <Badge variant="yours">signed in</Badge>
            ) : (
              <Badge variant="destructive">not signed in</Badge>
            )}
            {signedIn ? null : (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Sign in to ${server}`}
                disabled={signingIn !== null}
                onClick={() => {
                  onSignIn(server);
                }}
              >
                {signingIn === server ? "Waiting…" : "Sign in"}
              </Button>
            )}
          </div>
        ))}
      </Card>
      <p className="text-note-muted">
        The sign-in stays on {THIS_DEVICE.device}; no step gets it.
      </p>
    </div>
  );
}

function SettledPresses() {
  useSettledPresses();
  return null;
}

function MissingAgents({ agents }: Pick<MissingOf, "agents">) {
  return (
    <ul aria-label="Missing agents" className="flex flex-col gap-2">
      {agents.map(({ id, label, installCommand }) => (
        <li key={id}>
          <span className="text-item-title">{label}</span>
          {installCommand !== null && (
            <span
              title={installCommand}
              className="block truncate font-mono text-command"
            >
              {installCommand}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function MissingCommands({ commands }: { commands: readonly string[] }) {
  return (
    <ul aria-label="Missing commands" className="flex flex-col gap-1">
      {commands.map((command) => (
        <li key={command} className="font-mono text-command">
          {command}
        </li>
      ))}
    </ul>
  );
}

function MissingRows({ agents, commands }: MissingOf) {
  return (
    <>
      {agents.length > 0 && <MissingAgents agents={agents} />}
      {commands.length > 0 && <MissingCommands commands={commands} />}
    </>
  );
}

function goLabelOf({
  secrets,
  questions,
  about,
}: {
  secrets: number;
  questions: number;
  about: About;
}): string {
  if (about === "trust") {
    return "Trust";
  }
  const verb = GO_VERBS[about];
  if (secrets === 0) {
    return `Trust and ${verb}`;
  }
  return questions === 0 ? `Save and ${verb}` : `Save, trust and ${verb}`;
}

function withoutLabelOf(check: StartCheck, saves: boolean): string | null {
  if (toolsAskedOf(check).length === 0 || check.tools?.canLeaveOut !== true) {
    return null;
  }
  const scripts = check.questions.length;
  if (scripts === 0) {
    const them = toolsAskedOf(check).length === 1 ? "it" : "them";
    return saves ? `Save and start without ${them}` : `Start without ${them}`;
  }
  const only = scripts === 1 ? "only the script" : "only the scripts";
  return saves ? `Save, trust ${only}` : `Trust ${only}`;
}

export function FlowScriptsTrustDialog({
  check,
  about = "start",
  changedMeanwhile = false,
  onTrust,
  onStartWithoutTools,
  onAskForTools,
  onCancel,
  onSignIn,
  signingIn,
  focusWithoutOpener,
}: FlowScriptsTrustDialogProps) {
  const first = useRef<HTMLInputElement>(null);
  const lacking = lackingSecretsOf(check);
  const closed =
    check.refused !== null || isLacking(check) || readsNoSecret(check);
  const asked = closed ? [] : lacking;
  const entry = useSecretEntry(asked);
  const unsigned = unsignedServersOf(check).length > 0;
  const blocked = closed || (unsigned && asked.length === 0);
  const tools = blocked ? [] : toolsAskedOf(check);
  const savedThen = (start: () => void) => (): void => {
    if (entry.saving) {
      return;
    }
    if (asked.length === 0) {
      start();
      return;
    }
    void entry.save().then((refused) => {
      if (refused === null) {
        start();
      } else {
        focusSecret(refused);
      }
    });
  };
  const trusting = blocked ? 0 : check.flowTrusts.length;
  const without = withoutLabelOf(check, asked.length > 0);
  const other = (): { label: string; onClick: () => void } | undefined => {
    if (trusting > 0) {
      return onAskForTools === undefined
        ? undefined
        : {
            label: `Ask me for ${trusting === 1 ? "its" : "their"} tools`,
            onClick: onAskForTools,
          };
    }
    return blocked || without === null || onStartWithoutTools === undefined
      ? undefined
      : { label: without, onClick: savedThen(onStartWithoutTools) };
  };
  return (
    <ScriptQuestionDialog
      title={titleOf(check, about)}
      description={descriptionOf(check, about)}
      safe={{
        label: about === "test" ? "Don't run" : "Cancel",
        onClick: onCancel,
      }}
      trust={
        blocked
          ? null
          : {
              label: goLabelOf({
                secrets: asked.length,
                questions: check.questions.length + tools.length + trusting,
                about,
              }),
              onClick: savedThen(onTrust),
            }
      }
      other={other()}
      initialFocus={first}
      focusWithoutOpener={focusWithoutOpener}
    >
      {tools.length + trusting > 0 && (
        <SettledPresses key={trusting > 0 ? "flow" : "tools"} />
      )}
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5">
        {check.refused !== null ? (
          <p className="font-mono text-command">{check.refused}</p>
        ) : isLacking(check) ? (
          <MissingRows agents={check.missingAgents} commands={check.missing} />
        ) : closed ? (
          <SecretRows secrets={check.secrets} onAdd={onCancel} />
        ) : asked.length > 0 ? (
          <>
            <StartSecretFields secrets={asked} entry={entry} first={first} />
            <StartAsks check={check} changedMeanwhile={changedMeanwhile} />
          </>
        ) : unsigned ? (
          <SignInRows
            signIns={check.signIns}
            signingIn={signingIn}
            onSignIn={onSignIn}
          />
        ) : (
          <StartAsks check={check} changedMeanwhile={changedMeanwhile} />
        )}
      </div>
    </ScriptQuestionDialog>
  );
}
