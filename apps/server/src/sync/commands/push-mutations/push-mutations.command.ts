import { Command } from "@nestjs/cqrs";

import type { PushMutationsResponseDto } from "~/sync/commands/push-mutations/push-mutations.response.dto";

interface PushedMutationProps {
  id: number;
  name: string;
  args: Record<string, unknown>;
}

export interface PushMutationsProps {
  memberId: string;
  managesLabels: boolean;
  clientId: string;
  mutations: readonly PushedMutationProps[];
}

export class PushMutationsCommand extends Command<PushMutationsResponseDto> {
  public constructor(public readonly props: PushMutationsProps) {
    super();
  }
}
