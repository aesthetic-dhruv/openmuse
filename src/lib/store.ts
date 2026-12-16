import fs from "node:fs";
import path from "node:path";
import type {
  IntegrationStatus,
  LlmProvider,
  OpenClawWorkspaceFiles,
  OpenMuseState,
} from "./types";
import { sanitizeEnvValue, validateEnvKey } from "./security";

const DATA_DIR = path.join(process.cwd(), "data");
const STATE_PATH = path.join(DATA_DIR, "openmuse-state.json");
const EXAMPLE_WORKSPACE_DIR = path.join(DATA_DIR, "workspace.example");
const WORKSPACE_DIR = path.resolve(
  process.cwd(),
  process.env.OPENCLAW_WORKSPACE_DIR || "./data/workspace"
);

function writeFileSecureAtomic(filePath: string, content: string, mode = 0o600) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, { encoding: "utf8", mode });
  try {
    fs.chmodSync(tmpPath, mode);
  } catch {
    // Ignore on filesystems without POSIX chmod
  }
  fs.renameSync(tmpPath, filePath);
}

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, "podcasts"), { recursive: true });
}

function formatShortDate(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const yy = String(d.getFullYear()).slice(-2);
  return `${mm}.${dd}.${yy}`;
}

export function getWorkspaceDir(): string {
  ensureDirs();
  return WORKSPACE_DIR;
}

export function readWorkspaceFiles(): OpenClawWorkspaceFiles {
  ensureDirs();
  const today = formatShortDate(new Date());
  const readOne = (filename: string, fallback: string) => {
    const p = path.join(WORKSPACE_DIR, filename);
    if (!fs.existsSync(p)) {
      const examplePath = path.join(EXAMPLE_WORKSPACE_DIR, filename);
      const seed = fs.existsSync(examplePath)
        ? fs.readFileSync(examplePath, "utf8")
        : fallback;
      writeFileSecureAtomic(p, seed, 0o600);
      return { content: seed, date: today };
    }
    const stat = fs.statSync(p);
    return {
      content: fs.readFileSync(p, "utf8"),
      date: formatShortDate(stat.mtime),
    };
  };

  const soul = readOne("SOUL.md", "# SOUL.md\n\nCalm and steady personal companion.");
  const memory = readOne("MEMORY.md", "# MEMORY.md\n\n_No memories stored yet._");
  const heartbeat = readOne("HEARTBEAT.md", "# HEARTBEAT.md\n\n_No scheduled heartbeat rules yet._");

  return {
    soul: soul.content,
    soulUpdatedAt: soul.date,
    memory: memory.content,
    memoryUpdatedAt: memory.date,
    heartbeat: heartbeat.content,
    heartbeatUpdatedAt: heartbeat.date,
  };
}

export function writeWorkspaceFile(
  kind: "soul" | "memory" | "heartbeat",
  content: string
): OpenClawWorkspaceFiles {
  ensureDirs();
  const filename =
    kind === "soul" ? "SOUL.md" : kind === "memory" ? "MEMORY.md" : "HEARTBEAT.md";
  writeFileSecureAtomic(path.join(WORKSPACE_DIR, filename), content, 0o600);
  return readWorkspaceFiles();
}

export function appendMemoryFact(fact: string): OpenClawWorkspaceFiles {
  const files = readWorkspaceFiles();
  const trimmed = fact.trim();
  if (!trimmed || files.memory.includes(trimmed)) return files;
  const stamp = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const updated = `${files.memory.trimEnd()}\n- **(${stamp})** ${trimmed}\n`;
  return writeWorkspaceFile("memory", updated);
}

/**
 * Clean from-scratch initial state — zero pre-populated personal data.
 */
export function createInitialState(): OpenMuseState {
  const provider = (process.env.LLM_PROVIDER as LlmProvider) || "vercel-ai-gateway";
  return {
    companion: {
      name: "Muse",
      vibe: "Calm and steady",
      emoji: "✦",
      avatarUrl: "/assets/design/companion-headshot.svg",
      standingAvatarUrl: "/assets/design/companion-standing.svg",
      voiceId: process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb",
      voiceName: "George (Calm & Warm)",
      cohostVoiceId: process.env.ELEVENLABS_COHOST_VOICE_ID || "EXAVITQu4vr4xnSDxMaL",
    },
    settings: {
      llmProvider: provider,
      llmModel: process.env.LLM_MODEL || "meta/muse-spark-1.3",
      customBaseUrl: process.env.CUSTOM_LLM_BASE_URL || "",
      openclawGatewayUrl: process.env.OPENCLAW_GATEWAY_URL || "",
      orgoComputerId: process.env.ORGO_COMPUTER_ID || "",
      orgoWorkspaceName: process.env.ORGO_WORKSPACE_ID || "openmuse",
      orgoStatus: process.env.ORGO_COMPUTER_ID ? "connected" : "disconnected",
      composioEntityId: process.env.COMPOSIO_ENTITY_ID || "openmuse-user",
      composioAlwaysAllow: [],
      agentMailInboxId: process.env.AGENTMAIL_INBOX_ID || "",
      elevenLabsAgentId: process.env.ELEVENLABS_AGENT_ID || "",
      elevenLabsVoiceId: process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb",
      elevenLabsCohostVoiceId:
        process.env.ELEVENLABS_COHOST_VOICE_ID || "EXAVITQu4vr4xnSDxMaL",
      feedPrompt:
        "Make me a feed about my interests. Keep the tone clear and direct. Ensure it is quick to skim. Try to avoid clickbait.",
      feedSyncPodcast: false,
      invitesRemaining: 3,
    },
    threads: [
      {
        id: "main-chat",
        title: "Main chat",
        kind: "main",
        updatedAt: "New",
        messages: [],
      },
      {
        id: "ch-whatsapp",
        title: "WhatsApp",
        kind: "channel",
        channelType: "whatsapp",
        channelMeta: "Connect WhatsApp via Composio in Settings",
        sharedMemory: true,
        updatedAt: "Not connected",
        messages: [],
      },
    ],
    pendingApprovals: [],
    approvalsHistory: [],
    scheduledTasks: [],
    activityLog: [],
    emails: [],
    feedItems: [],
    ideas: [],
    goals: [],
    podcasts: [],
    spaces: [],
    documents: [],
    media: [],
  };
}

