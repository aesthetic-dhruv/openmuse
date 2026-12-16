import { NextResponse } from "next/server";
import { loadState } from "@/lib/store";
import { synthesizeElevenLabsSpeech } from "@/lib/elevenlabs";
import { sanitizeErrorMessage, validateVoiceId } from "@/lib/security";

const MAX_TTS_CHARS = 4_000;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { text: string; voiceId?: string };
    if (typeof body.text !== "string" || !body.text.trim()) {
      return NextResponse.json({ error: "Missing text" }, { status: 400 });
    }
    const text = body.text.trim();
    if (text.length > MAX_TTS_CHARS) {
      return NextResponse.json(
        { error: `Text exceeds ${MAX_TTS_CHARS} character limit.` },
        { status: 400 }
      );
    }

    const state = loadState();
    const rawVoiceId =
      (typeof body.voiceId === "string" && body.voiceId.trim()) ||
      state.settings.elevenLabsVoiceId ||
      state.companion.voiceId;
    const voiceId = validateVoiceId(rawVoiceId);

    const audio = await synthesizeElevenLabsSpeech({
      text,
      voiceId,
    });
    return new NextResponse(new Uint8Array(audio), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err) },
      { status: 500 }
    );
  }
}
