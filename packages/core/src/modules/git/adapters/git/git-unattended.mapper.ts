export const UNATTENDED_CONFIG = ["-c", "credential.interactive=false"];

const APPLE_AGENT = /\/com\.apple\.launchd\.[^/]+\/Listeners$/u;

const SSH_OPTIONS = [
  "-o BatchMode=yes",
  "-o ControlMaster=no",
  "-o 'PubkeyAcceptedKeyTypes=-*sk-*'",
].join(" ");

function sshCommandOf(
  { GIT_SSH_COMMAND = "", GIT_SSH = "" }: Record<string, string>,
  configured: string,
): string {
  return (
    GIT_SSH_COMMAND || configured || (GIT_SSH === "" ? "ssh" : '"$GIT_SSH"')
  );
}

export function unattendedEnvOf(
  inherited: Record<string, string>,
  { ssh, agent }: { ssh: string; agent: string | null },
): Record<string, string> {
  const used = APPLE_AGENT.test(agent ?? "") ? "SSH_AUTH_SOCK" : "none";
  return {
    ...inherited,
    LANGUAGE: "C",
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "",
    GCM_INTERACTIVE: "never",
    GIT_SSH_COMMAND: `${sshCommandOf(inherited, ssh)} ${SSH_OPTIONS} -o IdentityAgent=${used}`,
  };
}
