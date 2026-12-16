import { NextResponse } from "next/server";
import { loadState } from "@/lib/store";
import { getConversationalSignedUrl, getElevenLabsApiKey } from "@/lib/elevenlabs";
import { sanitizeErrorMessage } from "@/lib/security";

export async function GET() {
  const state = loadState();
  const apiKey = getElevenLabsApiKey();
  const agentId = state.settings.elevenLabsAgentId || process.env.ELEVENLABS_AGENT_ID || "";

  if (!apiKey) {
    return NextResponse.json(
      {
        mode: "browser-fallback",
        configured: false,
        reason: "ELEVENLABS_API_KEY not configured yet.",
      },
      { status: 200 }
    );
  }

  if (!agentId) {
    return NextResponse.json(
      {
        mode: "tts-stt-duplex",
        configured: true,
        voiceId: state.settings.elevenLabsVoiceId || state.companion.voiceId,
        reason: "Using ElevenLabs STT + Meta Spark 1.3 + ElevenLabs Flash TTS loop (add ELEVENLABS_AGENT_ID for native WebRTC ConvAI).",
      },
      { status: 200 }
    );
  }

  try {
    const { signedUrl } = await getConversationalSignedUrl(agentId);
    return NextResponse.json({
      mode: "convai-webrtc",
      configured: true,
      agentId,
      signedUrl,
    });
  } catch (err) {
    return NextResponse.json(
      {
        mode: "tts-stt-duplex",
        configured: true,
        error: sanitizeErrorMessage(err),
      },
      { status: 200 }
    );
  }
}
