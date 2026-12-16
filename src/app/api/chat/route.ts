import { NextResponse } from "next/server";
import type OpenAI from "openai";
import {
  appendMemoryFact,
  loadState,
  readWorkspaceFiles,
  saveState,
} from "@/lib/store";
import { createLlmClient, resolveLlmConfig } from "@/lib/llm";
import { buildOpenClawSystemPrompt, callOpenClawGateway } from "@/lib/openclaw";
import { runOrgoBash, syncWorkspaceToOrgo } from "@/lib/orgo";
import { executeComposioAction } from "@/lib/composio";
import { sendAgentMailMessage } from "@/lib/agentmail";
import { sanitizeErrorMessage, validateEmailAddress } from "@/lib/security";
import type { ChatMessage, PendingApproval, ToolTrace } from "@/lib/types";

const MAX_CHAT_CONTENT_LENGTH = 32_000;

const AGENT_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "save_memory",
      description:
        "Persist an important durable fact, preference, date, or project update into OpenClaw MEMORY.md.",
      parameters: {
        type: "object",
        properties: {
          fact: { type: "string", description: "Concise factual memory entry." },
        },
        required: ["fact"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_goal",
      description: "Add a tracked Goal item to the user's Goals list.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          description: { type: "string" },
        },
        required: ["title", "description"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_orgo_bash",
      description:
        "Run a bash command inside the always-on Orgo Cloud VM where OpenClaw runs (requires user approval unless always allowed).",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Shell command to execute on the Orgo VM." },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "composio_execute_action",
      description:
        "Invoke a connected external app action via Composio (e.g., NOTION_APPEND_BLOCK_CHILDREN, GOOGLEDRIVE_UPLOAD_FILE, SLACK_SEND_MESSAGE, GMAIL_SEND_EMAIL). External write actions will be gated by an inline Approval Card unless always allowed.",
      parameters: {
        type: "object",
        properties: {
          toolkit: {
            type: "string",
            description: "Slug: notion, googledrive, gmail, slack, whatsapp, googlecalendar, github, youtube",
          },
          toolSlug: { type: "string", description: "Composio action slug" },
          title: { type: "string", description: "Human-readable action title for Approval Card" },
          description: { type: "string", description: "Clear explanation of what the companion wants to do" },
          arguments: { type: "object", description: "JSON arguments for the Composio tool" },
        },
        required: ["toolkit", "toolSlug", "title", "description"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "send_agentmail",
      description: "Send an email from the companion's AgentMail inbox (requires approval unless always allowed).",
      parameters: {
        type: "object",
        properties: {
          to: { type: "string" },
          subject: { type: "string" },
          text: { type: "string" },
        },
        required: ["to", "subject", "text"],
      },
    },
  },
];

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      threadId: string;
      content: string;
      viaVoice?: boolean;
      createSideChatTitle?: string;
    };

    if (typeof body.content !== "string" || !body.content.trim()) {
      return NextResponse.json({ error: "Message content is required." }, { status: 400 });
    }
    if (body.content.length > MAX_CHAT_CONTENT_LENGTH) {
      return NextResponse.json(
        { error: `Message exceeds ${MAX_CHAT_CONTENT_LENGTH} character limit.` },
        { status: 400 }
      );
    }

    const state = loadState();
    let thread = state.threads.find((t) => t.id === body.threadId);
    if (!thread) {
      thread = {
        id: body.threadId || `side-${Date.now()}`,
        title: body.createSideChatTitle || "New side chat",
        kind: "side",
        updatedAt: "Just now",
        messages: [],
      };
      state.threads.push(thread);
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: body.content.trim(),
      timestamp: nowTimeLabel(),
      viaVoice: Boolean(body.viaVoice),
    };
    thread.messages.push(userMsg);
    thread.updatedAt = "Just now";

    const workspace = readWorkspaceFiles();
    const systemPrompt = buildOpenClawSystemPrompt(state, workspace, {
      voiceMode: Boolean(body.viaVoice),
      channelContext:
        thread.kind === "channel"
          ? `${thread.title} (${thread.channelMeta || "Bridged channel"})`
          : undefined,
    });

    const historyMessages = thread.messages.slice(-18).map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    const toolTraces: ToolTrace[] = [];
    let createdApproval: PendingApproval | undefined;
    let assistantText = "";
    let usedModel = state.settings.llmModel || "meta/muse-spark-1.3";

    // Route 1: Direct OpenClaw Gateway if explicitly selected and configured
    if (
      state.settings.llmProvider === "openclaw-gateway" &&
      (state.settings.openclawGatewayUrl || process.env.OPENCLAW_GATEWAY_URL)
    ) {
      const gwUrl =
        state.settings.openclawGatewayUrl || process.env.OPENCLAW_GATEWAY_URL || "";
      const start = Date.now();
      const res = await callOpenClawGateway({
        gatewayUrl: gwUrl,
        token: process.env.OPENCLAW_GATEWAY_TOKEN,
        messages: [{ role: "system", content: systemPrompt }, ...historyMessages],
      });
      assistantText = res.content;
      usedModel = `openclaw (${res.model})`;
      toolTraces.push({
        id: `tr-${Date.now()}`,
        label: `OpenClaw Gateway · ${gwUrl}`,
        status: "done",
        durationMs: Date.now() - start,
      });
    } else {
      // Route 2: Meta Muse Spark 1.3 via Vercel AI Gateway / OpenRouter / Meta Direct / Custom
      const llmCfg = resolveLlmConfig(state.settings);
      if (llmCfg) {
        const client = createLlmClient(llmCfg);
        usedModel = llmCfg.model;

        const apiMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
          { role: "system", content: systemPrompt },
          ...historyMessages,
        ];

        const first = await client.chat.completions.create({
          model: llmCfg.model,
          messages: apiMessages,
          tools: AGENT_TOOLS,
          tool_choice: "auto",
          temperature: 0.65,
        });

        const choiceMsg = first.choices[0]?.message;
        const toolCalls = choiceMsg?.tool_calls || [];

        if (toolCalls.length > 0 && choiceMsg) {
          apiMessages.push(choiceMsg);
          for (const tc of toolCalls) {
            if (tc.type !== "function") continue;
            const fnName = tc.function.name;
            let parsedArgs: Record<string, unknown> = {};
            try {
              parsedArgs = JSON.parse(tc.function.arguments || "{}");
            } catch {
              parsedArgs = {};
            }
            const t0 = Date.now();

            if (fnName === "save_memory") {
              const fact = String(parsedArgs.fact || "");
              const updatedWs = appendMemoryFact(fact);
              await syncWorkspaceToOrgo(state.settings, updatedWs).catch(() => null);
              toolTraces.push({
                id: `tr-${Date.now()}-${Math.random()}`,
                label: `Updated OpenClaw MEMORY.md`,
                status: "done",
                detail: fact,
                durationMs: Date.now() - t0,
              });
              apiMessages.push({
                role: "tool",
                tool_call_id: tc.id,
                content: JSON.stringify({ saved: true, fact }),
              });
            } else if (fnName === "create_goal") {
              const title = String(parsedArgs.title || "New goal");
              const description = String(parsedArgs.description || "");
              state.goals.unshift({
                id: `g-${Date.now()}`,
                title,
                description,
                completed: false,
                updatedAt: "Just now",
              });
              toolTraces.push({
                id: `tr-${Date.now()}-${Math.random()}`,
                label: `Added Goal: ${title}`,
                status: "done",
                durationMs: Date.now() - t0,
              });
              apiMessages.push({
                role: "tool",
                tool_call_id: tc.id,
                content: JSON.stringify({ created: true, title }),
              });
            } else if (fnName === "run_orgo_bash") {
              const cmd = String(parsedArgs.command || "pwd").slice(0, 8_000);
              const isOrgoAlwaysAllowed = state.settings.composioAlwaysAllow.includes("orgo");

              if (isOrgoAlwaysAllowed) {
                try {
                  const res = await runOrgoBash(state.settings, cmd);
                  toolTraces.push({
                    id: `tr-${Date.now()}-${Math.random()}`,
                    label: `Orgo VM bash · ${cmd.slice(0, 48)}`,
                    status: "done",
                    detail: res.output.slice(0, 260),
                    durationMs: Date.now() - t0,
                  });
                  apiMessages.push({
                    role: "tool",
                    tool_call_id: tc.id,
                    content: JSON.stringify({ output: res.output.slice(0, 3000) }),
                  });
                } catch (err) {
                  const msg = sanitizeErrorMessage(err);
                  toolTraces.push({
                    id: `tr-${Date.now()}-${Math.random()}`,
                    label: `Orgo VM bash (${msg.slice(0, 60)})`,
                    status: "error",
                    durationMs: Date.now() - t0,
                  });
                  apiMessages.push({
                    role: "tool",
                    tool_call_id: tc.id,
                    content: JSON.stringify({ error: msg }),
                  });
                }
              } else {
                const appr: PendingApproval = {
                  id: `appr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  threadId: thread.id,
                  toolName: "run_orgo_bash",
                  toolkit: "orgo",
                  title: "Run shell command inside Orgo VM",
                  description: `Command: ${cmd.slice(0, 240)}`,
                  args: { command: cmd },
                  status: "pending",
                  createdAt: "Just now",
                };
                state.pendingApprovals.unshift(appr);
                createdApproval = appr;
                apiMessages.push({
                  role: "tool",
                  tool_call_id: tc.id,
                  content: JSON.stringify({
                    status: "approval_required",
                    message:
                      "Surfaced inline Approval Card for Orgo VM bash execution. Wait for explicit user approval.",
                  }),
                });
              }
            } else if (fnName === "composio_execute_action") {
              const toolkit = String(parsedArgs.toolkit || "composio").toLowerCase();
              const toolSlug = String(parsedArgs.toolSlug || "ACTION");
              const title = String(parsedArgs.title || `Execute ${toolSlug}`);
              const description = String(parsedArgs.description || "");
              const actionArgs = (parsedArgs.arguments as Record<string, unknown>) || {};
              const isAlwaysAllowed = state.settings.composioAlwaysAllow.includes(toolkit);

              if (isAlwaysAllowed) {
                const execRes = await executeComposioAction(state.settings, toolSlug, actionArgs);
                state.approvalsHistory.unshift({
                  id: `ah-${Date.now()}`,
                  toolkit,
                  title,
                  description,
                  policy: "Always allowed",
                  timeAgo: "Just now",
                  toolName: toolSlug,
                });
                toolTraces.push({
                  id: `tr-${Date.now()}-${Math.random()}`,
                  label: `Composio (${toolkit}) · ${toolSlug}`,
                  status: "done",
                  durationMs: Date.now() - t0,
                });
                apiMessages.push({
                  role: "tool",
                  tool_call_id: tc.id,
                  content: JSON.stringify(execRes),
                });
              } else {
                const appr: PendingApproval = {
                  id: `appr-${Date.now()}`,
                  threadId: thread.id,
                  toolName: toolSlug,
                  toolkit,
                  title,
                  description,
                  args: actionArgs,
                  status: "pending",
                  createdAt: "Just now",
                };
                state.pendingApprovals.unshift(appr);
                createdApproval = appr;
                apiMessages.push({
                  role: "tool",
                  tool_call_id: tc.id,
                  content: JSON.stringify({
                    status: "approval_required",
                    message: "Surfaced inline Approval Card to the user. Wait for their approval.",
                  }),
                });
              }
            } else if (fnName === "send_agentmail") {
              let to = "";
              try {
                to = validateEmailAddress(String(parsedArgs.to || ""));
              } catch (err) {
                apiMessages.push({
                  role: "tool",
                  tool_call_id: tc.id,
                  content: JSON.stringify({ error: sanitizeErrorMessage(err) }),
                });
                continue;
              }
              const subject = String(parsedArgs.subject || "").slice(0, 240);
              const text = String(parsedArgs.text || "").slice(0, 20_000);
              const isMailAlwaysAllowed = state.settings.composioAlwaysAllow.includes("agentmail");

              if (isMailAlwaysAllowed) {
                const sent = await sendAgentMailMessage(state.settings, { to, subject, text });
                state.emails.unshift({
                  id: sent.messageId,
                  from: sent.inboxId,
                  to,
                  subject,
                  snippet: text.slice(0, 120),
                  body: text,
                  dateLabel: "Just now",
                  direction: "outbound",
                  verified: true,
                });
                toolTraces.push({
                  id: `tr-${Date.now()}-${Math.random()}`,
                  label: `AgentMail sent → ${to}`,
                  status: "done",
                  durationMs: Date.now() - t0,
                });
                apiMessages.push({
                  role: "tool",
                  tool_call_id: tc.id,
                  content: JSON.stringify(sent),
                });
              } else {
                const appr: PendingApproval = {
                  id: `appr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  threadId: thread.id,
                  toolName: "send_agentmail",
                  toolkit: "agentmail",
                  title: `Send email via AgentMail to ${to}`,
                  description: `Subject: "${subject || "(No subject)"}" — ${text.slice(0, 180)}`,
                  args: { to, subject, text },
                  status: "pending",
                  createdAt: "Just now",
                };
                state.pendingApprovals.unshift(appr);
                createdApproval = appr;
                apiMessages.push({
                  role: "tool",
                  tool_call_id: tc.id,
                  content: JSON.stringify({
                    status: "approval_required",
                    message:
                      "Surfaced inline Approval Card to confirm sending email via AgentMail. Wait for user approval.",
                  }),
                });
              }
            }
          }

          const followUp = await client.chat.completions.create({
            model: llmCfg.model,
            messages: apiMessages,
            temperature: 0.65,
          });
          assistantText =
            followUp.choices[0]?.message?.content ||
            "Done — check the action card above.";
        } else {
          assistantText = choiceMsg?.content || "Got it.";
        }
      } else {
        // Smart offline/setup response when no Meta Spark API key has been configured yet
        const lower = body.content.toLowerCase();
        if (lower.includes("notion") || lower.includes("drive") || lower.includes("upload")) {
          const appr: PendingApproval = {
            id: `appr-${Date.now()}`,
            threadId: thread.id,
            toolName: lower.includes("drive")
              ? "GOOGLEDRIVE_UPLOAD_FILE"
              : "NOTION_APPEND_BLOCK_CHILDREN",
            toolkit: lower.includes("drive") ? "googledrive" : "notion",
            title: lower.includes("drive")
              ? "Create or upload files that may be shared in Google Drive"
              : "Create, edit, move or duplicate pages and folders in Notion",
            description: `${state.companion.name} wants to carry out: "${body.content.trim()}" via your connected Composio workspace.`,
            args: { request: body.content.trim() },
            status: "pending",
            createdAt: "Just now",
          };
          state.pendingApprovals.unshift(appr);
          createdApproval = appr;
          assistantText =
            "I've staged that Composio action below for your sign-off. Approve once or always allow, and to connect live **Meta Muse Spark 1.3** responses, drop your `AI_GATEWAY_API_KEY` (Vercel AI Gateway) or `OPENROUTER_API_KEY` into **Settings → Models & Connectors**.";
        } else if (lower.includes("remember") || lower.includes("memory")) {
          appendMemoryFact(body.content.trim());
          toolTraces.push({
            id: `tr-${Date.now()}`,
            label: "Saved to local OpenClaw MEMORY.md",
            status: "done",
            durationMs: 18,
          });
          assistantText =
            "Saved that directly into your OpenClaw `MEMORY.md` file. Open the Identity tab (fingerprint icon) on the right drawer and click **MEMORY** to inspect or edit it live.";
        } else {
          assistantText = `Calm and steady — I heard you: "${body.content.trim()}". Your OpenClaw workspace (SOUL.md, MEMORY.md, HEARTBEAT.md) is loaded locally, and you can connect live **Meta Muse Spark 1.3** (\`meta/muse-spark-1.3\` via Vercel AI Gateway or OpenRouter), **Orgo VM**, **Composio**, **AgentMail**, and **ElevenLabs** in Settings (= icon at bottom-left).`;
        }
      }
    }

    const aiMsg: ChatMessage = {
      id: `a-${Date.now()}`,
      role: "assistant",
      content: assistantText,
      timestamp: nowTimeLabel(),
      toolTraces: toolTraces.length > 0 ? toolTraces : undefined,
      approvalId: createdApproval?.id,
    };
    thread.messages.push(aiMsg);
    saveState(state);

    return NextResponse.json({
      thread,
      message: aiMsg,
      pendingApproval: createdApproval || null,
      model: usedModel,
      workspace: readWorkspaceFiles(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err) },
      { status: 500 }
    );
  }
}
