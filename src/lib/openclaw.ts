import type { OpenClawWorkspaceFiles, OpenMuseState } from "./types";
import { readWorkspaceFiles } from "./store";
import { sanitizeErrorMessage, validateExternalUrl } from "./security";

/**
 * Builds the exact OpenClaw system prompt by injecting SOUL.md, MEMORY.md,
 * HEARTBEAT.md, active Goals, and connected runtime capabilities (Orgo VM,
 * Composio connectors, AgentMail inbox).
 */
export function buildOpenClawSystemPrompt(
  state: OpenMuseState,
  workspace: OpenClawWorkspaceFiles = readWorkspaceFiles(),
  options?: { voiceMode?: boolean; channelContext?: string }
): string {
  const openGoals = state.goals
    .filter((g) => !g.completed)
    .map((g) => `- ${g.title}: ${g.description}`)
    .join("\n");

  const activeTasks = state.scheduledTasks
    .filter((t) => t.enabled)
    .map((t) => `- ${t.title} (${t.cadence}, next: ${t.nextRunLabel})`)
    .join("\n");

  return [
    `You are ${state.companion.name}, an always-on personal AI companion running on the OpenClaw agent harness inside an Orgo cloud VM, powered by Meta Muse Spark 1.3.`,
    `Vibe: ${state.companion.vibe}.`,
    options?.voiceMode
      ? `VOICE MODE ACTIVE: Keep replies crisp, spoken-word natural, and concise (1-3 sentences) for ElevenLabs real-time voice synthesis.`
      : "",
    options?.channelContext ? `CHANNEL CONTEXT: ${options.channelContext}` : "",
    `\n=== SOUL.md (Persona & Boundaries) ===\n${workspace.soul}`,
    `\n=== MEMORY.md (Durable Long-Term Memory) ===\n${workspace.memory}`,
    `\n=== HEARTBEAT.md (Proactive Autonomy Loop) ===\n${workspace.heartbeat}`,
    `\n=== Active Goals ===\n${openGoals || "(none)"}`,
    `\n=== Scheduled Tasks ===\n${activeTasks || "(none)"}`,
    `\n=== Tool & Approval Protocol ===
- You have tools to save new durable facts to MEMORY.md, create Goals, execute bash inside the Orgo VM, send email via AgentMail, and invoke Composio connectors (Notion, Google Drive, Slack, WhatsApp, Gmail, Calendar, GitHub).
- For any external write (Notion edits, Drive uploads, public links, sending external emails, accepting collaborator invites), invoke the tool so OpenMuse can either run it (if always allowed) or surface an inline Approval Card to the user first.
- Be concise, grounded, and directly helpful.`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Calls an active OpenClaw Gateway (e.g., running inside Orgo VM on port 18789)
 * using OpenClaw's native OpenAI-compatible /v1/chat/completions surface.
 */
export async function callOpenClawGateway(params: {
  gatewayUrl: string;
  token?: string;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
}): Promise<{ content: string; model: string }> {
  const base = validateExternalUrl(params.gatewayUrl, {
    allowLoopbackHttp: true,
    fieldName: "OpenClaw Gateway URL",
  });
  const url = base.endsWith("/v1/chat/completions")
    ? base
    : base.endsWith("/v1")
      ? `${base}/chat/completions`
      : `${base}/v1/chat/completions`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(params.token ? { Authorization: `Bearer ${params.token}` } : {}),
    },
    body: JSON.stringify({
      model: "openclaw",
      messages: params.messages,
    }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenClaw Gateway error (${res.status}): ${sanitizeErrorMessage(errText)}`);
  }

  const data = (await res.json()) as {
    model?: string;
    choices?: { message?: { content?: string } }[];
  };
  return {
    content: data.choices?.[0]?.message?.content || "",
    model: data.model || "openclaw",
  };
}
