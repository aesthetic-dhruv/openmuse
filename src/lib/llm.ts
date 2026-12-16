import OpenAI from "openai";
import type { LlmProvider, RuntimeSettings } from "./types";
import { validateExternalUrl } from "./security";

export interface ResolvedLlmConfig {
  provider: LlmProvider;
  model: string;
  baseURL: string;
  apiKey: string;
  extraHeaders?: Record<string, string>;
}

export const META_SPARK_MODELS = [
  {
    id: "meta/muse-spark-1.3",
    label: "Meta Muse Spark 1.3 (Latest · 1M Context)",
    providerHint: "vercel-ai-gateway",
  },
  {
    id: "meta/muse-spark-1.3-contributor",
    label: "Meta Muse Spark 1.3 Contributor",
    providerHint: "vercel-ai-gateway",
  },
  {
    id: "meta/muse-spark-open",
    label: "Meta Muse Spark Open (Open-Weight)",
    providerHint: "openrouter",
  },
  {
    id: "meta:muse-spark-1.3",
    label: "Meta Muse Spark 1.3 (Meta Direct API)",
    providerHint: "meta-direct",
  },
  {
    id: "openclaw",
    label: "OpenClaw Gateway Default Agent",
    providerHint: "openclaw-gateway",
  },
] as const;

export function resolveLlmConfig(settings: RuntimeSettings): ResolvedLlmConfig | null {
  const provider = settings.llmProvider || "vercel-ai-gateway";
  const model = settings.llmModel || "meta/muse-spark-1.3";

  if (provider === "vercel-ai-gateway") {
    const apiKey = process.env.AI_GATEWAY_API_KEY || "";
    if (!apiKey) return null;
    return {
      provider,
      model,
      baseURL: "https://ai-gateway.vercel.sh/v1",
      apiKey,
    };
  }

  if (provider === "openrouter") {
    const apiKey = process.env.OPENROUTER_API_KEY || "";
    if (!apiKey) return null;
    return {
      provider,
      model,
      baseURL: "https://openrouter.ai/api/v1",
      apiKey,
      extraHeaders: {
        "HTTP-Referer": "https://openmuse.local",
        "X-Title": "OpenMuse",
      },
    };
  }

  if (provider === "meta-direct") {
    const apiKey = process.env.META_AI_API_KEY || "";
    if (!apiKey) return null;
    return {
      provider,
      model: model.includes(":") ? model : model.replace("meta/", "meta:"),
      baseURL: "https://api.meta.ai/v1",
      apiKey,
    };
  }

  if (provider === "openclaw-gateway") {
    const rawGw = (settings.openclawGatewayUrl || process.env.OPENCLAW_GATEWAY_URL || "").trim();
    if (!rawGw) return null;
    const gw = validateExternalUrl(rawGw, {
      allowLoopbackHttp: true,
      fieldName: "OpenClaw Gateway URL",
    });
    const token = (process.env.OPENCLAW_GATEWAY_TOKEN || "").trim();
    if (!token) return null;
    return {
      provider,
      model: "openclaw",
      baseURL: gw.endsWith("/v1") ? gw : `${gw}/v1`,
      apiKey: token,
    };
  }

  // Custom OpenAI-compatible gateway (Nous Research Portal, OpenCode, Hermes, local vLLM/Ollama)
  // Never fall back to AI_GATEWAY_API_KEY so Vercel credentials are never sent to third-party endpoints.
  const rawBaseURL = (settings.customBaseUrl || process.env.CUSTOM_LLM_BASE_URL || "").trim();
  const apiKey = (process.env.CUSTOM_LLM_API_KEY || "").trim();
  if (!rawBaseURL || !apiKey) return null;
  const baseURL = validateExternalUrl(rawBaseURL, {
    allowLoopbackHttp: true,
    fieldName: "Custom LLM Base URL",
  });
  return {
    provider: "custom",
    model,
    baseURL,
    apiKey,
  };
}

export function createLlmClient(config: ResolvedLlmConfig): OpenAI {
  return new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseURL,
    defaultHeaders: config.extraHeaders,
  });
}

export async function generateStructuredJson<T>(
  settings: RuntimeSettings,
  systemPrompt: string,
  userPrompt: string
): Promise<T | null> {
  const cfg = resolveLlmConfig(settings);
  if (!cfg) return null;
  const client = createLlmClient(cfg);
  const res = await client.chat.completions.create({
    model: cfg.model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.5,
  });
  const text = res.choices[0]?.message?.content || "";
  const match = text.match(/```json\s*([\s\S]*?)```/) || text.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
  if (!match) return null;
  return JSON.parse(match[1]) as T;
}
