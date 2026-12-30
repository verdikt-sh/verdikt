import {
  NOTIFIED_COMMENT_CURSOR_COLUMNS,
  type NotifiedCommentCursorTable,
} from "@repo/db/sqlite/tables/notified-comment-cursor.table";
import {
  NOTIFIED_COMMENT_COLUMNS,
  type NotifiedCommentTable,
} from "@repo/db/sqlite/tables/notified-comment.table";
import {
  NOTIFIED_STORAGE_ALERT_COLUMNS,
  type NotifiedStorageAlertTable,
} from "@repo/db/sqlite/tables/notified-storage-alert.table";
import {
  NOTIFIER_TOOL_COLUMNS,
  type NotifierToolTable,
} from "@repo/db/sqlite/tables/notifier-tool.table";
import type { DatabaseColumns } from "@repo/db/table-columns/table-columns";

export interface NotificationTables {
  notified_comment: NotifiedCommentTable;
  notified_comment_cursor: NotifiedCommentCursorTable;
  notified_storage_alert: NotifiedStorageAlertTable;
  notifier_tool: NotifierToolTable;
}

export const NOTIFICATION_COLUMNS = {
  notified_comment: NOTIFIED_COMMENT_COLUMNS,
  notified_comment_cursor: NOTIFIED_COMMENT_CURSOR_COLUMNS,
  notified_storage_alert: NOTIFIED_STORAGE_ALERT_COLUMNS,
  notifier_tool: NOTIFIER_TOOL_COLUMNS,
} as const satisfies DatabaseColumns<NotificationTables>;
