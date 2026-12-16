import { NextResponse } from "next/server";
import { transcribeElevenLabsAudio } from "@/lib/elevenlabs";
import { sanitizeErrorMessage } from "@/lib/security";

const MAX_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("audio");
    if (!file || !(file instanceof Blob)) {
      return NextResponse.json({ error: "Missing audio blob" }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "Audio blob is empty" }, { status: 400 });
    }
    if (file.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "Audio upload exceeds 15 MB limit." },
        { status: 413 }
      );
    }
    const mime = (file.type || "audio/webm").toLowerCase();
    if (!mime.startsWith("audio/") && mime !== "video/webm" && mime !== "application/octet-stream") {
      return NextResponse.json(
        { error: "Unsupported audio content type." },
        { status: 415 }
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const text = await transcribeElevenLabsAudio(buf, "recording.webm", mime);
    return NextResponse.json({ text });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err) },
      { status: 500 }
    );
  }
}
