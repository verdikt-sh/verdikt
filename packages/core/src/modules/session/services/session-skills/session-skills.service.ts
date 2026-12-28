import { Injectable } from "@nestjs/common";
import { inTime } from "@repo/core/libs/async/in-time";
import type {
  AgentSkill,
  AgentSkills,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

const LISTING_WAIT_MS = 3000;

const FLOW_SIGN = "/";

const CALL = /^\/([^\s/]+)(?=\s|$)/u;

export interface SkillShelfOfSession {
  skills: AgentSkills | null;
  folder: () => Promise<string | null>;
}

@Injectable()
export class SessionSkillsService {
  private readonly logger: LoggerPort;

  public constructor(logging: LoggingService) {
    this.logger = logging.child({ context: "session-skills" });
  }

  public async promptFor(
    prompt: string | null,
    shelf: SkillShelfOfSession,
  ): Promise<string | null> {
    const name = CALL.exec(prompt ?? "")?.[1] ?? null;
    const sign = shelf.skills?.sign ?? FLOW_SIGN;
    if (prompt === null || name === null || sign === FLOW_SIGN) {
      return prompt;
    }
    const [called] = await this.called([name], shelf);
    return called === undefined
      ? prompt
      : `${sign}${prompt.slice(FLOW_SIGN.length)}`;
  }

  public async called(
    names: readonly string[],
    { skills, folder }: SkillShelfOfSession,
  ): Promise<readonly AgentSkill[]> {
    const source = skills?.source ?? null;
    if (names.length === 0 || source?.from !== "agent") {
      return [];
    }
    try {
      const place = await folder();
      const listed =
        place === null
          ? null
          : await inTime(source.list(place), LISTING_WAIT_MS);
      return listed?.filter(({ name }) => names.includes(name)) ?? [];
    } catch (error) {
      this.logger.warn("the skills of a session could not be listed", {
        err: error,
      });
      return [];
    }
  }
}
