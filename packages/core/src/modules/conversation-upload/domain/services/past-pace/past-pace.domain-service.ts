import { Injectable } from "@nestjs/common";

const MOST_CHUNKS = 4;

export const MOST_PAST_CONVERSATIONS = 20;

export interface PastTurn {
  isClosed(): boolean;
  isInterrupted(): boolean;
}

export class PastPace {
  private asks = 0;

  public constructor(
    private readonly turn: PastTurn,
    private readonly mostChunks: number,
  ) {}

  public get isPaused(): boolean {
    return !this.turn.isClosed() && this.stops();
  }

  public isCut(): boolean {
    return this.turn.isClosed() || this.turn.isInterrupted();
  }

  public stops(): boolean {
    return this.isCut() || this.asks >= this.mostChunks;
  }

  public asked(): void {
    this.asks += 1;
  }
}

@Injectable()
export class PastPaceDomainService {
  public ofPast(turn: PastTurn): PastPace {
    return new PastPace(turn, MOST_CHUNKS);
  }

  public ofToday(turn: PastTurn): PastPace {
    return new PastPace(turn, Number.POSITIVE_INFINITY);
  }
}