export function loadState(): OpenMuseState {
  ensureDirs();
  if (!fs.existsSync(STATE_PATH)) {
    const init = createInitialState();
    saveState(init);
    return init;
  }
  try {
    const raw = fs.readFileSync(STATE_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<OpenMuseState>;
    const defaults = createInitialState();
    return {
      ...defaults,
      ...parsed,
      companion: { ...defaults.companion, ...(parsed.companion || {}) },
      settings: { ...defaults.settings, ...(parsed.settings || {}) },
    };
  } catch {
    const init = createInitialState();
    saveState(init);
    return init;
  }
}

export function saveState(state: OpenMuseState): OpenMuseState {
  ensureDirs();
  writeFileSecureAtomic(STATE_PATH, JSON.stringify(state, null, 2), 0o600);
  return state;
}

export function updateState(updater: (state: OpenMuseState) => void): OpenMuseState {
  const state = loadState();
  updater(state);
  return saveState(state);
}

export function saveEnvSecrets(updates: Record<string, string>) {
  const envPath = path.join(process.cwd(), ".env.local");
  const existing: Record<string, string> = {};
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq > 0) {
        const key = trimmed.slice(0, eq).trim();
        const val = trimmed.slice(eq + 1).trim();
        if (validateEnvKey(key)) {
          existing[key] = val;
        }
      }
    }
  }
  for (const [k, v] of Object.entries(updates)) {
    if (!validateEnvKey(k)) {
      throw new Error(`Invalid environment variable key: ${k}`);
    }
    if (v !== undefined && v !== "") {
      const cleanVal = sanitizeEnvValue(v);
      existing[k] = cleanVal;
      process.env[k] = cleanVal;
    }
  }
  const body = Object.entries(existing)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  writeFileSecureAtomic(envPath, body + "\n", 0o600);
}

export function getIntegrationStatus(state: OpenMuseState): IntegrationStatus {
  const provider = state.settings.llmProvider;
  const llmKey =
    provider === "vercel-ai-gateway"
      ? process.env.AI_GATEWAY_API_KEY
      : provider === "openrouter"
        ? process.env.OPENROUTER_API_KEY
        : provider === "meta-direct"
          ? process.env.META_AI_API_KEY
          : provider === "openclaw-gateway"
            ? process.env.OPENCLAW_GATEWAY_TOKEN
            : process.env.CUSTOM_LLM_API_KEY;

  const baseUrl =
    provider === "vercel-ai-gateway"
      ? "https://ai-gateway.vercel.sh/v1"
      : provider === "openrouter"
        ? "https://openrouter.ai/api/v1"
        : provider === "meta-direct"
          ? "https://api.meta.ai/v1"
          : provider === "openclaw-gateway"
            ? state.settings.openclawGatewayUrl || process.env.OPENCLAW_GATEWAY_URL || "http://127.0.0.1:18789/v1"
            : state.settings.customBaseUrl || process.env.CUSTOM_LLM_BASE_URL || "";

  return {
    llm: {
      configured: Boolean(llmKey),
      provider,
      model: state.settings.llmModel || "meta/muse-spark-1.3",
      baseUrl,
    },
    openclaw: {
      configured: Boolean(
        state.settings.openclawGatewayUrl || process.env.OPENCLAW_GATEWAY_URL
      ),
      gatewayUrl:
        state.settings.openclawGatewayUrl ||
        process.env.OPENCLAW_GATEWAY_URL ||
        "http://127.0.0.1:18789",
      workspaceDir: process.env.OPENCLAW_WORKSPACE_DIR || "./data/workspace",
    },
    orgo: {
      configured: Boolean(process.env.ORGO_API_KEY),
      computerId: state.settings.orgoComputerId || process.env.ORGO_COMPUTER_ID || "",
      workspace: state.settings.orgoWorkspaceName || process.env.ORGO_WORKSPACE_ID || "openmuse",
      status: state.settings.orgoStatus,
    },
    composio: {
      configured: Boolean(process.env.COMPOSIO_API_KEY),
      entityId: state.settings.composioEntityId || process.env.COMPOSIO_ENTITY_ID || "openmuse-user",
    },
    agentmail: {
      configured: Boolean(process.env.AGENTMAIL_API_KEY),
      inboxId: state.settings.agentMailInboxId || process.env.AGENTMAIL_INBOX_ID || "",
    },
    elevenlabs: {
      configured: Boolean(process.env.ELEVENLABS_API_KEY),
      hasAgentId: Boolean(
        state.settings.elevenLabsAgentId || process.env.ELEVENLABS_AGENT_ID
      ),
      voiceId: state.settings.elevenLabsVoiceId || state.companion.voiceId,
    },
  };
}
