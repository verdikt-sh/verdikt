import { Injectable } from "@nestjs/common";

export interface EndedRun {
  taskId: string;
  runId: string;
}

export interface QuietTaskSource {
  isQuiet(run: EndedRun): Promise<boolean>;
}

@Injectable()
export class QuietTaskService {
  private source: QuietTaskSource | null = null;

  public answerWith(source: QuietTaskSource): void {
    this.source = source;
  }

  public async isQuiet(run: EndedRun): Promise<boolean> {
    return this.source !== null && (await this.source.isQuiet(run));
  }
}
