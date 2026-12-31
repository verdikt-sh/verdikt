import type { Message } from "~/lib/page-messages";

export type AutomationCode =
  | "RUN.STARTING"
  | "RUN.WORKING"
  | "RUN.WORKING_AT"
  | "RUN.WAITS"
  | "RUN.WAITS_FOR"
  | "RUN.INTERRUPTED"
  | "RUN.INTERRUPTED_AT"
  | "RUN.DONE"
  | "RUN.DONE_LATE"
  | "RUN.DONE_LATE_ASLEEP"
  | "RUN.DONE_LATE_CLOSED"
  | "RUN.FAILED"
  | "RUN.FAILED_AT"
  | "RUN.FAILED_AT_NAMED"
  | "RUN.CANCELED"
  | "RUN.NOT_FINISHED"
  | "RUN.MISSED"
  | "RUN.MISSED_ASLEEP"
  | "RUN.MISSED_CLOSED"
  | "RUN.MISSED_MANY"
  | "RUN.MISSED_AT_LEAST"
  | "RUN.MISSED_MANY_ASLEEP"
  | "RUN.MISSED_MANY_CLOSED"
  | "RUN.HELD_CHANGED"
  | "RUN.HELD_NEW"
  | "RUN.HELD_SCRIPTS"
  | "RUN.HELD_COMMAND"
  | "RUN.HELD_SECRET"
  | "RUN.HELD_SIGN_IN"
  | "RUN.HELD_MODEL"
  | "RUN.HELD_ERROR"
  | "RUN.HELD"
  | "RUN.SKIPPED"
  | "RUN.SKIPPED_BY_YOU"
  | "RUN.SKIPPED_BY_YOU_CHANGED"
  | "RUN.SKIPPED_BY_YOU_NEW"
  | "RUN.SKIPPED_STILL_WORKING"
  | "RUN.SKIPPED_REPLACED"
  | "RUN.SKIPPED_PAUSED"
  | "RUN.SKIPPED_UNFIT"
  | "RUN.QUEUED"
  | "MARK.PAUSED"
  | "MARK.PAUSED_ONE"
  | "MARK.ASKS"
  | "MARK.FAILED"
  | "MARK.WORKING"
  | "HELD.CHANGED"
  | "HELD.NEW"
  | "HELD.TRUST"
  | "HELD.TRUST_AND_SCRIPTS"
  | "HELD.SCRIPTS"
  | "HELD.CHANGED_AGAIN"
  | "HELD.NOTHING_LEFT"
  | "HELD.COMMAND"
  | "HELD.SECRET"
  | "HELD.SECRET_INPUT"
  | "HELD.SIGN_IN"
  | "HELD.MODEL"
  | "HELD.ERROR"
  | "HELD.STARTING"
  | "HELD.NOT_LOADED"
  | "HELD.GONE"
  | "HELD.NOT_APPROVED"
  | "HELD.NOT_SKIPPED"
  | "AUTOMATION.ASKS_INPUT"
  | "AUTOMATION.ASKS_INPUTS"
  | "AUTOMATION.ASKS_TEXT"
  | "AUTOMATION.REFUSES_INPUT"
  | "AUTOMATION.DROPPED_INPUT"
  | "AUTOMATION.FLOW_MISSING"
  | "AUTOMATION.FLOW_BROKEN"
  | "AUTOMATION.FLOW_ON_CHECKOUT"
  | "AUTOMATION.REPO_MISSING"
  | "AUTOMATION.REPO_MISSING_OFF"
  | "AUTOMATION.SECRET_MISSING"
  | "AUTOMATION.SECRETS_MISSING"
  | "AUTOMATION.SECRET_LOST"
  | "AUTOMATION.ELSEWHERE"
  | "AUTOMATIONS.BACK"
  | "AUTOMATIONS.SOME_ELSEWHERE"
  | "AUTOMATION.CRON_FIELDS"
  | "AUTOMATION.CRON_NICKNAME"
  | "AUTOMATION.CRON_UNREADABLE"
  | "AUTOMATION.CRON_OUT_OF_RANGE"
  | "AUTOMATION.CRON_UNKNOWN"
  | "AUTOMATION.CRON_NEVER"
  | "AUTOMATION.INPUT_REFUSED"
  | "AUTOMATION.INPUT_NOT_FOR_EVENTS"
  | "AUTOMATION.NAME_BLANK"
  | "AUTOMATION.NAME_TOO_LONG"
  | "AUTOMATION.FLOW_BLANK"
  | "AUTOMATION.FLOW_GONE"
  | "AUTOMATION.FLOW_REFUSED"
  | "AUTOMATION.FLOW_CHECKOUT"
  | "AUTOMATION.REPO_BLANK"
  | "AUTOMATION.REPO_GONE"
  | "AUTOMATION.SECRETS_NOT_KEPT"
  | "AUTOMATION.SECRET_KEPT"
  | "AUTOMATIONS.NOT_LOADED"
  | "AUTOMATION.NOT_LOADED"
  | "AUTOMATION.RUNS_NOT_LOADED"
  | "AUTOMATION.FLOWS_NOT_LOADED"
  | "AUTOMATION.OLDER_NOT_LOADED"
  | "AUTOMATION.GONE"
  | "AUTOMATION.NOT_CREATED"
  | "AUTOMATION.NOT_SAVED"
  | "AUTOMATION.NOT_TURNED_ON"
  | "AUTOMATION.NOT_TURNED_OFF"
  | "AUTOMATION.NOT_DELETED"
  | "AUTOMATION.NOT_RUN";

