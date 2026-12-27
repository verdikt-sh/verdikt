import { Injectable } from "@nestjs/common";
import {
  VersionedStream,
  type VersionedChangesOptions,
} from "@repo/core/libs/async/versioned-stream";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  OWN_ACCOUNT_ID,
  PERSONAL_SPACE_ID,
} from "@repo/core/modules/agent-account/domain/agent-account.catalog";
import type {
  AddAgentAccountInput,
  AddedAgentAccount,
  AgentAccountInput,
  AgentAccountOverview,
  AgentAccountOverviewSnapshot,
  ChangeSpaceAccountInput,
  ChooseSessionAccountInput,
  EnterSignInCodeInput,
  SignInChange,
  SpaceChangeFacts,
  SpaceChangeInput,
} from "@repo/core/modules/agent-account/domain/agent-account.types";

const ONE_ACCOUNT: AgentAccountOverview = {
  accounts: [
    {
      id: OWN_ACCOUNT_ID,
      provider: "claude",
      own: true,
      email: null,
      plan: null,
      state: "unknown",
      signingIn: false,
    },
  ],
  spaces: [
    {
      spaceId: PERSONAL_SPACE_ID,
      provider: "claude",
      accountId: OWN_ACCOUNT_ID,
    },
  ],
  sessions: [],
};

export interface WatchOptions {
  signal?: AbortSignal | undefined;
}

@Injectable()
export class AgentAccountService {
  private readonly stream = new VersionedStream<AgentAccountOverview>({
    same: () => false,
  });

  public constructor() {
    this.stream.publish(ONE_ACCOUNT);
  }

  public overview(): Promise<AgentAccountOverviewSnapshot> {
    return Promise.resolve({
      overview: ONE_ACCOUNT,
      next: this.stream.latest?.next ?? 0,
    });
  }

  public async *watchOverview(
    { after }: Pick<VersionedChangesOptions, "after">,
    { signal }: WatchOptions,
  ): AsyncGenerator<AgentAccountOverviewSnapshot> {
    for await (const { value, next } of this.stream.changes({
      after,
      signal,
    })) {
      yield { overview: value, next };
    }
  }

  public add(_input: AddAgentAccountInput): Promise<AddedAgentAccount> {
    return this.notBuilt();
  }

  public signIn(_input: AgentAccountInput): Promise<void> {
    return this.notBuilt();
  }

  public async *watchSignIn(
    _input: AgentAccountInput,
    _options: WatchOptions,
  ): AsyncGenerator<SignInChange> {
    yield* [];
  }

  public enterCode(_input: EnterSignInCodeInput): Promise<void> {
    return this.notBuilt();
  }

  public cancelSignIn(_input: AgentAccountInput): Promise<void> {
    return this.notBuilt();
  }

  public remove(_input: AgentAccountInput): Promise<void> {
    return this.notBuilt();
  }

  public changeFacts(_input: SpaceChangeInput): Promise<SpaceChangeFacts> {
    return Promise.resolve({ running: 0, interrupted: 0, inFlowRuns: 0 });
  }

  public changeSpaceAccount(_input: ChangeSpaceAccountInput): Promise<void> {
    return this.notBuilt();
  }

  public chooseForSession(_input: ChooseSessionAccountInput): Promise<void> {
    return this.notBuilt();
  }

  private notBuilt(): Promise<never> {
    return Promise.reject(
      new ArgumentInvalidException("agent accounts are not built yet"),
    );
  }
}
