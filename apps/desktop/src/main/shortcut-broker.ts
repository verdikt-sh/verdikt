import type { Logger } from "@repo/logging/logger";
import {
  SHORTCUT_MESSAGE,
  type ShortcutFired,
  TYPING_READY_MESSAGE,
} from "@repo/sdk/electron-bridge";
import { ipcMain, type IpcMainEvent } from "electron";

import { replayOf, type ReplayedKey } from "./held-typing.js";
import { isTrustedSender } from "./ipc-sender.js";
import { type KeyInput, matchShortcut } from "./shortcut-matcher.js";

const HOLD_TYPING_MS = 1000;

export type ShortcutBrokerOptions = {
  platform: NodeJS.Platform;
  logger: Pick<Logger, "warn">;
  isTrustedOrigin(origin: string): boolean;
  holdTypingMs?: number;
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
  sendInputEvent(event: ReplayedKey): void;
};

type Holding = { keys: KeyInput[]; timer: ReturnType<typeof setTimeout> };

type Keyboard = {
  contents: ShortcutContents;
  held: Set<string>;
  holding: Holding | null;
};

type Fired = { fired: ShortcutFired; holdsTyping: boolean };

export class ShortcutBroker {
  private readonly keyboards = new Map<unknown, Keyboard>();

  public constructor(private readonly options: ShortcutBrokerOptions) {}

  public listen(): void {
    ipcMain.on(TYPING_READY_MESSAGE, (event) => {
      this.onTypingReady(event);
    });
  }

  public attach(contents: ShortcutContents): void {
    const keyboard: Keyboard = { contents, held: new Set(), holding: null };
    this.keyboards.set(contents, keyboard);
    const forget = (): void => {
      keyboard.held.clear();
      this.drop(keyboard);
    };
    contents.on("did-navigate", forget);
    contents.on("render-process-gone", forget);
    contents.on("destroyed", () => {
      forget();
      this.keyboards.delete(contents);
    });
    contents.on("before-input-event", (event, input) => {
      this.onInput(keyboard, event, input);
    });
  }

  private onInput(
    keyboard: Keyboard,
    event: InputEvent,
    input: KeyInput,
  ): void {
    const { held, holding } = keyboard;
    if (input.isComposing) {
      return;
    }
    if (input.type === "keyUp" && held.delete(input.code)) {
      event.preventDefault();
      return;
    }
    if (holding !== null) {
      event.preventDefault();
      holding.keys.push(input);
      return;
    }
    if (input.type === "keyUp") {
      return;
    }
    const found = this.firedBy(input);
    if (found === null) {
      held.delete(input.code);
      return;
    }
    event.preventDefault();
    held.add(input.code);
    if (input.isAutoRepeat) {
      return;
    }
    if (found.holdsTyping) {
      this.hold(keyboard);
    }
    keyboard.contents.send(SHORTCUT_MESSAGE, found.fired);
  }

  private hold(keyboard: Keyboard): void {
    const timer = setTimeout(() => {
      this.release(keyboard);
    }, this.options.holdTypingMs ?? HOLD_TYPING_MS);
    keyboard.holding = { keys: [], timer };
  }

  private release(keyboard: Keyboard): void {
    const keys = this.drop(keyboard);
    for (const key of keys) {
      for (const replayed of replayOf(key)) {
        keyboard.contents.sendInputEvent(replayed);
      }
    }
  }

  private drop(keyboard: Keyboard): KeyInput[] {
    const { holding } = keyboard;
    if (holding === null) {
      return [];
    }
    clearTimeout(holding.timer);
    keyboard.holding = null;
    return holding.keys;
  }

  private onTypingReady(event: IpcMainEvent): void {
    const keyboard = this.keyboards.get(event.sender);
    if (keyboard?.holding == null) {
      return;
    }
    const trusted = isTrustedSender(event, {
      request: "typing ready",
      logger: this.options.logger,
      isTrustedOrigin: (origin) => this.options.isTrustedOrigin(origin),
    });
    if (trusted) {
      this.release(keyboard);
    }
  }

  private firedBy(input: KeyInput): Fired | null {
    const found = matchShortcut(input, this.options.platform);
    if (found === null) {
      return null;
    }
    const { shortcut, index } = found;
    if (shortcut.route !== "main" || !shortcut.acts) {
      return null;
    }
    return {
      fired: { id: shortcut.id, index },
      holdsTyping: shortcut.holdsTyping,
    };
  }
}