export const AUTOMATION_MESSAGES = {
  "RUN.QUEUED": { text: "Queued" },
  "RUN.STARTING": { text: "Starting" },
  "RUN.WORKING": { text: "Working" },
  "RUN.WORKING_AT": { text: "Working, step {step} of {steps}" },
  "RUN.WAITS": { text: "Waits for you" },
  "RUN.WAITS_FOR": { text: "Waits for you: {question}" },
  "RUN.INTERRUPTED": { text: "Interrupted" },
  "RUN.INTERRUPTED_AT": { text: "Interrupted at step {step} of {steps}" },
  "RUN.DONE": { text: "Done" },
  "RUN.DONE_LATE": { text: "Done, late" },
  "RUN.DONE_LATE_ASLEEP": { text: "Done, late: {device} was asleep at {at}" },
  "RUN.DONE_LATE_CLOSED": { text: "Done, late: Verdikt was closed at {at}" },
  "RUN.FAILED": { text: "Failed" },
  "RUN.FAILED_AT": { text: "Failed at step {step}" },
  "RUN.FAILED_AT_NAMED": { text: "Failed at step {step}, {name}" },
  "RUN.CANCELED": { text: "Canceled" },
  "RUN.NOT_FINISHED": { text: "Not finished" },
  "RUN.MISSED": { text: "Missed" },
  "RUN.MISSED_ASLEEP": { text: "Missed: {device} was asleep" },
  "RUN.MISSED_CLOSED": { text: "Missed: Verdikt was closed" },
  "RUN.MISSED_AT_LEAST": { text: "{count} or more" },
  "RUN.MISSED_MANY": { text: "Missed {count} runs" },
  "RUN.MISSED_MANY_ASLEEP": {
    text: "Missed {count} runs: {device} was asleep",
  },
  "RUN.MISSED_MANY_CLOSED": { text: "Missed {count} runs: Verdikt was closed" },
  "RUN.HELD_CHANGED": { text: "Not started: {script} changed, approve it" },
  "RUN.HELD_NEW": { text: "Not started: {script} is new, approve it" },
  "RUN.HELD_SCRIPTS": { text: "Not started: {scripts} to approve" },
  "RUN.HELD_COMMAND": {
    text: "Not started: {command} is not installed on {device}",
  },
  "RUN.HELD_SECRET": { text: "Not started: {secret} cannot be read" },
  "RUN.HELD_SIGN_IN": { text: "Not started: sign in to {server}" },
  "RUN.HELD_MODEL": {
    text: "Not started: the model you use is no longer offered, choose another one",
  },
  "RUN.HELD_ERROR": { text: "Not started: {problem}" },
  "RUN.HELD": { text: "Not started" },
  "RUN.SKIPPED": { text: "Skipped" },
  "RUN.SKIPPED_BY_YOU": { text: "Skipped by you" },
  "RUN.SKIPPED_BY_YOU_CHANGED": { text: "Skipped by you: {script} changed" },
  "RUN.SKIPPED_BY_YOU_NEW": { text: "Skipped by you: {script} is new" },
  "RUN.SKIPPED_STILL_WORKING": {
    text: "Skipped: the last run was still working",
  },
  "RUN.SKIPPED_REPLACED": { text: "Skipped: a newer run took its place" },
  "RUN.SKIPPED_PAUSED": { text: "Skipped: this automation was paused" },
  "RUN.SKIPPED_UNFIT": {
    text: "Skipped: what the tool found does not fit the flow. Check what fills its inputs.",
  },
  "MARK.PAUSED": { text: "Paused: {need}" },
  "MARK.PAUSED_ONE": { text: "An automation is paused" },
  "MARK.ASKS": { text: "A run waits for you" },
  "MARK.FAILED": { text: "A run failed" },
  "MARK.WORKING": { text: "A run is working" },
  "HELD.CHANGED": {
    text: "A script changed since you approved it.",
    detail: "This run starts once you approve it.",
    action: "Approve and run",
  },
  "HELD.NEW": {
    text: "You have not approved this script yet.",
    detail: "This run starts once you approve it.",
    action: "Approve and run",
  },
  "HELD.SCRIPTS": {
    text: "{scripts} are new or changed.",
    detail: "This run starts once you approve them.",
    action: "Approve and run",
  },
  "HELD.TRUST": {
    text: "The tools of {trusting} are not approved yet.",
    detail: "This run starts once you approve them.",
    action: "Approve and run",
  },
  "HELD.TRUST_AND_SCRIPTS": {
    text: "The tools of {trusting} and {scripts} are not approved yet.",
    detail: "This run starts once you approve them.",
    action: "Approve and run",
  },
  "HELD.CHANGED_AGAIN": {
    text: "It changed again after you read it.",
    detail: "This run starts once you approve what is here now.",
    action: "Approve and run",
  },
  "HELD.NOTHING_LEFT": {
    text: "Nothing is left to approve.",
    detail: "This run can start.",
    action: "Try again",
  },
  "HELD.COMMAND": {
    text: "{command} is not installed on {device}.",
    detail: "Install it, then try again.",
    action: "Try again",
  },
  "HELD.SECRET": {
    text: "{secret} is missing.",
    detail: "Add it in Settings, then try again.",
    action: "Try again",
  },
  "HELD.SECRET_INPUT": {
    text: "{secret} cannot be read from {keyring}.",
    detail: "Unlock it, or enter the value again, then try again.",
    action: "Try again",
  },
  "HELD.SIGN_IN": {
    text: "You are signed out of {server}.",
    detail: "Start {flow} once from New task to sign in, then try again.",
    action: "Try again",
  },
  "HELD.MODEL": {
    text: "The model you use is no longer offered.",
    detail: "Choose another one in New task, then try again.",
    action: "Try again",
  },
  "HELD.ERROR": {
    text: "This run could not start.",
    action: "Try again",
  },
  "HELD.STARTING": { text: "Starting this run" },
  "HELD.NOT_LOADED": {
    text: "This run could not be loaded.",
    action: "Try again",
  },
  "HELD.GONE": { text: "This run is no longer here" },
  "HELD.NOT_APPROVED": { text: "The run could not start" },
  "HELD.NOT_SKIPPED": { text: "The run could not be skipped" },
  "AUTOMATION.ASKS_INPUT": {
    text: "{flow} now asks for {inputs}. Runs are paused until you fill it in.",
    action: "Fill in {inputs}",
  },
  "AUTOMATION.ASKS_INPUTS": {
    text: "{flow} now asks for {inputs}. Runs are paused until you fill them in.",
    action: "Fill them in",
  },
  "AUTOMATION.ASKS_TEXT": {
    text: "{flow} now asks what to work on. Runs are paused until you fill it in.",
    action: "Fill it in",
  },
  "AUTOMATION.REFUSES_INPUT": {
    text: "{flow} no longer takes the value of {inputs}. Runs are paused until you change it.",
    action: "Change {inputs}",
  },
  "AUTOMATION.DROPPED_INPUT": {
    text: "{flow} no longer asks for {inputs}. Runs are paused until you save this automation again.",
    action: "Edit",
  },
  "AUTOMATION.FLOW_MISSING": {
    text: "{flow} is no longer in {repo}. Runs are paused until it is back or you choose another flow.",
    action: "Choose another flow",
  },
  "AUTOMATION.FLOW_BROKEN": {
    text: "{flow} cannot run: {problem}. Runs are paused until it is fixed.",
    action: "Open {flow}",
  },
  "AUTOMATION.FLOW_ON_CHECKOUT": {
    text: "{flow} now runs on your checkout, so it cannot start by itself. Runs are paused until you choose another flow.",
    action: "Choose another flow",
  },
  "AUTOMATION.REPO_MISSING": {
    text: "The repository {repo} is not on {device}. Runs are paused until you add it.",
    action: "Add repository",
  },
  "AUTOMATION.REPO_MISSING_OFF": {
    text: "The repository {repo} is not on {device}. Add it, then turn this automation on.",
    action: "Add repository",
  },
  "AUTOMATION.SECRET_MISSING": {
    text: "The secret {secrets} is not on {device}. Type it again to turn this automation on.",
    action: "Type it again",
  },
  "AUTOMATION.SECRETS_MISSING": {
    text: "The secrets {secrets} are not on {device}. Type them again to turn this automation on.",
    action: "Type them again",
  },
  "AUTOMATION.SECRET_LOST": {
    text: "{secret} is not on {device}. Type it again.",
  },
  "AUTOMATION.ELSEWHERE": {
    text: "This automation runs on your other computer. Turning it on here turns it off there.",
  },
  "AUTOMATIONS.BACK": {
    text: "Your automations are back from {organisation}, off. Turning one on here turns it off on your other computer.",
  },
  "AUTOMATIONS.SOME_ELSEWHERE": {
    text: "Some automations run on your other computer. Turning one on here turns it off there.",
  },
  "AUTOMATION.CRON_FIELDS": {
    text: "A cron has 5 fields, this one has {count}.",
  },
  "AUTOMATION.CRON_NICKNAME": {
    text: "Write the 5 fields of a cron instead of {value}.",
  },
  "AUTOMATION.CRON_UNREADABLE": { text: "{value} is not a valid {part}." },
  "AUTOMATION.CRON_OUT_OF_RANGE": {
    text: "{value} is not a valid {part}. It goes from {from} to {to}.",
  },
  "AUTOMATION.CRON_UNKNOWN": {
    text: "This cron cannot be read. Write 5 fields, such as 0 8 * * 1-5.",
  },
  "AUTOMATION.CRON_NEVER": { text: "This schedule never runs." },
  "AUTOMATION.INPUT_REFUSED": { text: "{flow} does not take this value." },
  "AUTOMATION.INPUT_NOT_FOR_EVENTS": {
    text: "An event cannot fill {input}: it is a secret or a skill.",
  },
  "AUTOMATION.NAME_BLANK": { text: "Give this automation a name." },
  "AUTOMATION.NAME_TOO_LONG": { text: "{limit} characters at most." },
  "AUTOMATION.FLOW_BLANK": { text: "Choose the flow to run." },
  "AUTOMATION.FLOW_GONE": {
    text: "{flow} is no longer there. Choose another flow.",
  },
  "AUTOMATION.FLOW_REFUSED": { text: "{flow} cannot run: {problem}" },
  "AUTOMATION.FLOW_CHECKOUT": {
    text: "{flow} runs on your checkout, so it cannot start by itself. Choose another flow.",
  },
  "AUTOMATION.REPO_BLANK": { text: "Choose the repository it runs in." },
  "AUTOMATION.REPO_GONE": {
    text: "This repository is no longer on {device}. Add it again.",
  },
  "AUTOMATION.SECRETS_NOT_KEPT": {
    text: "{keyring} did not keep the secret values. Unlock it, then save again.",
  },
  "AUTOMATION.SECRET_KEPT": { text: "Kept in {keyring}. Type to replace it." },
  "AUTOMATIONS.NOT_LOADED": {
    text: "Your automations could not be loaded.",
    action: "Try again",
  },
  "AUTOMATION.NOT_LOADED": {
    text: "This automation could not be loaded.",
    action: "Try again",
  },
  "AUTOMATION.RUNS_NOT_LOADED": {
    text: "The runs could not be loaded.",
    action: "Try again",
  },
  "AUTOMATION.FLOWS_NOT_LOADED": {
    text: "Your flows could not be loaded.",
    action: "Try again",
  },
  "AUTOMATION.OLDER_NOT_LOADED": {
    text: "The older runs could not be loaded.",
    action: "Try again",
  },
  "AUTOMATION.GONE": { text: "This automation is no longer here" },
  "AUTOMATION.NOT_CREATED": {
    text: "{name} was not created",
    action: "Open the form",
  },
  "AUTOMATION.NOT_SAVED": {
    text: "The changes of {name} were not saved",
    action: "Open the form",
  },
  "AUTOMATION.NOT_TURNED_ON": { text: "{name} could not be turned on" },
  "AUTOMATION.NOT_TURNED_OFF": { text: "{name} could not be turned off" },
  "AUTOMATION.NOT_DELETED": { text: "{name} could not be deleted" },
  "AUTOMATION.NOT_RUN": { text: "The run could not start" },
} as const satisfies Record<AutomationCode, Message>;
