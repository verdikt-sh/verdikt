export const STEP_DONE_MARKER = "<verdikt-step-done/>";

export const STEP_DONE_INSTRUCTION = `This session runs a step of a Verdikt flow, which goes on to its next step by itself. Only once this step's skill is fully done, and nothing is left to ask the user, end your reply with a last line that holds exactly ${STEP_DONE_MARKER} and nothing else. Never write that line in any other reply, never inside a code block, and never just because a reply ends.`;

export const FLOWS_FOLDER = ".verdikt/flows";

export const FLOW_FILE_EXTENSIONS = [".yaml", ".yml"] as const;

export type FlowFileExtension = (typeof FLOW_FILE_EXTENSIONS)[number];

export const EXCERPT_LINES_AROUND = 2;

export const YAML_NOT_VALID = "The YAML is not valid.";

export const NO_STEP = "The flow has no step.";

export const NOT_READ = "The flow could not be read.";

export const PERSONAL_FLOWS_SHOWN = "~/.verdikt/flows/";

export const PROJECT_FLOWS_SHOWN = ".verdikt/flows/";

export const PERSONAL_LABEL = "Personal";

export const ORGANISATION_FLOWS_FOLDER = "flows";

export const LAUNCH_TEXT_PLACEHOLDER = "$ARGUMENTS";

export const FLOW_TOKEN = /^\/(?<name>\S+)(?:\s+(?<argument>[\s\S]*))?$/u;
