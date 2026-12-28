import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import type {
  AgentEvent,
  AgentSessions,
  HookFacts,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  SkillCallDomainService,
  type StepPrompt,
} from "@repo/core/modules/session/domain/services/skill-call/skill-call.domain-service";
import { SessionSkillCalledEvent } from "@repo/core/modules/session/domain/session/session-skill-called.event";
import { SessionSkillsService } from "@repo/core/modules/session/services/session-skills/session-skills.service";

interface CallingStart {
  taskId: string;
  stepIndex: number | null;
  stepPrompt: StepPrompt;
  model: string | null;
  effort: string | null;
  conversationId: string | null;
  agent: Pick<AgentSessions, "skills"> | null;
  folder: () => Promise<string | null>;
}

export interface HeardReport {
  sessionId: string;
  start: CallingStart;
  read: { event: AgentEvent; facts: HookFacts };
  at: Date;
}

type Calling = Omit<SessionSkillCalledEvent["props"], "skill" | "level">;

@Injectable()
export class SessionSkillCallService {
  public constructor(
    private readonly calls: SkillCallDomainService,
    private readonly skills: SessionSkillsService,
    private readonly events: EventBus,
  ) {}

  public heard({
    sessionId,
    start,
    read: { event, facts },
    at,
  }: HeardReport): Pick<CallingStart, "model" | "stepPrompt"> {
    const model =
      (event === "model-switched" ? facts.switchedModel : null) ?? start.model;
    const { promptId, skillCall, typedSkills } = facts;
    const heard = { event, promptId, step: start.stepPrompt };
    const call = this.calls.callOf({ ...heard, skillCall });
    const calling: Calling = {
      taskId: start.taskId,
      sessionId,
      conversationId: facts.conversationId ?? start.conversationId,
      caller: call?.caller ?? (start.stepPrompt.pending ? "flow" : "person"),
      stepIndex: start.stepIndex,
      model,
      effort: facts.effortLevel ?? start.effort,
      at,
    };
    if (call !== null) {
      this.events.publish(
        new SessionSkillCalledEvent({
          ...calling,
          skill: call.skill,
          level: null,
        }),
      );
    }
    if (event === "prompt-submitted" && typedSkills.length > 0) {
      void this.typed(typedSkills, { start, calling });
    }
    return { model, stepPrompt: this.calls.stepPromptAfter(heard) };
  }

  private async typed(
    names: readonly string[],
    { start, calling }: { start: CallingStart; calling: Calling },
  ): Promise<void> {
    const called = await this.skills.called(names, {
      skills: start.agent?.skills ?? null,
      folder: start.folder,
    });
    this.events.publishAll(
      called.map(
        ({ name, level }) =>
          new SessionSkillCalledEvent({ ...calling, skill: name, level }),
      ),
    );
  }
}
