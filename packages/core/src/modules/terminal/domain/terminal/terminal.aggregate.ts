import { Entity } from "@repo/core/libs/ddd/entity.base";
import { TerminalGoneException } from "@repo/core/modules/terminal/domain/terminal/terminal.exceptions";
import type { TerminalProgram } from "@repo/core/modules/terminal/domain/terminal/terminal.types";

export type TerminalState = "attached" | "detached" | "closing" | "closed";

export interface TerminalProps {
  program: TerminalProgram;
  state: TerminalState;
  stoppedItsProgram: boolean;
}

export class TerminalAggregate extends Entity<TerminalProps> {
  public static open({
    id,
    program,
    at,
  }: {
    id: string;
    program: TerminalProgram;
    at: Date;
  }): TerminalAggregate {
    return new TerminalAggregate({
      id,
      props: { program, state: "attached", stoppedItsProgram: false },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get program(): TerminalProgram {
    return this.props.program;
  }

  public get isAttached(): boolean {
    return this.props.state === "attached";
  }

  public get isDetached(): boolean {
    return this.props.state === "detached";
  }

  public get isClosing(): boolean {
    return this.props.state === "closing";
  }

  public get stoppedItsProgram(): boolean {
    return this.props.stoppedItsProgram;
  }

  public detach(at: Date): void {
    this.refuseGone("detach");
    this.moveTo("detached", at);
  }

  public attach(at: Date): void {
    this.refuseGone("attach");
    this.moveTo("attached", at);
  }

  public beginClose(at: Date): void {
    this.refuseGone("close");
    this.moveTo("closing", at);
    this.props.stoppedItsProgram = true;
  }

  public closeFoundProgramEnded(): void {
    this.props.stoppedItsProgram = false;
  }

  public close(at: Date): void {
    this.moveTo("closed", at);
  }

  private moveTo(state: TerminalState, at: Date): void {
    if (this.props.state === state) {
      return;
    }
    this.props.state = state;
    this.touch(at);
  }

  private refuseGone(action: string): void {
    if (this.props.state === "closing" || this.props.state === "closed") {
      throw new TerminalGoneException(
        `cannot ${action} a terminal that is ${this.props.state}`,
      );
    }
  }
}
