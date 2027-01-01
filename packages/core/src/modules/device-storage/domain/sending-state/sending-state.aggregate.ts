import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { ServerSendRule } from "@repo/core/modules/device-storage/domain/send-rules/send-rules.types";
import type { SendChoiceKind } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";

export interface KindSending {
  sends: boolean;
  rule: ServerSendRule;
  isFull: boolean;
  since: Date | null;
  pastAsked: number;
  pastSent: number;
}

export interface KindAnswer {
  kind: SendChoiceKind;
  sends: boolean;
  rule: ServerSendRule;
  isFull: boolean;
}

type KindSendings = Partial<Readonly<Record<SendChoiceKind, KindSending>>>;

export interface SendingStateProps {
  memberId: string;
  kinds: KindSendings;
}

export interface PastSending {
  kind: SendChoiceKind;
  asked: number;
}

export interface SendingAnswers {
  memberId: string;
  answers: readonly KindAnswer[];
  at: Date;
}

export interface FirstSendingAnswers extends SendingAnswers {
  orgId: string;
}

const FOLLOWED_FOR_A_WHILE: ReadonlySet<SendChoiceKind> = new Set([
  "conversations",
  "side",
]);

function begun({ sends, rule, isFull }: KindAnswer, at: Date): KindSending {
  return {
    sends,
    rule,
    isFull,
    since: sends ? at : null,
    pastAsked: 0,
    pastSent: 0,
  };
}

function followed(
  held: KindSending,
  {
    answer: { kind, sends, rule, isFull },
    at,
  }: { answer: KindAnswer; at: Date },
): KindSending {
  const turnedOn = sends && !held.sends;
  const nowRequired = sends && rule === "required" && held.rule !== "required";
  const hasRoomAgain =
    sends && held.isFull && !isFull && FOLLOWED_FOR_A_WHILE.has(kind);
  return {
    sends,
    rule,
    isFull,
    since: turnedOn ? at : sends ? held.since : null,
    pastAsked:
      held.pastAsked + (turnedOn || nowRequired || hasRoomAgain ? 1 : 0),
    pastSent: held.pastSent,
  };
}

export class SendingStateAggregate extends Entity<SendingStateProps> {
  public static of({
    orgId,
    memberId,
    answers,
    at,
  }: FirstSendingAnswers): SendingStateAggregate {
    return new SendingStateAggregate({
      id: orgId,
      props: {
        memberId,
        kinds: Object.fromEntries(
          answers.map((answer) => [answer.kind, begun(answer, at)]),
        ),
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get orgId(): string {
    return this.id;
  }

  public get memberId(): string {
    return this.props.memberId;
  }

  public get kinds(): KindSendings {
    return this.props.kinds;
  }

  public since(kind: SendChoiceKind): Date | null {
    return this.props.kinds[kind]?.since ?? null;
  }

  public pastOwed(kind: SendChoiceKind): number | null {
    const held = this.props.kinds[kind];
    return held !== undefined && held.sends && held.pastAsked > held.pastSent
      ? held.pastAsked
      : null;
  }

  public followed({
    memberId,
    answers,
    at,
  }: SendingAnswers): SendingStateAggregate | null {
    if (memberId !== this.memberId) {
      return new SendingStateAggregate({
        id: this.id,
        props: {
          memberId,
          kinds: Object.fromEntries(
            answers.map((answer) => [
              answer.kind,
              { ...begun(answer, at), pastAsked: answer.sends ? 1 : 0 },
            ]),
          ),
        },
        createdAt: at,
        updatedAt: at,
      });
    }
    const kinds: KindSendings = {
      ...this.props.kinds,
      ...Object.fromEntries(
        answers.map((answer) => {
          const held = this.props.kinds[answer.kind];
          return [
            answer.kind,
            held === undefined
              ? begun(answer, at)
              : followed(held, { answer, at }),
          ];
        }),
      ),
    };
    const changes = answers.some(({ kind }) => {
      const held = this.props.kinds[kind];
      const next = kinds[kind];
      return (
        held?.sends !== next?.sends ||
        held?.rule !== next?.rule ||
        held?.isFull !== next?.isFull
      );
    });
    return changes ? this.with(kinds, at) : null;
  }

  public left(at: Date): SendingStateAggregate | null {
    const { load } = this.props.kinds;
    return load === undefined || !load.sends
      ? null
      : this.with(
          { ...this.props.kinds, load: { ...load, sends: false, since: null } },
          at,
        );
  }

  public withPastSent(
    { kind, asked }: PastSending,
    at: Date,
  ): SendingStateAggregate | null {
    const held = this.props.kinds[kind];
    return held === undefined || held.pastSent >= asked
      ? null
      : this.with(
          { ...this.props.kinds, [kind]: { ...held, pastSent: asked } },
          at,
        );
  }

  private with(kinds: KindSendings, at: Date): SendingStateAggregate {
    return new SendingStateAggregate({
      id: this.id,
      props: { memberId: this.memberId, kinds },
      createdAt: this.createdAt,
      updatedAt: at,
    });
  }
}
