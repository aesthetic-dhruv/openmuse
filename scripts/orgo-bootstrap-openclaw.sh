#!/usr/bin/env bash
# ==============================================================================
# OpenMuse -> Orgo VM OpenClaw Bootstrapper
# Installs Node 24+, OpenClaw Gateway, Meta Muse Spark 1.3 config, and
# SOUL.md / MEMORY.md / HEARTBEAT.md inside an always-on Orgo Cloud VM.
# ==============================================================================
set -euo pipefail

CONFIG_FILE="${OPENMUSE_BOOTSTRAP_CONFIG_FILE:-}"
GATEWAY_PORT="${OPENCLAW_GATEWAY_PORT:-18789}"

echo "[OpenMuse] Checking Node.js runtime (requires >=24)..."
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - || true
  sudo apt-get install -y nodejs || true
fi

echo "[OpenMuse] Ensuring OpenClaw is installed..."
if ! command -v openclaw >/dev/null 2>&1; then
  npm install -g openclaw@latest || sudo npm install -g openclaw@latest
fi

mkdir -p "$HOME/.openclaw/workspace"
chmod 700 "$HOME/.openclaw"

echo "[OpenMuse] Writing OpenClaw Gateway config (Meta Muse Spark 1.3 + HTTP API)..."
umask 077
GATEWAY_PORT="$(node -e '
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");

const cfgFile = process.env.OPENMUSE_BOOTSTRAP_CONFIG_FILE || "";
let cfg = {};
if (cfgFile && fs.existsSync(cfgFile)) {
  cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8"));
}

const gatewayPort = Number(cfg.gatewayPort || process.env.OPENCLAW_GATEWAY_PORT || 18789) || 18789;
const gatewayToken = String(cfg.gatewayToken || process.env.OPENCLAW_GATEWAY_TOKEN || "").trim();
if (!gatewayToken) {
  console.error("[OpenMuse] ERROR: OPENCLAW_GATEWAY_TOKEN must be set (no hardcoded fallback).");
  process.exit(1);
}

const llmBaseUrl = String(cfg.llmBaseUrl || process.env.LLM_BASE_URL || "https://ai-gateway.vercel.sh/v1").trim();
const llmModel = String(cfg.llmModel || process.env.LLM_MODEL || "meta/muse-spark-1.3").trim();
const llmApiKey = String(cfg.llmApiKey || process.env.LLM_API_KEY || "").trim();

const workspaceDir = path.join(os.homedir(), ".openclaw", "workspace");
const openclawConfig = {
  models: {
    mode: "merge",
    providers: {
      openmuse: {
        name: "Meta Spark Gateway",
        baseUrl: llmBaseUrl,
        apiKey: llmApiKey,
        api: "openai-completions",
        models: [
          {
            id: llmModel,
            name: "Meta Muse Spark 1.3",
          },
        ],
      },
    },
  },
  agents: {
    defaults: {
      workspace: workspaceDir,
      model: {
        primary: `openmuse/${llmModel}`,
      },
    },
  },
  gateway: {
    port: gatewayPort,
    mode: "local",
    auth: {
      token: gatewayToken,
    },
    http: {
      endpoints: {
        chatCompletions: {
          enabled: true,
        },
      },
    },
  },
};

const outPath = path.join(os.homedir(), ".openclaw", "openclaw.json");
const tmpPath = `${outPath}.${crypto.randomBytes(6).toString("hex")}.tmp`;
fs.writeFileSync(tmpPath, JSON.stringify(openclawConfig, null, 2) + "\n", { mode: 0o600 });
fs.chmodSync(tmpPath, 0o600);
fs.renameSync(tmpPath, outPath);
process.stdout.write(String(gatewayPort));
')"

echo "[OpenMuse] Validating OpenClaw config..."
openclaw config validate

echo "[OpenMuse] Starting persistent OpenClaw Gateway daemon on port $GATEWAY_PORT..."
pkill -f "openclaw-gateway|openclaw gateway" >/dev/null 2>&1 || true
sleep 1
nohup openclaw gateway --port "$GATEWAY_PORT" > "$HOME/.openclaw/gateway.log" 2>&1 </dev/null &
sleep 3
echo "[OpenMuse] OpenClaw Gateway PID: $(pgrep -f 'openclaw-gateway|openclaw gateway' | head -n1 || echo 'starting')"
