"use client";

import React, { useEffect, useState } from "react";
import type {
  IntegrationStatus,
  LlmProvider,
  RuntimeSettings,
  ScheduledTask,
} from "@/lib/types";
import type { ConnectorCatalogItem } from "@/lib/composio";
import { ELEVENLABS_PRESET_VOICES } from "@/lib/elevenlabs";
import { META_SPARK_MODELS } from "@/lib/llm";
import { PlusIcon } from "./icons";

interface SettingsViewProps {
  settings: RuntimeSettings;
  integrations: IntegrationStatus;
  scheduledTasks: ScheduledTask[];
  onSaveSettings: (payload: {
    settings?: Partial<RuntimeSettings>;
    secrets?: Record<string, string>;
  }) => Promise<void>;
  onOpenWorkspaceEditor: (kind: "soul" | "memory" | "heartbeat") => void;
  onRunTask: (taskId?: string) => Promise<void>;
}

type SettingsTab =
  | "models"
  | "orgo"
  | "composio"
  | "voice"
  | "agentmail"
  | "tasks";

export function SettingsView({
  settings,
  integrations,
  scheduledTasks,
  onSaveSettings,
  onOpenWorkspaceEditor,
  onRunTask,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>("models");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Local editable form fields
  const [llmProvider, setLlmProvider] = useState<LlmProvider>(settings.llmProvider);
  const [llmModel, setLlmModel] = useState(settings.llmModel);
  const [customBaseUrl, setCustomBaseUrl] = useState(settings.customBaseUrl);
  const [openclawGatewayUrl, setOpenclawGatewayUrl] = useState(settings.openclawGatewayUrl);
  const [orgoComputerId, setOrgoComputerId] = useState(settings.orgoComputerId);
  const [orgoWorkspaceName, setOrgoWorkspaceName] = useState(settings.orgoWorkspaceName);
  const [agentMailInboxId, setAgentMailInboxId] = useState(settings.agentMailInboxId);
  const [elevenLabsAgentId, setElevenLabsAgentId] = useState(settings.elevenLabsAgentId);
  const [elevenLabsVoiceId, setElevenLabsVoiceId] = useState(settings.elevenLabsVoiceId);

  // Secret key inputs (write-only; saved safely to .env.local on server)
  const [secrets, setSecrets] = useState<Record<string, string>>({});

  // Live Orgo VM console state
  const [orgoBusy, setOrgoBusy] = useState(false);
  const [orgoOutput, setOrgoOutput] = useState("");
  const [orgoCmd, setOrgoCmd] = useState("uname -sr && ls -la ~/.openclaw/workspace");
  const [orgoShot, setOrgoShot] = useState<string | null>(null);

  // Live Composio connectors
  const [connectors, setConnectors] = useState<ConnectorCatalogItem[]>([]);
  const [composioLive, setComposioLive] = useState(false);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const refreshComposio = async () => {
    try {
      const res = await fetch("/api/composio");
      if (res.ok) {
        const data = (await res.json()) as {
          live: boolean;
          connectors: ConnectorCatalogItem[];
        };
        setConnectors(data.connectors || []);
        setComposioLive(Boolean(data.live));
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    refreshComposio();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings({
        settings: {
          llmProvider,
          llmModel,
          customBaseUrl,
          openclawGatewayUrl,
          orgoComputerId,
          orgoWorkspaceName,
          agentMailInboxId,
          elevenLabsAgentId,
          elevenLabsVoiceId,
        },
        secrets: {
          ...secrets,
          LLM_PROVIDER: llmProvider,
          LLM_MODEL: llmModel,
          ORGO_COMPUTER_ID: orgoComputerId,
          ORGO_WORKSPACE_ID: orgoWorkspaceName,
          AGENTMAIL_INBOX_ID: agentMailInboxId,
          ELEVENLABS_AGENT_ID: elevenLabsAgentId,
          ELEVENLABS_VOICE_ID: elevenLabsVoiceId,
          OPENCLAW_GATEWAY_URL: openclawGatewayUrl,
          CUSTOM_LLM_BASE_URL: customBaseUrl,
        },
      });
      setSecrets({});
      await refreshComposio();
      flash("Saved configuration & persisted keys to .env.local");
    } finally {
      setSaving(false);
    }
  };

  const callOrgo = async (action: "provision" | "bootstrap" | "bash" | "screenshot" | "sync") => {
    setOrgoBusy(true);
    try {
      const res = await fetch("/api/orgo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          command: orgoCmd,
          workspaceName: orgoWorkspaceName,
          computerId: orgoComputerId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOrgoOutput(`Error: ${data.error || "Orgo request failed"}`);
        return;
      }
      if (data.computerId) setOrgoComputerId(data.computerId);
      if (data.dataUrl) {
        setOrgoShot(data.dataUrl);
        setOrgoOutput(`Captured live desktop screenshot from Orgo VM ${data.computerId}`);
      } else {
        setOrgoOutput(
          data.output || JSON.stringify(data, null, 2)
        );
      }
      flash(`Orgo VM ${action} completed`);
    } finally {
      setOrgoBusy(false);
    }
  };

  const handleConnectComposio = async (slug: string) => {
    const res = await fetch("/api/composio", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "connect", toolkit: slug }),
    });
    const data = await res.json();
    if (!res.ok) {
      flash(data.error || "Add COMPOSIO_API_KEY first");
      return;
    }
    if (typeof data.redirectUrl === "string") {
      try {
        const parsed = new URL(data.redirectUrl);
        if (parsed.protocol !== "https:") {
          flash("Blocked non-HTTPS OAuth redirect URL.");
          return;
        }
        window.open(parsed.toString(), "_blank", "noopener,noreferrer");
        flash(`Opened Composio OAuth window for ${slug}`);
      } catch {
        flash("Received malformed OAuth redirect URL.");
      }
    }
  };

  const handleCreateAgentMail = async () => {
    const res = await fetch("/api/agentmail", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_inbox", username: "openmuse-companion" }),
    });
    const data = await res.json();
    if (!res.ok) {
      flash(data.error || "Add AGENTMAIL_API_KEY first");
      return;
    }
    setAgentMailInboxId(data.inboxId);
    flash(`AgentMail inbox ready: ${data.inboxId}`);
  };

  const testElevenLabsVoice = async () => {
    const res = await fetch("/api/voice/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "Hey, this is your OpenMuse companion running on OpenClaw and Meta Muse Spark 1.3 via ElevenLabs voice.",
        voiceId: elevenLabsVoiceId,
      }),
    });
    if (!res.ok) {
      flash("Add ELEVENLABS_API_KEY to preview ElevenLabs Flash v2.5 voice");
      return;
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const audio = new Audio(objectUrl);
    audio.onended = () => URL.revokeObjectURL(objectUrl);
    audio.onerror = () => URL.revokeObjectURL(objectUrl);
    audio.play().catch(() => URL.revokeObjectURL(objectUrl));
    flash("Playing ElevenLabs voice sample...");
  };

  const navItems: { id: SettingsTab; label: string }[] = [
    { id: "models", label: "Models & Spark 1.3" },
    { id: "orgo", label: "Orgo VM & OpenClaw" },
    { id: "composio", label: "Composio Connectors" },
    { id: "voice", label: "ElevenLabs Voice" },
    { id: "agentmail", label: "AgentMail Inbox" },
    { id: "tasks", label: `Scheduled Tasks (${scheduledTasks.length})` },
  ];

  return (
    <div className="flex h-full min-w-0 flex-1 bg-[#181819]">
      {/* Settings Sidebar */}
      <div className="flex h-full w-[224px] shrink-0 flex-col gap-1.5 border-r border-[#2B2B2D] px-3.5 pt-[22px]">
        <span className="px-2.5 pb-3 text-[18px] font-semibold text-white">Settings</span>
        {navItems.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => setTab(n.id)}
            className={`flex h-[36px] w-full items-center rounded-[10px] px-2.5 text-left text-[14px] cursor-pointer ${
              tab === n.id
                ? "bg-[#262627] font-medium text-white"
                : "text-[#D4D4D8] hover:bg-[#222224]"
            }`}
          >
            {n.label}
          </button>
        ))}

        <div className="mt-4 border-t border-[#2B2B2D] pt-4">
          <span className="px-2.5 text-[11px] font-semibold tracking-[0.06em] text-[#6E7176]">
            OPENCLAW WORKSPACE
          </span>
          <div className="mt-2 flex flex-col gap-1">
            {(["soul", "memory", "heartbeat"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => onOpenWorkspaceEditor(k)}
                className="flex h-[32px] items-center justify-between rounded-[8px] px-2.5 text-[13px] text-[#93969B] hover:bg-[#222224] hover:text-white cursor-pointer"
              >
                <span style={{ fontFamily: "var(--font-mono)" }}>{k.toUpperCase()}.md</span>
                <span className="text-[11px] text-[#4591F7]">Edit</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Settings Canvas */}
      <div className="flex h-full min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-12 py-8">
        {toast && (
          <div className="rounded-[12px] border border-[#50AE3D]/40 bg-[#1B2B1D] px-4 py-2.5 text-[13px] text-[#95E883]">
            {toast}
          </div>
        )}

        {/* Overview Runtime Bar */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="flex flex-col gap-1 rounded-[16px] border border-[#343436] bg-[#28292B] p-4">
            <span className="text-[12px] text-[#93969B]">Reasoning &amp; Agent LLM</span>
            <span className="text-[15px] font-semibold text-white">{llmModel}</span>
            <span
              className={`text-[11px] ${
                integrations.llm.configured ? "text-[#50AE3D]" : "text-[#E5AE2B]"
              }`}
              style={{ fontFamily: "var(--font-mono)" }}
            >
              {integrations.llm.configured ? `Live · ${llmProvider}` : "Key needed · Local fallback"}
            </span>
          </div>
          <div className="flex flex-col gap-1 rounded-[16px] border border-[#343436] bg-[#28292B] p-4">
            <span className="text-[12px] text-[#93969B]">Orgo VM + OpenClaw Harness</span>
            <span className="text-[15px] font-semibold text-white">
              {orgoComputerId || "Ready to provision"}
            </span>
            <span
              className={`text-[11px] ${
                integrations.orgo.configured ? "text-[#50AE3D]" : "text-[#93969B]"
              }`}
              style={{ fontFamily: "var(--font-mono)" }}
            >
              {integrations.orgo.configured ? "Orgo SDK Active" : "Add ORGO_API_KEY"}
            </span>
          </div>
          <div className="flex flex-col gap-1 rounded-[16px] border border-[#343436] bg-[#28292B] p-4">
            <span className="text-[12px] text-[#93969B]">ElevenLabs + AgentMail + Composio</span>
            <span className="text-[15px] font-semibold text-white">
              {[
                integrations.elevenlabs.configured ? "Voice" : null,
                integrations.agentmail.configured ? "Mail" : null,
                integrations.composio.configured ? "MCP" : null,
              ]
                .filter(Boolean)
                .join(" · ") || "Configure below"}
            </span>
            <span className="text-[11px] text-[#4591F7]" style={{ fontFamily: "var(--font-mono)" }}>
              Full OpenMuse Stack
            </span>
          </div>
        </div>

        {/* TAB: MODELS & META SPARK 1.3 */}
        {tab === "models" && (
          <div className="flex max-w-[820px] flex-col gap-5 rounded-[18px] border border-[#2B2B2D] bg-[#202123] p-6">
            <div>
              <h2 className="text-[20px] font-semibold text-white">
                Meta Muse Spark 1.3 &amp; OpenClaw Model Gateway
              </h2>
              <p className="mt-1 text-[13px] text-[#93969B]">
                Plug in Meta&apos;s latest Muse Spark 1.3 via Vercel AI Gateway (recommended),
                OpenRouter, Meta Direct API, your Orgo OpenClaw Gateway, or Nous/Hermes/OpenCode.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">Gateway Provider</span>
                <select
                  value={llmProvider}
                  onChange={(e) => setLlmProvider(e.target.value as LlmProvider)}
                  className="h-[40px] rounded-[12px] bg-[#323232] px-3 text-[13.5px] text-white outline-none"
                >
                  <option value="vercel-ai-gateway">Vercel AI Gateway (ai-gateway.vercel.sh/v1)</option>
                  <option value="openrouter">OpenRouter (openrouter.ai/api/v1)</option>
                  <option value="meta-direct">Meta Model API Direct (api.meta.ai/v1)</option>
                  <option value="openclaw-gateway">OpenClaw Gateway (Orgo VM :18789)</option>
                  <option value="custom">Custom OpenAI-Compatible (Nous / Hermes / OpenCode)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">Meta Spark Model ID</span>
                <select
                  value={llmModel}
                  onChange={(e) => setLlmModel(e.target.value)}
                  className="h-[40px] rounded-[12px] bg-[#323232] px-3 text-[13.5px] text-white outline-none"
                >
                  {META_SPARK_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">
                  Vercel AI Gateway Key (AI_GATEWAY_API_KEY)
                </span>
                <input
                  type="password"
                  value={secrets.AI_GATEWAY_API_KEY || ""}
                  onChange={(e) => setSecrets((s) => ({ ...s, AI_GATEWAY_API_KEY: e.target.value }))}
                  placeholder={integrations.llm.configured && llmProvider === "vercel-ai-gateway" ? "•••••••• (configured)" : "vck_..."}
                  className="h-[40px] rounded-[12px] bg-[#323232] px-3.5 text-[13.5px] text-white placeholder-[#6E7176] outline-none"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">
                  OpenRouter Key (OPENROUTER_API_KEY)
                </span>
                <input
                  type="password"
                  value={secrets.OPENROUTER_API_KEY || ""}
                  onChange={(e) => setSecrets((s) => ({ ...s, OPENROUTER_API_KEY: e.target.value }))}
                  placeholder="sk-or-v1-..."
                  className="h-[40px] rounded-[12px] bg-[#323232] px-3.5 text-[13.5px] text-white placeholder-[#6E7176] outline-none"
                />
              </label>
            </div>

            {(llmProvider === "custom" || llmProvider === "openclaw-gateway") && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12px] font-medium text-[#93969B]">
                    {llmProvider === "openclaw-gateway"
                      ? "OpenClaw Gateway URL"
                      : "Custom Base URL (Nous / Hermes / OpenCode)"}
                  </span>
                  <input
                    type="text"
                    value={llmProvider === "openclaw-gateway" ? openclawGatewayUrl : customBaseUrl}
                    onChange={(e) =>
                      llmProvider === "openclaw-gateway"
                        ? setOpenclawGatewayUrl(e.target.value)
                        : setCustomBaseUrl(e.target.value)
                    }
                    placeholder="http://127.0.0.1:18789"
                    className="h-[40px] rounded-[12px] bg-[#323232] px-3.5 text-[13.5px] text-white placeholder-[#6E7176] outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12px] font-medium text-[#93969B]">
                    Gateway Token / API Key
                  </span>
                  <input
                    type="password"
                    value={
                      llmProvider === "openclaw-gateway"
                        ? secrets.OPENCLAW_GATEWAY_TOKEN || ""
                        : secrets.CUSTOM_LLM_API_KEY || ""
                    }
                    onChange={(e) =>
                      setSecrets((s) => ({
                        ...s,
                        [llmProvider === "openclaw-gateway"
                          ? "OPENCLAW_GATEWAY_TOKEN"
                          : "CUSTOM_LLM_API_KEY"]: e.target.value,
                      }))
                    }
                    placeholder="Bearer token..."
                    className="h-[40px] rounded-[12px] bg-[#323232] px-3.5 text-[13.5px] text-white placeholder-[#6E7176] outline-none"
                  />
                </label>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="h-[38px] rounded-full bg-[#4591F7] px-5 text-[13px] font-semibold text-white hover:bg-[#599DF8] cursor-pointer"
              >
                {saving ? "Saving..." : "Save Model Settings"}
              </button>
            </div>
          </div>
        )}

        {/* TAB: ORGO VM & OPENCLAW RUNTIME */}
        {tab === "orgo" && (
          <div className="flex max-w-[900px] flex-col gap-5 rounded-[18px] border border-[#2B2B2D] bg-[#202123] p-6">
            <div>
              <h2 className="text-[20px] font-semibold text-white">
                Orgo Cloud VM — Always-On OpenClaw Runtime
              </h2>
              <p className="mt-1 text-[13px] text-[#93969B]">
                Provision or attach an always-on Orgo Linux computer, install OpenClaw + Meta Muse
                Spark 1.3 inside it, sync SOUL.md / MEMORY.md / HEARTBEAT.md, and inspect its live desktop.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">ORGO_API_KEY</span>
                <input
                  type="password"
                  value={secrets.ORGO_API_KEY || ""}
                  onChange={(e) => setSecrets((s) => ({ ...s, ORGO_API_KEY: e.target.value }))}
                  placeholder={integrations.orgo.configured ? "•••••••• (configured)" : "sk_live_..."}
                  className="h-[40px] rounded-[12px] bg-[#323232] px-3.5 text-[13px] text-white placeholder-[#6E7176] outline-none"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">Workspace Name</span>
                <input
                  type="text"
                  value={orgoWorkspaceName}
                  onChange={(e) => setOrgoWorkspaceName(e.target.value)}
                  className="h-[40px] rounded-[12px] bg-[#323232] px-3.5 text-[13px] text-white outline-none"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">Computer ID (optional)</span>
                <input
                  type="text"
                  value={orgoComputerId}
                  onChange={(e) => setOrgoComputerId(e.target.value)}
                  placeholder="Auto-created on provision"
                  className="h-[40px] rounded-[12px] bg-[#323232] px-3.5 text-[13px] text-white placeholder-[#6E7176] outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleSave}
                className="h-[36px] rounded-full bg-[#424345] px-4 text-[13px] font-medium text-white hover:bg-[#525356] cursor-pointer"
              >
                Save Key
              </button>
              <button
                type="button"
                onClick={() => callOrgo("provision")}
                disabled={orgoBusy}
                className="h-[36px] rounded-full bg-[#4591F7] px-4 text-[13px] font-semibold text-white hover:bg-[#599DF8] cursor-pointer"
              >
                {orgoBusy ? "Working..." : "Provision / Connect Orgo VM"}
              </button>
              <button
                type="button"
                onClick={() => callOrgo("bootstrap")}
                disabled={orgoBusy}
                className="h-[36px] rounded-full bg-[#223A27] border border-[#50AE3D]/40 px-4 text-[13px] font-medium text-[#95E883] hover:bg-[#294730] cursor-pointer"
              >
                Bootstrap OpenClaw + Spark 1.3
              </button>
              <button
                type="button"
                onClick={() => callOrgo("sync")}
                disabled={orgoBusy}
                className="h-[36px] rounded-full bg-[#28292B] px-4 text-[13px] text-white hover:bg-[#343638] cursor-pointer"
              >
                Sync SOUL/MEMORY/HEARTBEAT
              </button>
              <button
                type="button"
                onClick={() => callOrgo("screenshot")}
                disabled={orgoBusy}
                className="h-[36px] rounded-full bg-[#28292B] px-4 text-[13px] text-white hover:bg-[#343638] cursor-pointer"
              >
                Capture VM Screen
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={orgoCmd}
                onChange={(e) => setOrgoCmd(e.target.value)}
                placeholder="Bash command to execute on Orgo VM..."
                className="h-[38px] flex-1 rounded-[12px] bg-[#141415] px-3.5 text-[12.5px] text-white outline-none"
                style={{ fontFamily: "var(--font-mono)" }}
              />
              <button
                type="button"
                onClick={() => callOrgo("bash")}
                disabled={orgoBusy}
                className="h-[38px] rounded-[12px] bg-[#424345] px-4 text-[12.5px] font-medium text-white hover:bg-[#525356] cursor-pointer"
              >
                Run Bash
              </button>
            </div>

            {orgoOutput && (
              <pre
                className="max-h-[200px] overflow-auto rounded-[12px] border border-[#2B2B2D] bg-[#141415] p-3.5 text-[12px] leading-[18px] text-[#D4D4D8]"
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {orgoOutput}
              </pre>
            )}
            {orgoShot && (
              <img
                src={orgoShot}
                alt="Orgo VM desktop"
                className="max-h-[340px] w-full rounded-[14px] border border-[#343436] object-contain bg-black"
              />
            )}
          </div>
        )}

        {/* TAB: COMPOSIO CONNECTORS */}
        {tab === "composio" && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-end justify-between gap-4 rounded-[18px] border border-[#2B2B2D] bg-[#202123] p-5">
              <div className="flex flex-1 flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">
                  COMPOSIO_API_KEY ({composioLive ? "Connected Live" : "Demo catalog until key added"})
                </span>
                <input
                  type="password"
                  value={secrets.COMPOSIO_API_KEY || ""}
                  onChange={(e) => setSecrets((s) => ({ ...s, COMPOSIO_API_KEY: e.target.value }))}
                  placeholder={integrations.composio.configured ? "•••••••• (configured)" : "ak_..."}
                  className="h-[40px] max-w-[420px] rounded-[12px] bg-[#323232] px-3.5 text-[13px] text-white placeholder-[#6E7176] outline-none"
                />
              </div>
              <button
                type="button"
                onClick={handleSave}
                className="flex h-[38px] items-center gap-1.5 rounded-full bg-[#4591F7] px-5 text-[13px] font-semibold text-white cursor-pointer"
              >
                <PlusIcon size={14} />
                <span>Save &amp; Refresh Composio</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {connectors.map((c) => (
                <div
                  key={c.slug}
                  className="flex flex-col justify-between gap-3 rounded-[16px] border border-[#2B2B2D] bg-[#28292B] p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[15px] font-semibold text-white">{c.name}</span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-[7px] w-[7px] rounded-full ${
                          c.connected ? "bg-[#50AE3D]" : "bg-[#6E7176]"
                        }`}
                      />
                      <span
                        className={`text-[12px] ${
                          c.connected ? "text-[#50AE3D]" : "text-[#93969B]"
                        }`}
                      >
                        {c.statusLabel}
                      </span>
                    </div>
                  </div>
                  <span className="text-[12.5px] leading-[18px] text-[#93969B]">
                    {c.description}
                  </span>
                  <div className="flex items-center justify-between pt-1">
                    <span
                      className="text-[11px] text-[#6E7176]"
                      style={{ fontFamily: "var(--font-mono)" }}
                    >
                      {c.defaultPolicy}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleConnectComposio(c.slug)}
                      className="rounded-full bg-[#424345] px-3 py-1 text-[11.5px] font-medium text-white hover:bg-[#525356] cursor-pointer"
                    >
                      {c.connected ? "Reconnect" : "Connect"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB: ELEVENLABS VOICE */}
        {tab === "voice" && (
          <div className="flex max-w-[820px] flex-col gap-5 rounded-[18px] border border-[#2B2B2D] bg-[#202123] p-6">
            <div>
              <h2 className="text-[20px] font-semibold text-white">ElevenLabs Voice Engine</h2>
              <p className="mt-1 text-[13px] text-[#93969B]">
                Powers Live Voice Call PiP (WebRTC Conversational AI or Flash v2.5 + Scribe STT),
                Hold-to-Talk dictation, and two-host AI podcasts.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">ELEVENLABS_API_KEY</span>
                <input
                  type="password"
                  value={secrets.ELEVENLABS_API_KEY || ""}
                  onChange={(e) => setSecrets((s) => ({ ...s, ELEVENLABS_API_KEY: e.target.value }))}
                  placeholder={integrations.elevenlabs.configured ? "•••••••• (configured)" : "sk_..."}
                  className="h-[40px] rounded-[12px] bg-[#323232] px-3.5 text-[13px] text-white placeholder-[#6E7176] outline-none"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">
                  Conversational AI Agent ID (optional WebRTC)
                </span>
                <input
                  type="text"
                  value={elevenLabsAgentId}
                  onChange={(e) => setElevenLabsAgentId(e.target.value)}
                  placeholder="agent_..."
                  className="h-[40px] rounded-[12px] bg-[#323232] px-3.5 text-[13px] text-white placeholder-[#6E7176] outline-none"
                />
              </label>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-[12px] font-medium text-[#93969B]">Companion Voice Model</span>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                {ELEVENLABS_PRESET_VOICES.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setElevenLabsVoiceId(v.id)}
                    className={`flex flex-col gap-0.5 rounded-[12px] border p-3 text-left cursor-pointer ${
                      elevenLabsVoiceId === v.id
                        ? "border-[#4591F7] bg-[#28292B]"
                        : "border-[#2B2B2D] bg-[#181819] hover:bg-[#222325]"
                    }`}
                  >
                    <span className="text-[14px] font-semibold text-white">{v.name}</span>
                    <span className="text-[11.5px] text-[#93969B]">{v.vibe}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={testElevenLabsVoice}
                className="h-[36px] rounded-full bg-[#424345] px-4 text-[13px] font-medium text-white hover:bg-[#525356] cursor-pointer"
              >
                Preview Voice Sample
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="h-[38px] rounded-full bg-[#4591F7] px-5 text-[13px] font-semibold text-white cursor-pointer"
              >
                Save Voice Settings
              </button>
            </div>
          </div>
        )}

        {/* TAB: AGENTMAIL */}
        {tab === "agentmail" && (
          <div className="flex max-w-[820px] flex-col gap-5 rounded-[18px] border border-[#2B2B2D] bg-[#202123] p-6">
            <div>
              <h2 className="text-[20px] font-semibold text-white">
                AgentMail — Companion Email Inbox
              </h2>
              <p className="mt-1 text-[13px] text-[#93969B]">
                Give your companion a real dedicated email inbox on agentmail.to to receive forwards,
                send updates, and reply back and forth inside the right Inspector Inbox tab.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">AGENTMAIL_API_KEY</span>
                <input
                  type="password"
                  value={secrets.AGENTMAIL_API_KEY || ""}
                  onChange={(e) => setSecrets((s) => ({ ...s, AGENTMAIL_API_KEY: e.target.value }))}
                  placeholder={integrations.agentmail.configured ? "•••••••• (configured)" : "am_..."}
                  className="h-[40px] rounded-[12px] bg-[#323232] px-3.5 text-[13px] text-white placeholder-[#6E7176] outline-none"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-[#93969B]">Inbox Address / ID</span>
                <input
                  type="text"
                  value={agentMailInboxId}
                  onChange={(e) => setAgentMailInboxId(e.target.value)}
                  placeholder="companion@agentmail.to"
                  className="h-[40px] rounded-[12px] bg-[#323232] px-3.5 text-[13px] text-white outline-none"
                />
              </label>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={handleCreateAgentMail}
                className="h-[36px] rounded-full bg-[#424345] px-4 text-[13px] font-medium text-white hover:bg-[#525356] cursor-pointer"
              >
                Auto-Create AgentMail Inbox
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="h-[38px] rounded-full bg-[#4591F7] px-5 text-[13px] font-semibold text-white cursor-pointer"
              >
                Save AgentMail Settings
              </button>
            </div>
          </div>
        )}

        {/* TAB: SCHEDULED TASKS */}
        {tab === "tasks" && (
          <div className="flex max-w-[820px] flex-col gap-4 rounded-[18px] border border-[#2B2B2D] bg-[#202123] p-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-[20px] font-semibold text-white">
                  OpenClaw Scheduled Tasks &amp; HEARTBEAT.md
                </h2>
                <p className="mt-1 text-[13px] text-[#93969B]">
                  Autonomous cron tasks executed by OpenClaw inside your Orgo VM.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRunTask(undefined)}
                className="h-[36px] rounded-full bg-[#4591F7] px-4 text-[13px] font-semibold text-white cursor-pointer"
              >
                Run HEARTBEAT Now
              </button>
            </div>

            <div className="flex flex-col gap-2.5">
              {scheduledTasks.length === 0 ? (
                <p className="text-[13px] text-[#6E7176]">
                  No scheduled cron tasks yet. Edit HEARTBEAT.md or trigger a heartbeat sweep above.
                </p>
              ) : (
                scheduledTasks.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-[14px] bg-[#28292B] p-4"
                  >
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[14.5px] font-semibold text-white">{t.title}</span>
                      <span className="text-[12.5px] text-[#93969B]">
                        {t.nextRunLabel} · {t.cadence} ({t.cronExpr})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRunTask(t.id)}
                      className="rounded-full bg-[#424345] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#525356] cursor-pointer"
                    >
                      Run now
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
