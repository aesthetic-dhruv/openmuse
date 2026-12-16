import { NextResponse } from "next/server";
import { loadState, saveState } from "@/lib/store";
import { executeComposioAction } from "@/lib/composio";
import { runOrgoBash } from "@/lib/orgo";
import { sendAgentMailMessage } from "@/lib/agentmail";
import { sanitizeErrorMessage, validateEmailAddress } from "@/lib/security";

const VALID_DECISIONS = new Set(["deny", "allow_once", "always_allow"]);

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      approvalId: string;
      decision: "deny" | "allow_once" | "always_allow";
    };

    if (!body.approvalId || !VALID_DECISIONS.has(body.decision)) {
      return NextResponse.json({ error: "Invalid approval request." }, { status: 400 });
    }

    const state = loadState();
    const appr = state.pendingApprovals.find((a) => a.id === body.approvalId);
    if (!appr) {
      return NextResponse.json({ error: "Approval not found" }, { status: 404 });
    }
    if (appr.status !== "pending") {
      return NextResponse.json(
        { error: `Approval already finalized (${appr.status}).` },
        { status: 409 }
      );
    }

    if (body.decision === "deny") {
      appr.status = "denied";
      state.approvalsHistory.unshift({
        id: `ah-${Date.now()}`,
        toolkit: appr.toolkit,
        title: appr.title,
        description: appr.description,
        policy: "Denied",
        timeAgo: "Just now",
        toolName: appr.toolName,
      });
      saveState(state);
      return NextResponse.json({ approval: appr, approvalsHistory: state.approvalsHistory });
    }

    if (body.decision === "always_allow") {
      appr.status = "always_allowed";
      if (!state.settings.composioAlwaysAllow.includes(appr.toolkit)) {
        state.settings.composioAlwaysAllow.push(appr.toolkit);
      }
    } else {
      appr.status = "allowed_once";
    }

    let execResult = "";
    try {
      if (appr.toolkit === "orgo" && appr.toolName === "run_orgo_bash") {
        const command = String(appr.args.command || "").trim();
        if (!command) throw new Error("Empty Orgo bash command.");
        const res = await runOrgoBash(state.settings, command);
        execResult = `Orgo VM output: ${res.output.slice(0, 600)}`;
      } else if (appr.toolkit === "agentmail" && appr.toolName === "send_agentmail") {
        const to = validateEmailAddress(String(appr.args.to || ""));
        const subject = String(appr.args.subject || `Message from ${state.companion.name}`).slice(0, 240);
        const text = String(appr.args.text || "").slice(0, 20_000);
        const sent = await sendAgentMailMessage(state.settings, { to, subject, text });
        state.emails.unshift({
          id: sent.messageId,
          from: sent.inboxId,
          to,
          subject,
          snippet: text.slice(0, 120),
          body: text,
          dateLabel: "Just now",
          direction: "outbound",
          verified: true,
        });
        execResult = sent.live
          ? `Sent email via AgentMail to ${to}.`
          : `Queued email locally (add AGENTMAIL_API_KEY in Settings for live sending).`;
      } else {
        const res = await executeComposioAction(state.settings, appr.toolName, appr.args);
        execResult = res.live
          ? `Executed live via Composio (${appr.toolkit}).`
          : `Approved & simulated locally (add COMPOSIO_API_KEY in Settings for live execution).`;
      }
    } catch (err) {
      execResult = `Execution error: ${sanitizeErrorMessage(err)}`;
    }
    appr.result = execResult;

    state.approvalsHistory.unshift({
      id: `ah-${Date.now()}`,
      toolkit: appr.toolkit,
      title: appr.title,
      description: appr.description,
      policy: body.decision === "always_allow" ? "Always allowed" : "Allowed",
      timeAgo: "Just now",
      toolName: appr.toolName,
      result: execResult,
    });

    state.activityLog.unshift({
      id: `al-${Date.now()}`,
      title: appr.title,
      summary: execResult,
      timeLabel: "Just now",
      status: "completed",
    });

    saveState(state);
    return NextResponse.json({
      approval: appr,
      approvalsHistory: state.approvalsHistory,
      activityLog: state.activityLog,
    });
  } catch (err) {
    return NextResponse.json(
      { error: sanitizeErrorMessage(err) },
      { status: 500 }
    );
  }
}
