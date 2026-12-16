import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { loadState, saveState } from "@/lib/store";
import { generateStructuredJson } from "@/lib/llm";
import { getElevenLabsApiKey, synthesizeElevenLabsSpeech } from "@/lib/elevenlabs";
import { sanitizeErrorMessage } from "@/lib/security";
import type { PodcastEpisode } from "@/lib/types";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      showName?: string;
      topic?: string;
      cadence?: string;
      synthesizeAudio?: boolean;
    };
    const state = loadState();
    const showName = body.showName?.trim() || "Daily Briefing";
    const dateStr = new Date().toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });

    const feedSummary = state.feedItems
      .slice(0, 4)
      .map((f) => `- ${f.title}: ${f.linkLabel}${f.bodyAfterLink}`)
      .join("\n");

    const scriptObj = await generateStructuredJson<{
      title: string;
      summary: string;
      lines: { speaker: "Host" | "Alex"; text: string }[];
    }>(
      state.settings,
      `Write a punchy two-host podcast episode between ${state.companion.name} and Alex (6-8 short conversational lines total). Return JSON: { "title": string, "summary": string, "lines": [{ "speaker": "Host" | "Alex", "text": string }] }.`,
      `Show: ${showName} (${dateStr})\nFocus: ${body.topic || state.settings.feedPrompt}\nRecent Feed:\n${feedSummary}`
    );

    const lines = scriptObj?.lines?.length
      ? scriptObj.lines
      : [
          {
            speaker: "Host" as const,
            text: `Welcome to ${showName} for ${dateStr}. I'm ${state.companion.name}, here with Alex.`,
          },
          {
            speaker: "Alex" as const,
            text: `Today we're covering ${body.topic || "your latest Feed highlights and topics of interest"}.`,
          },
          {
            speaker: "Host" as const,
            text: `Connect Meta Muse Spark 1.3 and ElevenLabs in Settings to generate fully custom narrated daily episodes automatically.`,
          },
        ];

    const id = `pod-${Date.now()}`;
    let audioUrl: string | undefined;

    if (body.synthesizeAudio !== false && getElevenLabsApiKey()) {
      const buffers: Buffer[] = [];
      for (const line of lines.slice(0, 8)) {
        const voiceId =
          line.speaker === "Alex"
            ? state.settings.elevenLabsCohostVoiceId
            : state.settings.elevenLabsVoiceId;
        const buf = await synthesizeElevenLabsSpeech({ text: line.text, voiceId });
        buffers.push(buf);
      }
      const combined = Buffer.concat(buffers);
      const audioPath = path.join(process.cwd(), "data", "podcasts", `${id}.mp3`);
      fs.mkdirSync(path.dirname(audioPath), { recursive: true });
      fs.writeFileSync(audioPath, combined, { mode: 0o600 });
      audioUrl = `/api/podcasts/audio/${id}`;
    }

    const nextNum = (state.podcasts[0]?.number || 0) + 1;
    const episode: PodcastEpisode = {
      id,
      number: nextNum,
      title: scriptObj?.title || `${showName}: ${dateStr}`,
      description:
        scriptObj?.summary ||
        `${state.companion.name} and Alex cover ${body.topic || "today's curated stories from your Feed"}.`,
      durationLabel: audioUrl ? "2 min" : "5 min",
      durationSeconds: audioUrl ? 120 : 300,
      coverImage: "/assets/design/podcast-cover-1.svg",
      audioUrl,
      script: lines
        .map((l) => `${l.speaker === "Alex" ? "Alex" : state.companion.name}: ${l.text}`)
        .join("\n"),
      publishedAt: new Date().toISOString(),
    };

    state.podcasts.unshift(episode);
    state.activityLog.unshift({
      id: `al-${Date.now()}`,
      title: `Generated podcast: ${episode.title}`,
      summary: audioUrl
        ? "Synthesized two-host ElevenLabs audio & updated RSS feed"
        : "Drafted two-host script (add ELEVENLABS_API_KEY for MP3 synthesis)",
      timeLabel: "Just now",
      status: "completed",
    });
    saveState(state);

    return NextResponse.json({ episode, podcasts: state.podcasts });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err) },
      { status: 500 }
    );
  }
}
