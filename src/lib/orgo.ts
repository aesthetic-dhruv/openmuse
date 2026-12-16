import fs from "node:fs";
import path from "node:path";
import { Computer } from "orgo";
import type { OpenClawWorkspaceFiles, RuntimeSettings } from "./types";
import { resolveLlmConfig } from "./llm";
import { saveEnvSecrets } from "./store";
import {
  generateSecureToken,
  sanitizeErrorMessage,
  validateExternalUrl,
} from "./security";

export interface OrgoStatusResult {
  connected: boolean;
  computerId: string;
  name?: string;
  status: string;
  os?: string;
  ram?: number;
  cpu?: number;
  url?: string;
  error?: string;
}

function getOrgoApiKey(): string {
  return process.env.ORGO_API_KEY || "";
}

export async function connectOrgoComputer(settings: RuntimeSettings): Promise<Computer> {
  const apiKey = getOrgoApiKey();
  if (!apiKey) {
    throw new Error("ORGO_API_KEY is not configured. Add it in Settings -> Orgo VM Runtime.");
  }

  const computerId = settings.orgoComputerId || process.env.ORGO_COMPUTER_ID;
  if (computerId) {
    return Computer.create({
      apiKey,
      computerId,
      verbose: false,
    });
  }

  return Computer.create({
    apiKey,
    workspace: settings.orgoWorkspaceName || process.env.ORGO_WORKSPACE_ID || "openmuse",
    name: "openmuse-agent-vm",
    ram: 4,
    cpu: 2,
    os: "linux",
    verbose: false,
  });
}

export async function getOrgoVmStatus(settings: RuntimeSettings): Promise<OrgoStatusResult> {
  const apiKey = getOrgoApiKey();
  const computerId = settings.orgoComputerId || process.env.ORGO_COMPUTER_ID || "";
  if (!apiKey) {
    return {
      connected: false,
      computerId,
      status: "unconfigured",
      error: "Add ORGO_API_KEY to provision or connect your always-on Orgo VM.",
    };
  }
  if (!computerId) {
    return {
      connected: false,
      computerId: "",
      status: "ready_to_provision",
    };
  }
  try {
    const pc = await connectOrgoComputer(settings);
    const info = await pc.status();
    return {
      connected: true,
      computerId: info.id || pc.computerId,
      name: info.name,
      status: info.status || "running",
      os: info.os,
      ram: info.ram,
      cpu: info.cpu,
      url: info.url,
    };
  } catch (err) {
    return {
      connected: false,
      computerId,
      status: "error",
      error: sanitizeErrorMessage(err),
    };
  }
}

export async function runOrgoBash(
  settings: RuntimeSettings,
  command: string
): Promise<{ computerId: string; output: string }> {
  const pc = await connectOrgoComputer(settings);
  const output = await pc.bash(command);
  return { computerId: pc.computerId, output };
}

export async function captureOrgoScreenshot(
  settings: RuntimeSettings
): Promise<{ computerId: string; dataUrl: string }> {
  const pc = await connectOrgoComputer(settings);
  const b64 = await pc.screenshotBase64();
  const clean = b64.startsWith("data:") ? b64 : `data:image/png;base64,${b64}`;
  return { computerId: pc.computerId, dataUrl: clean };
}

/**
 * Mirrors local OpenClaw SOUL.md, MEMORY.md, and HEARTBEAT.md directly into
 * ~/.openclaw/workspace inside the always-on Orgo VM.
 */
export async function syncWorkspaceToOrgo(
  settings: RuntimeSettings,
  files: OpenClawWorkspaceFiles
): Promise<{ synced: boolean; output: string }> {
  if (!getOrgoApiKey() || !(settings.orgoComputerId || process.env.ORGO_COMPUTER_ID)) {
    return { synced: false, output: "Orgo VM not connected; saved locally to data/workspace." };
  }
  const pc = await connectOrgoComputer(settings);
  const b64Soul = Buffer.from(files.soul, "utf8").toString("base64");
  const b64Mem = Buffer.from(files.memory, "utf8").toString("base64");
  const b64Hb = Buffer.from(files.heartbeat, "utf8").toString("base64");
  const cmd = [
    'mkdir -p "$HOME/.openclaw/workspace"',
    `echo "${b64Soul}" | base64 -d > "$HOME/.openclaw/workspace/SOUL.md"`,
    `echo "${b64Mem}" | base64 -d > "$HOME/.openclaw/workspace/MEMORY.md"`,
    `echo "${b64Hb}" | base64 -d > "$HOME/.openclaw/workspace/HEARTBEAT.md"`,
    'ls -la "$HOME/.openclaw/workspace"',
  ].join(" && ");
  const output = await pc.bash(cmd);
  return { synced: true, output };
}

/**
 * Installs & starts the OpenClaw Gateway daemon wired to Meta Muse Spark 1.3
 * inside the Orgo Cloud VM, and syncs SOUL.md / MEMORY.md / HEARTBEAT.md.
 */
export async function bootstrapOpenClawOnOrgo(
  settings: RuntimeSettings,
  files: OpenClawWorkspaceFiles
): Promise<{ computerId: string; output: string }> {
  const pc = await connectOrgoComputer(settings);
  const scriptPath = path.join(process.cwd(), "scripts", "orgo-bootstrap-openclaw.sh");
  const scriptContent = fs.readFileSync(scriptPath, "utf8");
  const scriptB64 = Buffer.from(scriptContent, "utf8").toString("base64");
  const llm = resolveLlmConfig(settings);

  // Never fall back to a hardcoded gateway token; generate & persist a strong random token if unset
  let gatewayToken = (process.env.OPENCLAW_GATEWAY_TOKEN || "").trim();
  if (!gatewayToken) {
    gatewayToken = generateSecureToken(32);
    saveEnvSecrets({ OPENCLAW_GATEWAY_TOKEN: gatewayToken });
  }

  const llmBaseUrl = validateExternalUrl(
    llm?.baseURL || "https://ai-gateway.vercel.sh/v1",
    { allowLoopbackHttp: true, fieldName: "LLM Base URL" }
  );

  // Encode all configuration as base64 JSON to prevent shell & JSON injection
  const configPayload = {
    gatewayPort: Number(process.env.OPENCLAW_GATEWAY_PORT || 18789) || 18789,
    gatewayToken,
    llmBaseUrl,
    llmModel: llm?.model || "meta/muse-spark-1.3",
    llmApiKey: llm?.apiKey || "",
  };
  const configB64 = Buffer.from(JSON.stringify(configPayload), "utf8").toString("base64");

  const runCmd = [
    'TMP_SCRIPT="$(mktemp)"',
    'TMP_CFG="$(mktemp)"',
    'trap \'rm -f "$TMP_SCRIPT" "$TMP_CFG"\' EXIT',
    'chmod 600 "$TMP_CFG" && chmod 700 "$TMP_SCRIPT"',
    `printf '%s' '${scriptB64}' | base64 -d > "$TMP_SCRIPT"`,
    `printf '%s' '${configB64}' | base64 -d > "$TMP_CFG"`,
    'OPENMUSE_BOOTSTRAP_CONFIG_FILE="$TMP_CFG" bash "$TMP_SCRIPT"',
  ].join(" && ");

  const bootOut = await pc.bash(runCmd);
  const syncRes = await syncWorkspaceToOrgo(
    { ...settings, orgoComputerId: pc.computerId },
    files
  );
  return {
    computerId: pc.computerId,
    output: `${bootOut}\n--- Workspace Sync ---\n${syncRes.output}`,
  };
}
