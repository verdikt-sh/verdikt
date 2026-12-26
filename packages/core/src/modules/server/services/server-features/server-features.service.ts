import { Injectable } from "@nestjs/common";
import type { ServerCompatibility } from "@repo/core/modules/server/domain/server/server.types";

type Offer = Pick<ServerCompatibility, "features" | "release">;

interface Answer {
  origin: string;
  offer: Offer;
}

@Injectable()
export class ServerFeaturesService {
  private readonly seen = new Map<string, Offer>();
  private lastAnswer: Answer | null = null;

  public saw(orgId: string, offer: Offer): void {
    this.seen.set(orgId, offer);
  }

  public answered(origin: string, offer: Offer): void {
    this.lastAnswer = { origin, offer };
  }

  public follow(orgId: string, origin: string | null): void {
    const answer = this.lastAnswer;
    this.lastAnswer = null;
    if (answer?.origin === origin) {
      this.seen.set(orgId, answer.offer);
    } else {
      this.seen.delete(orgId);
    }
  }

  public offers(orgId: string, feature: string): boolean {
    return this.seen.get(orgId)?.features.includes(feature) ?? false;
  }

  public offersAt(origin: string, feature: string): boolean {
    return (
      this.lastAnswer?.origin === origin &&
      this.lastAnswer.offer.features.includes(feature)
    );
  }

  public releaseOf(orgId: string): string | null {
    return this.seen.get(orgId)?.release ?? null;
  }
}
