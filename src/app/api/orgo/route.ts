import { NextResponse } from "next/server";
import { loadState, readWorkspaceFiles, saveState } from "@/lib/store";
import {
  bootstrapOpenClawOnOrgo,
  captureOrgoScreenshot,
  connectOrgoComputer,
  getOrgoVmStatus,
  runOrgoBash,
  syncWorkspaceToOrgo,
} from "@/lib/orgo";
import { sanitizeErrorMessage, validateSlugOrId } from "@/lib/security";

const MAX_BASH_COMMAND_LENGTH = 8_000;

function pickSafeOrgoInfo(info: Record<string, unknown> | null | undefined) {
  if (!info || typeof info !== "object") return undefined;
  return {
    id: typeof info.id === "string" ? info.id : undefined,
    name: typeof info.name === "string" ? info.name : undefined,
    project_name: typeof info.project_name === "string" ? info.project_name : undefined,
    status: typeof info.status === "string" ? info.status : undefined,
    os: typeof info.os === "string" ? info.os : undefined,
    ram: typeof info.ram === "number" ? info.ram : undefined,
    cpu: typeof info.cpu === "number" ? info.cpu : undefined,
    region: typeof info.region === "string" ? info.region : undefined,
    created_at: typeof info.created_at === "string" ? info.created_at : undefined,
  };
}

export async function GET() {
  const state = loadState();
  const status = await getOrgoVmStatus(state.settings);
  return NextResponse.json(status);
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      action: "provision" | "bootstrap" | "bash" | "screenshot" | "sync";
      command?: string;
      workspaceName?: string;
      computerId?: string;
    };

    const state = loadState();
    if (typeof body.workspaceName === "string" && body.workspaceName.trim()) {
      state.settings.orgoWorkspaceName = validateSlugOrId(
        body.workspaceName,
        "Orgo workspace name",
        64
      );
    }
    if (typeof body.computerId === "string") {
      state.settings.orgoComputerId = body.computerId.trim()
        ? validateSlugOrId(body.computerId, "Orgo computer ID", 128)
        : "";
    }

    if (body.action === "provision") {
      const pc = await connectOrgoComputer(state.settings);
      const info = await pc.status();
      state.settings.orgoComputerId = info.id || pc.computerId;
      state.settings.orgoStatus = "connected";
      saveState(state);
      return NextResponse.json({
        connected: true,
        computerId: state.settings.orgoComputerId,
        info: pickSafeOrgoInfo(info as unknown as Record<string, unknown>),
      });
    }

    if (body.action === "bootstrap") {
      const files = readWorkspaceFiles();
      const res = await bootstrapOpenClawOnOrgo(state.settings, files);
      state.settings.orgoComputerId = res.computerId;
      state.settings.orgoStatus = "connected";
      state.activityLog.unshift({
        id: `al-${Date.now()}`,
        title: "Bootstrapped OpenClaw inside Orgo VM",
        summary: `Synced SOUL.md, MEMORY.md, HEARTBEAT.md on ${res.computerId}`,
        timeLabel: "Just now",
        status: "completed",
      });
      saveState(state);
      return NextResponse.json({ ok: true, ...res });
    }

    if (body.action === "sync") {
      const files = readWorkspaceFiles();
      const res = await syncWorkspaceToOrgo(state.settings, files);
      return NextResponse.json(res);
    }

    if (body.action === "bash") {
      const cmd =
        typeof body.command === "string" && body.command.trim()
          ? body.command.trim()
          : "uname -a && ls -la ~/.openclaw/workspace";
      if (cmd.length > MAX_BASH_COMMAND_LENGTH) {
        return NextResponse.json(
          { error: `Command exceeds ${MAX_BASH_COMMAND_LENGTH} character limit.` },
          { status: 400 }
        );
      }
      const res = await runOrgoBash(state.settings, cmd);
      state.settings.orgoComputerId = res.computerId;
      state.settings.orgoStatus = "connected";
      saveState(state);
      return NextResponse.json({ ok: true, ...res });
    }

    if (body.action === "screenshot") {
      const res = await captureOrgoScreenshot(state.settings);
      return NextResponse.json({ ok: true, ...res });
    }

    return NextResponse.json({ error: "Unknown Orgo action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err) },
      { status: 500 }
    );
  }
}
