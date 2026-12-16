import { NextResponse } from "next/server";
import { loadState, readWorkspaceFiles, writeWorkspaceFile } from "@/lib/store";
import { syncWorkspaceToOrgo } from "@/lib/orgo";
import { sanitizeErrorMessage } from "@/lib/security";

const MAX_WORKSPACE_BYTES = 256 * 1024;

export async function GET() {
  const workspace = readWorkspaceFiles();
  return NextResponse.json({ workspace });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      kind: "soul" | "memory" | "heartbeat";
      content: string;
      syncOrgo?: boolean;
    };
    if (!["soul", "memory", "heartbeat"].includes(body.kind)) {
      return NextResponse.json({ error: "Invalid workspace file kind" }, { status: 400 });
    }
    if (typeof body.content !== "string") {
      return NextResponse.json({ error: "Workspace content must be a string." }, { status: 400 });
    }
    if (Buffer.byteLength(body.content, "utf8") > MAX_WORKSPACE_BYTES) {
      return NextResponse.json(
        { error: "Workspace file exceeds 256 KB size limit." },
        { status: 413 }
      );
    }
    const workspace = writeWorkspaceFile(body.kind, body.content);
    let orgoSync = { synced: false, output: "" };
    if (body.syncOrgo !== false) {
      try {
        const state = loadState();
        orgoSync = await syncWorkspaceToOrgo(state.settings, workspace);
      } catch (err) {
        orgoSync = {
          synced: false,
          output: sanitizeErrorMessage(err),
        };
      }
    }
    return NextResponse.json({ workspace, orgoSync });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err) },
      { status: 500 }
    );
  }
}
