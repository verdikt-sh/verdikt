import type { Logger } from "@repo/logging/logger";
import {
  type Keymap,
  keymapOf,
  type KeyPress,
  SHORTCUT_MESSAGE,
  SHORTCUT_PRESS_MESSAGE,
  SHORTCUT_RECORDING_MESSAGE,
  type HeldShortcut,
  type ShortcutFired,
  TYPING_READY_MESSAGE,
} from "@repo/sdk/electron-bridge";
import { ipcMain, type IpcMainEvent } from "electron";

import { isModifierKey, replayOf, type ReplayedKey } from "./held-typing.js";
import { isTrustedSender } from "./ipc-sender.js";
import { type KeyInput, matchShortcut, pressOf } from "./shortcut-matcher.js";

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
  on(event: "blur", listener: () => void): unknown;
  on(event: "did-navigate", listener: () => void): unknown;
  on(event: "render-process-gone", listener: () => void): unknown;
  on(event: "destroyed", listener: () => void): unknown;
  send(
    channel: typeof SHORTCUT_MESSAGE,
    fired: ShortcutFired | HeldShortcut,
  ): void;
  send(channel: typeof SHORTCUT_PRESS_MESSAGE, press: KeyPress | null): void;
  sendInputEvent(event: ReplayedKey): void;
};

type Holding = {
  id: number;
  keys: KeyInput[];
  timer: ReturnType<typeof setTimeout>;
};

type Keyboard = {
  contents: ShortcutContents;
  held: Set<string>;
  recorded: Set<string>;
  recording: boolean;
  holding: Holding | null;
};

type Fired = { fired: ShortcutFired; holdsTyping: boolean };

function leavesTheField(input: KeyInput): boolean {
  return input.key === "Tab" && !input.meta && !input.control && !input.alt;
}

export class ShortcutBroker {
  private readonly keyboards = new Map<unknown, Keyboard>();

  private keymap: Keymap;

  private holds = 0;

  public constructor(private readonly options: ShortcutBrokerOptions) {
    this.keymap = keymapOf(options.platform, {});
  }

  public follow(keymap: Keymap): void {
    this.keymap = keymap;
  }

  public listen(): void {
    ipcMain.on(TYPING_READY_MESSAGE, (event, hold: unknown) => {
      this.onTypingReady(event, hold);
    });
    ipcMain.on(SHORTCUT_RECORDING_MESSAGE, (event, recording: unknown) => {
      this.onRecording(event, recording === true);
    });
  }

  public attach(contents: ShortcutContents): void {
    const keyboard: Keyboard = {
      contents,
      held: new Set(),
      recorded: new Set(),
      recording: false,
      holding: null,
    };
    this.keyboards.set(contents, keyboard);
    const forget = (): void => {
      keyboard.held.clear();
      keyboard.recorded.clear();
      keyboard.recording = false;
      this.drop(keyboard);
    };
    contents.on("blur", () => {
      this.endRecording(keyboard);
    });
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
    if (this.records(keyboard, input)) {
      event.preventDefault();
      return;
    }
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
    keyboard.contents.send(
      SHORTCUT_MESSAGE,
      found.holdsTyping
        ? { ...found.fired, hold: this.hold(keyboard) }
        : found.fired,
    );
  }

  private records(keyboard: Keyboard, input: KeyInput): boolean {
    const { contents, recorded } = keyboard;
    if (input.type === "keyUp") {
      return recorded.delete(input.code) || keyboard.recording;
    }
    if (input.isAutoRepeat && recorded.has(input.code)) {
      return true;
    }
    recorded.delete(input.code);
    if (!keyboard.recording) {
      return false;
    }
    if (leavesTheField(input)) {
      this.endRecording(keyboard);
      return false;
    }
    recorded.add(input.code);
    if (!input.isAutoRepeat && !isModifierKey(input)) {
      contents.send(SHORTCUT_PRESS_MESSAGE, pressOf(input));
    }
    return true;
  }

  private endRecording(keyboard: Keyboard): void {
    if (keyboard.recording) {
      keyboard.recording = false;
      keyboard.contents.send(SHORTCUT_PRESS_MESSAGE, null);
    }
  }

  private onRecording(event: IpcMainEvent, recording: boolean): void {
    const keyboard = this.keyboards.get(event.sender) ?? null;
    if (
      keyboard !== null &&
      isTrustedSender({ event, request: "shortcut recording" }, this.options)
    ) {
      keyboard.recording = recording;
    }
  }

  private hold(keyboard: Keyboard): number {
    const timer = setTimeout(() => {
      this.release(keyboard);
    }, this.options.holdTypingMs ?? HOLD_TYPING_MS);
    this.holds += 1;
    keyboard.holding = { id: this.holds, keys: [], timer };
    return this.holds;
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

  private onTypingReady(event: IpcMainEvent, hold: unknown): void {
    const keyboard = this.keyboards.get(event.sender);
    if (keyboard?.holding == null || keyboard.holding.id !== hold) {
      return;
    }
    if (isTrustedSender({ event, request: "typing ready" }, this.options)) {
      this.release(keyboard);
    }
  }

  private firedBy(input: KeyInput): Fired | null {
    const found = matchShortcut(input, this.keymap);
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
