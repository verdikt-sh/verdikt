import type {
  CommandMailbox,
  CommandMailboxPort,
} from "@repo/core/modules/session/adapters/command-mailbox/command-mailbox.port";
import type { RunCommand } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";

const FAKE_FOLDER = "/fake/command-mailbox";

interface OpenMailbox {
  readonly run: RunCommand;
  readonly closing: AbortController;
}

export class FakeCommandMailboxAdapter implements CommandMailboxPort {
  private readonly mailboxes = new Map<string, OpenMailbox>();

  public async open(
    sessionId: string,
    run: RunCommand,
  ): Promise<CommandMailbox> {
    await this.close(sessionId);
    this.mailboxes.set(sessionId, { run, closing: new AbortController() });
    return {
      requestsFolder: `${FAKE_FOLDER}/${sessionId}/requests`,
      answersFolder: `${FAKE_FOLDER}/${sessionId}/answers`,
    };
  }

  public async ask(sessionId: string, text: string): Promise<string[] | null> {
    const mailbox = this.mailboxes.get(sessionId) ?? null;
    if (mailbox === null) {
      return null;
    }
    const lines: string[] = [];
    const write = (line: string): void => {
      lines.push(line);
    };
    await mailbox.run({ text, write, signal: mailbox.closing.signal });
    return lines;
  }

  public close(sessionId: string): Promise<void> {
    this.mailboxes.get(sessionId)?.closing.abort();
    this.mailboxes.delete(sessionId);
    return Promise.resolve();
  }

  public async discardLeftovers(): Promise<void> {
    for (const sessionId of this.mailboxes.keys()) {
      await this.close(sessionId);
    }
  }
}
