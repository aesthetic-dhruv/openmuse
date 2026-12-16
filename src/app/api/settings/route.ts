import { NextResponse } from "next/server";
import {
  getIntegrationStatus,
  loadState,
  saveEnvSecrets,
  saveState,
} from "@/lib/store";
import type { CompanionProfile, LlmProvider, RuntimeSettings } from "@/lib/types";
import {
  sanitizeEnvValue,
  sanitizeErrorMessage,
  validateExternalUrl,
  validateSafeAssetUrl,
  validateSlugOrId,
  validateVoiceId,
} from "@/lib/security";

const ALLOWED_PROVIDERS = new Set<LlmProvider>([
  "vercel-ai-gateway",
  "openrouter",
  "meta-direct",
  "openclaw-gateway",
  "custom",
]);

const ALLOWED_SECRET_KEYS = new Set([
  "AI_GATEWAY_API_KEY",
  "OPENROUTER_API_KEY",
  "META_AI_API_KEY",
  "CUSTOM_LLM_BASE_URL",
  "CUSTOM_LLM_API_KEY",
  "OPENCLAW_GATEWAY_URL",
  "OPENCLAW_GATEWAY_TOKEN",
  "ORGO_API_KEY",
  "ORGO_WORKSPACE_ID",
  "ORGO_COMPUTER_ID",
  "COMPOSIO_API_KEY",
  "COMPOSIO_ENTITY_ID",
  "AGENTMAIL_API_KEY",
  "AGENTMAIL_INBOX_ID",
  "ELEVENLABS_API_KEY",
  "ELEVENLABS_AGENT_ID",
  "ELEVENLABS_VOICE_ID",
  "ELEVENLABS_COHOST_VOICE_ID",
  "LLM_PROVIDER",
  "LLM_MODEL",
]);

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      companion?: Partial<CompanionProfile>;
      settings?: Partial<RuntimeSettings>;
      secrets?: Record<string, string>;
    };

    const state = loadState();

    if (body.companion && typeof body.companion === "object") {
      const c = body.companion;
      if (typeof c.name === "string" && c.name.trim()) {
        state.companion.name = c.name.trim().slice(0, 64);
      }
      if (typeof c.vibe === "string") {
        state.companion.vibe = c.vibe.trim().slice(0, 120);
      }
      if (typeof c.emoji === "string") {
        state.companion.emoji = c.emoji.trim().slice(0, 16);
      }
      if (typeof c.avatarUrl === "string" && c.avatarUrl.trim()) {
        state.companion.avatarUrl = validateSafeAssetUrl(c.avatarUrl);
      }
      if (typeof c.standingAvatarUrl === "string" && c.standingAvatarUrl.trim()) {
        state.companion.standingAvatarUrl = validateSafeAssetUrl(c.standingAvatarUrl);
      }
      if (typeof c.voiceId === "string" && c.voiceId.trim()) {
        state.companion.voiceId = validateVoiceId(c.voiceId);
      }
      if (typeof c.voiceName === "string" && c.voiceName.trim()) {
        state.companion.voiceName = c.voiceName.trim().slice(0, 80);
      }
      if (typeof c.cohostVoiceId === "string" && c.cohostVoiceId.trim()) {
        state.companion.cohostVoiceId = validateVoiceId(c.cohostVoiceId);
      }
    }

    if (body.settings && typeof body.settings === "object") {
      const s = body.settings;
      if (s.llmProvider !== undefined) {
        if (!ALLOWED_PROVIDERS.has(s.llmProvider)) {
          return NextResponse.json({ error: "Invalid LLM provider." }, { status: 400 });
        }
        state.settings.llmProvider = s.llmProvider;
      }
      if (typeof s.llmModel === "string" && s.llmModel.trim()) {
        state.settings.llmModel = sanitizeEnvValue(s.llmModel).slice(0, 120);
      }
      if (typeof s.customBaseUrl === "string") {
        state.settings.customBaseUrl = s.customBaseUrl.trim()
          ? validateExternalUrl(s.customBaseUrl, {
              allowLoopbackHttp: true,
              fieldName: "Custom LLM Base URL",
            })
          : "";
      }
      if (typeof s.openclawGatewayUrl === "string") {
        state.settings.openclawGatewayUrl = s.openclawGatewayUrl.trim()
          ? validateExternalUrl(s.openclawGatewayUrl, {
              allowLoopbackHttp: true,
              fieldName: "OpenClaw Gateway URL",
            })
          : "";
      }
      if (typeof s.orgoComputerId === "string") {
        state.settings.orgoComputerId = s.orgoComputerId.trim()
          ? validateSlugOrId(s.orgoComputerId, "Orgo computer ID", 128)
          : "";
      }
      if (typeof s.orgoWorkspaceName === "string" && s.orgoWorkspaceName.trim()) {
        state.settings.orgoWorkspaceName = validateSlugOrId(
          s.orgoWorkspaceName,
          "Orgo workspace name",
          64
        );
      }
      if (typeof s.composioEntityId === "string" && s.composioEntityId.trim()) {
        state.settings.composioEntityId = validateSlugOrId(
          s.composioEntityId,
          "Composio entity ID",
          128
        );
      }
      if (typeof s.agentMailInboxId === "string") {
        state.settings.agentMailInboxId = sanitizeEnvValue(s.agentMailInboxId).slice(0, 254);
      }
      if (typeof s.elevenLabsAgentId === "string") {
        state.settings.elevenLabsAgentId = s.elevenLabsAgentId.trim()
          ? validateSlugOrId(s.elevenLabsAgentId, "ElevenLabs Agent ID", 128)
          : "";
      }
      if (typeof s.elevenLabsVoiceId === "string" && s.elevenLabsVoiceId.trim()) {
        state.settings.elevenLabsVoiceId = validateVoiceId(s.elevenLabsVoiceId);
      }
      if (typeof s.elevenLabsCohostVoiceId === "string" && s.elevenLabsCohostVoiceId.trim()) {
        state.settings.elevenLabsCohostVoiceId = validateVoiceId(s.elevenLabsCohostVoiceId);
      }
      if (typeof s.feedPrompt === "string") {
        state.settings.feedPrompt = s.feedPrompt.trim().slice(0, 2000);
      }
      if (typeof s.feedSyncPodcast === "boolean") {
        state.settings.feedSyncPodcast = s.feedSyncPodcast;
      }
    }

    if (body.secrets && typeof body.secrets === "object" && Object.keys(body.secrets).length > 0) {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(body.secrets)) {
        if (!ALLOWED_SECRET_KEYS.has(k) || typeof v !== "string") continue;
        const trimmed = v.trim();
        if (!trimmed) continue;

        if (k === "CUSTOM_LLM_BASE_URL" || k === "OPENCLAW_GATEWAY_URL") {
          clean[k] = validateExternalUrl(trimmed, {
            allowLoopbackHttp: true,
            fieldName: k,
          });
        } else if (k === "LLM_PROVIDER") {
          if (!ALLOWED_PROVIDERS.has(trimmed as LlmProvider)) {
            return NextResponse.json({ error: "Invalid LLM_PROVIDER secret value." }, { status: 400 });
          }
          clean[k] = trimmed;
        } else {
          clean[k] = sanitizeEnvValue(trimmed);
        }
      }
      if (Object.keys(clean).length > 0) {
        saveEnvSecrets(clean);
      }
    }

    saveState(state);
    return NextResponse.json({
      companion: state.companion,
      settings: state.settings,
      integrations: getIntegrationStatus(state),
    });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err) },
      { status: 400 }
    );
  }
}
