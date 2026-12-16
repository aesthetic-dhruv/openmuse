import { sanitizeErrorMessage, validateVoiceId } from "./security";

export const ELEVENLABS_PRESET_VOICES = [
  { id: "JBFqnCBsd6RMkjVDRZzb", name: "George", vibe: "Calm, warm, steady narrator" },
  { id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah", vibe: "Clear, crisp co-host" },
  { id: "IKne3meq5aSn9XLyUdCD", name: "Charlie", vibe: "Natural conversational builder" },
  { id: "Xb7hH8MSUJpSbSDYk0k2", name: "Alice", vibe: "Confident, editorial clarity" },
  { id: "nPczCjzI2devNBz1zQrb", name: "Brian", vibe: "Deep, grounded companion" },
] as const;

export function getElevenLabsApiKey(): string {
  return process.env.ELEVENLABS_API_KEY || "";
}

/**
 * Generates a short-lived signed WebRTC/WebSocket URL for ElevenLabs Conversational AI
 * so the frontend @elevenlabs/react SDK never exposes ELEVENLABS_API_KEY.
 */
export async function getConversationalSignedUrl(agentId: string): Promise<{
  signedUrl: string;
  agentId: string;
}> {
  const apiKey = getElevenLabsApiKey();
  if (!apiKey) {
    throw new Error("ELEVENLABS_API_KEY is not configured.");
  }
  const res = await fetch(
    `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`,
    {
      method: "GET",
      headers: { "xi-api-key": apiKey },
      signal: AbortSignal.timeout(20_000),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`ElevenLabs ConvAI signed URL error (${res.status}): ${sanitizeErrorMessage(errText)}`);
  }
  const data = (await res.json()) as { signed_url: string };
  return { signedUrl: data.signed_url, agentId };
}

/**
 * Synthesizes speech using ElevenLabs Eleven Flash v2.5 (ultra-low latency) or Multilingual v2.
 */
export async function synthesizeElevenLabsSpeech(params: {
  text: string;
  voiceId?: string;
  modelId?: string;
}): Promise<Buffer> {
  const apiKey = getElevenLabsApiKey();
  if (!apiKey) {
    throw new Error("ELEVENLABS_API_KEY is not configured.");
  }
  const voiceId = validateVoiceId(
    params.voiceId || process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb"
  );
  const modelId = params.modelId || "eleven_flash_v2_5";

  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: params.text,
        model_id: modelId,
        voice_settings: {
          stability: 0.48,
          similarity_boost: 0.78,
          style: 0.12,
          use_speaker_boost: true,
        },
      }),
      signal: AbortSignal.timeout(45_000),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`ElevenLabs TTS failed (${res.status}): ${sanitizeErrorMessage(errText)}`);
  }
  const arr = await res.arrayBuffer();
  return Buffer.from(arr);
}

/**
 * Transcribes recorded audio via ElevenLabs Scribe STT API (/v1/speech-to-text).
 */
export async function transcribeElevenLabsAudio(
  audioBuffer: Buffer,
  filename = "voice.webm",
  mimeType = "audio/webm"
): Promise<string> {
  const apiKey = getElevenLabsApiKey();
  if (!apiKey) {
    throw new Error("ELEVENLABS_API_KEY is not configured.");
  }

  const form = new FormData();
  const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType });
  form.append("file", blob, filename);
  form.append("model_id", "scribe_v1");

  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
    },
    body: form,
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`ElevenLabs STT failed (${res.status}): ${sanitizeErrorMessage(errText)}`);
  }
  const data = (await res.json()) as { text?: string };
  return (data.text || "").trim();
}
