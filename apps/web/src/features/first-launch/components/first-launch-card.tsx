import { Link } from "@tanstack/react-router";
import { Check, LoaderCircle, X } from "lucide-react";

import type { LookedUpAgent } from "~/api/agent.queries";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { InstallCommand } from "~/features/first-launch/components/install-command";
import { MESSAGES, messageOf } from "~/lib/messages";

type Outcome = "found" | "looking" | "missing";

type FirstLaunchCardProps = {
  agents: readonly LookedUpAgent[];
  onCheckAgain: () => void;
  onCopied: () => void;
  onEnter: () => void;
};

type StatusRowProps = {
  mark: React.ReactNode;
  title: string;
  detail: React.ReactNode;
};

function StatusRow({ mark, title, detail }: StatusRowProps) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="flex size-5 shrink-0 items-center justify-center">
        {mark}
      </span>
      <div className="min-w-0 flex-1">
        <div role="status" className="text-item-title">
          {title}
        </div>
        <div className="mt-0.5 truncate text-item-detail-muted">{detail}</div>
      </div>
    </div>
  );
}

function outcomeOf(agents: readonly LookedUpAgent[]): Outcome {
  if (agents.some(({ lookup }) => lookup.status === "found")) {
    return "found";
  }
  return agents.length > 0 &&
    agents.every(({ lookup }) => lookup.status === "missing")
    ? "missing"
    : "looking";
}

function LookingRow() {
  const { text, detail } = MESSAGES["AGENTS.LOOKING"];
  return (
    <StatusRow
      mark={
        <LoaderCircle
          aria-hidden="true"
          className="size-4 animate-spin text-muted-foreground motion-reduce:animate-pulse!"
        />
      }
      title={text}
      detail={detail}
    />
  );
}

function FoundRow({ agent, lookup }: LookedUpAgent) {
  if (lookup.status !== "found") {
    return null;
  }
  const { path, version } = lookup.installation;
  return (
    <StatusRow
      mark={
        <span className="flex size-4.5 items-center justify-center rounded-full bg-success text-background">
          <Check aria-hidden="true" className="size-3" strokeWidth={3} />
        </span>
      }
      title={version === null ? agent.label : `${agent.label} ${version}`}
      detail={<span className="font-mono text-command">{path}</span>}
    />
  );
}

function MissingRow({
  agent: { label, command, installCommand },
  onCopied,
}: Pick<LookedUpAgent, "agent"> & Pick<FirstLaunchCardProps, "onCopied">) {
  const { text, detail } = messageOf("AGENTS.NOT_INSTALLED", {
    agent: label,
    command,
  });
  return (
    <div>
      <StatusRow
        mark={
          <span className="flex size-4.5 items-center justify-center rounded-full bg-destructive/15 text-destructive">
            <X aria-hidden="true" className="size-3" strokeWidth={3} />
          </span>
        }
        title={text}
        detail={detail}
      />
      <div className="px-4 pb-3">
        <p className="mb-2 text-item-detail-muted">
          Install it in a terminal, then sign in by running{" "}
          <code className="font-mono text-command text-foreground">
            {command}
          </code>{" "}
          once.
        </p>
        <InstallCommand
          agent={label}
          command={installCommand}
          onCopied={onCopied}
        />
      </div>
    </div>
  );
}

function Exits({
  outcome,
  onCheckAgain,
  onEnter,
}: Pick<FirstLaunchCardProps, "onCheckAgain" | "onEnter"> & {
  outcome: Outcome;
}) {
  switch (outcome) {
    case "found": {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="sm" asChild>
              <Link to="/" onClick={onEnter}>
                Open Verdikt
                <ShortcutHint id="confirm" tone="on-primary" className="ml-1" />
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            <span>Open Verdikt</span>
            <ShortcutHint id="confirm" />
          </TooltipContent>
        </Tooltip>
      );
    }
    case "looking": {
      return (
        <>
          <Button size="sm" disabled>
            Check again
          </Button>
          <Button size="sm" variant="ghost" disabled>
            Continue without agents
          </Button>
        </>
      );
    }
    case "missing": {
      return (
        <>
          <Button size="sm" onClick={onCheckAgain}>
            Check again
          </Button>
          <Button size="sm" variant="ghost" asChild>
            <Link to="/" onClick={onEnter}>
              Continue without agents
            </Link>
          </Button>
        </>
      );
    }
  }
}

export function FirstLaunchCard({
  agents,
  onCheckAgain,
  onCopied,
  onEnter,
}: FirstLaunchCardProps) {
  const outcome = outcomeOf(agents);
  return (
    <>
      <Card size="list" edge="border">
        {outcome === "looking" && <LookingRow />}
        {outcome === "found" &&
          agents.map((agent) => <FoundRow key={agent.agent.id} {...agent} />)}
        {outcome === "missing" &&
          agents.map(({ agent }) => (
            <MissingRow key={agent.id} agent={agent} onCopied={onCopied} />
          ))}
      </Card>
      <div className="mt-5 flex items-center gap-2">
        <Exits
          outcome={outcome}
          onCheckAgain={onCheckAgain}
          onEnter={onEnter}
        />
      </div>
      {outcome === "missing" && (
        <p className="mt-3 text-note-muted">
          Without a coding agent you can still read and comment on documents.
        </p>
      )}
    </>
  );
}
