import {
  SHORTCUT_MESSAGE,
  type ShortcutFired,
} from "@repo/sdk/electron-bridge";

import { type KeyInput, matchShortcut } from "./shortcut-matcher.js";

export type ShortcutBrokerOptions = {
  platform: NodeJS.Platform;
};

type InputEvent = { preventDefault(): void };

export type ShortcutContents = {
  on(
    event: "before-input-event",
    listener: (event: InputEvent, input: KeyInput) => void,
  ): unknown;
  on(event: "did-navigate", listener: () => void): unknown;
  on(event: "render-process-gone", listener: () => void): unknown;
  on(event: "destroyed", listener: () => void): unknown;
  send(channel: typeof SHORTCUT_MESSAGE, fired: ShortcutFired): void;
};

export class ShortcutBroker {
  public constructor(private readonly options: ShortcutBrokerOptions) {}

  public attach(contents: ShortcutContents): void {
    const held = new Set<string>();
    const forget = (): void => {
      held.clear();
    };
    contents.on("did-navigate", forget);
    contents.on("render-process-gone", forget);
    contents.on("destroyed", forget);
    contents.on("before-input-event", (event, input) => {
      this.onInput({ contents, held, event, input });
    });
  }

  private onInput({
    contents,
    held,
    event,
    input,
  }: {
    contents: ShortcutContents;
    held: Set<string>;
    event: InputEvent;
    input: KeyInput;
  }): void {
    if (input.isComposing) {
      return;
    }
    if (input.type === "keyUp") {
      if (held.delete(input.code)) {
        event.preventDefault();
      }
      return;
    }
    const fired = this.firedBy(input);
    if (fired === null) {
      held.delete(input.code);
      return;
    }
    event.preventDefault();
    held.add(input.code);
    if (!input.isAutoRepeat) {
      contents.send(SHORTCUT_MESSAGE, fired);
    }
  }

  private firedBy(input: KeyInput): ShortcutFired | null {
    const found = matchShortcut(input, this.options.platform);
    if (found === null) {
      return null;
    }
    const { shortcut, index } = found;
    if (shortcut.route !== "main" || !shortcut.acts) {
      return null;
    }
    return { id: shortcut.id, index };
  }
}
