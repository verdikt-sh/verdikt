export function jsonLine(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}

export function compactedLine(
  at: string,
  {
    agentId,
    durationMs = 6000,
  }: { agentId?: string; durationMs?: number } = {},
): string {
  return jsonLine({
    type: "system",
    subtype: "compact_boundary",
    compactMetadata: { trigger: "auto", durationMs },
    timestamp: at,
    version: "2.1.358",
    agentId,
  });
}

interface CallInput {
  at: string;
  source?: string;
  model?: string;
  agentId?: string;
}

export function linesOfCall(
  requestId: string,
  { at, source = "compact", model = "claude-haiku-5-5", agentId }: CallInput,
): [string, string, string] {
  const call = {
    type: "attachment",
    agentId: "model-calls",
    timestamp: at,
    version: "2.1.358",
  };
  const sentId = `${requestId}-sent`;
  const askedId = `${requestId}-asked`;
  return [
    jsonLine({
      ...call,
      uuid: sentId,
      parentUuid: null,
      attachment: {
        type: "model_call",
        source,
        sent: {
          model,
          max_tokens: 128_000,
          from: {
            runs: [
              { agentId, first: "a", last: "b", count: 26 },
              { agentId: "model-calls", first: "c", last: "c", count: 1 },
            ],
          },
        },
      },
    }),
    jsonLine({
      type: "user",
      uuid: askedId,
      parentUuid: sentId,
      message: { role: "user", content: "Sum it up" },
    }),
    jsonLine({
      ...call,
      uuid: `${requestId}-came`,
      parentUuid: askedId,
      attachment: {
        type: "model_call",
        source,
        came: {
          requestId,
          isAborted: false,
          isAnswered: true,
          usage: {
            input_tokens: 40,
            cache_creation_input_tokens: 7,
            cache_read_input_tokens: 500,
            output_tokens: 30,
            cache_creation: {
              ephemeral_1h_input_tokens: 0,
              ephemeral_5m_input_tokens: 7,
            },
            server_tool_use: { web_search_requests: 0 },
            inference_geo: "global",
            speed: "standard",
          },
        },
      },
    }),
  ];
}

export function callLines(requestId: string, input: CallInput): string {
  return linesOfCall(requestId, input).join("");
}
