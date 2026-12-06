import { Injectable } from "@nestjs/common";
import type { Notification } from "@repo/core/modules/notification/adapters/notifier/notifier.port";

export const NOTIFICATION_BODY_LIMIT = 300;

const ELLIPSIS = "…";

export interface ReplyFinishedText {
  id: string;
  taskId: string;
  sessionId: string;
  task: string;
  session: string;
  lastMessage: string | null;
  sound: boolean;
}

export interface InputNeededText {
  id: string;
  taskId: string;
  sessionId: string;
  task: string;
  session: string;
  ask: "permission" | "answer";
  request: string;
  sound: boolean;
}

export interface CommentText {
  commentId: string;
  threadId: string;
  orgId: string;
  taskId: string;
  memberTask: boolean;
  path: string;
  task: string;
  author: string;
  isReply: boolean;
  body: string;
  sound: boolean;
}

function startOf(text: string): string {
  const flat = text.replaceAll(/\s+/g, " ").trim();
  return flat.length <= NOTIFICATION_BODY_LIMIT
    ? flat
    : `${flat.slice(0, NOTIFICATION_BODY_LIMIT - ELLIPSIS.length).trimEnd()}${ELLIPSIS}`;
}

function documentOf(path: string): string {
  return path.split("/").findLast((part) => part !== "") ?? path;
}

@Injectable()
export class NotificationTextDomainService {
  public replyFinished(text: ReplyFinishedText): Notification {
    return {
      id: text.id,
      kind: "reply-finished",
      title: `${text.session} finished`,
      subtitle: text.task,
      body: startOf(text.lastMessage ?? ""),
      target: {
        kind: "session",
        taskId: text.taskId,
        sessionId: text.sessionId,
      },
      sound: text.sound,
    };
  }

  public inputNeeded(text: InputNeededText): Notification {
    return {
      id: text.id,
      kind: "needs-you",
      title: `${text.session} needs your ${text.ask}`,
      subtitle:
        text.task === "" ? text.session : `${text.task} · ${text.session}`,
      body: startOf(text.request),
      target: {
        kind: "session",
        taskId: text.taskId,
        sessionId: text.sessionId,
      },
      sound: text.sound,
    };
  }

  public comment(text: CommentText): Notification {
    const verb = text.isReply ? "replied on" : "commented on";
    return {
      id: `comment:${text.commentId}`,
      kind: "comment",
      title: `${text.author} ${verb} ${documentOf(text.path)}`,
      subtitle: text.task,
      body: startOf(text.body),
      target: {
        kind: "thread",
        orgId: text.orgId,
        taskId: text.taskId,
        memberTask: text.memberTask,
        path: text.path,
        threadId: text.threadId,
      },
      sound: text.sound,
    };
  }
}
