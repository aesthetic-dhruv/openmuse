"use client";

import React, { useEffect, useState } from "react";
import { ConversationProvider } from "@elevenlabs/react";
import type {
  CompanionProfile,
  FeedItem,
  IdeaItem,
  InspectorTab,
  IntegrationStatus,
  LibrarySection,
  NavView,
  OpenClawWorkspaceFiles,
  OpenMuseState,
  RuntimeSettings,
} from "@/lib/types";
import { AppRail } from "./AppRail";
import { ChatView } from "./ChatView";
import { InspectorDrawer } from "./InspectorDrawer";
import { FeedView } from "./FeedView";
import { IdeasView } from "./IdeasView";
import { GoalsView } from "./GoalsView";
import { LibraryView } from "./LibraryView";
import { SpaceView } from "./SpaceView";
import { SettingsView } from "./SettingsView";
import { GlobalSearchModal } from "./GlobalSearchModal";
import {
  CreatePodcastModal,
  CreateSpaceModal,
  EditCompanionModal,
  FeedPromptModal,
  IdeaActionModal,
  InviteShareModal,
  WorkspaceEditorModal,
} from "./Modals";

interface OpenMuseAppProps {
  initialState: OpenMuseState;
  initialWorkspace: OpenClawWorkspaceFiles;
  initialIntegrations: IntegrationStatus;
}

export function OpenMuseApp({
  initialState,
  initialWorkspace,
  initialIntegrations,
}: OpenMuseAppProps) {
  const [state, setState] = useState<OpenMuseState>(initialState);
  const [workspace, setWorkspace] = useState<OpenClawWorkspaceFiles>(initialWorkspace);
  const [integrations, setIntegrations] = useState<IntegrationStatus>(initialIntegrations);

  // Navigation & shell UI state
  const [activeNav, setActiveNav] = useState<NavView>("chat");
  const [activeThreadId, setActiveThreadId] = useState<string>(
    initialState.threads[0]?.id || "main-chat"
  );
  const [activeLibrarySection, setActiveLibrarySection] = useState<LibrarySection>("podcasts");
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(
    initialState.spaces[2]?.id || initialState.spaces[0]?.id || null
  );
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("identity");

  // Voice call & live timer state
  const [callActive, setCallActive] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);

  // Busy flags
  const [sendingChat, setSendingChat] = useState(false);
  const [generatingFeed, setGeneratingFeed] = useState(false);
  const [refreshingIdeas, setRefreshingIdeas] = useState(false);
  const [refreshingSpace, setRefreshingSpace] = useState(false);

  // Modals
  const [searchOpen, setSearchOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [createSpaceOpen, setCreateSpaceOpen] = useState(false);
  const [createPodcastOpen, setCreatePodcastOpen] = useState(false);
  const [feedPromptOpen, setFeedPromptOpen] = useState(false);
  const [activeIdea, setActiveIdea] = useState<IdeaItem | null>(null);
  const [editorKind, setEditorKind] = useState<"soul" | "memory" | "heartbeat" | null>(null);
  const [editCompanionFocus, setEditCompanionFocus] = useState<"avatar" | "name" | "voice" | null>(
    null
  );

  // Cmd+K global search shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Voice call duration timer
  useEffect(() => {
    if (!callActive) {
      setCallSeconds(0);
      return;
    }
    const id = setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [callActive]);

  const callTimer = `${String(Math.floor(callSeconds / 60)).padStart(2, "0")}:${String(
    callSeconds % 60
  ).padStart(2, "0")}`;

  // Sync AgentMail when opening the Inbox tab
  const refreshEmails = async () => {
    try {
      const res = await fetch("/api/agentmail");
      if (res.ok) {
        const data = await res.json();
        setState((prev) => ({
          ...prev,
          emails: data.messages || prev.emails,
          settings: {
            ...prev.settings,
            agentMailInboxId: data.inboxId || prev.settings.agentMailInboxId,
          },
        }));
      }
    } catch {
      // ignore
    }
  };

  const handleSelectInspectorTab = (tab: InspectorTab) => {
    setInspectorTab(tab);
    if (tab === "inbox") {
      refreshEmails();
    }
  };

  // === Chat Actions ===
  const handleSendMessage = async (
    threadId: string,
    content: string,
    opts?: { viaVoice?: boolean }
  ) => {
    const optimisticId = `tmp-${Date.now()}`;
    const timeStr = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

    setState((prev) => ({
      ...prev,
      threads: prev.threads.map((t) =>
        t.id === threadId
          ? {
              ...t,
              updatedAt: "Just now",
              messages: [
                ...t.messages,
                {
                  id: optimisticId,
                  role: "user",
                  content,
                  timestamp: timeStr,
                  viaVoice: opts?.viaVoice,
                },
              ],
            }
          : t
      ),
    }));

    setSendingChat(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threadId, content, viaVoice: opts?.viaVoice }),
      });
      if (res.ok) {
        const data = await res.json();
        setState((prev) => ({
          ...prev,
          threads: prev.threads.map((t) => (t.id === data.thread.id ? data.thread : t)),
          pendingApprovals: data.pendingApproval
            ? [data.pendingApproval, ...prev.pendingApprovals]
            : prev.pendingApprovals,
        }));
        if (data.workspace) setWorkspace(data.workspace);
      } else {
        const errData = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        setState((prev) => ({
          ...prev,
          threads: prev.threads.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  messages: [
                    ...t.messages,
                    {
                      id: `err-${Date.now()}`,
                      role: "assistant",
                      content: `Connection error (${res.status}): ${errData.error || "Check your model API key in Settings."}`,
                      timestamp: timeStr,
                    },
                  ],
                }
              : t
          ),
        }));
      }
    } finally {
      setSendingChat(false);
    }
  };

  const handleCreateSideChat = () => {
    const id = `side-${Date.now()}`;
    const newThread = {
      id,
      title: `Side chat ${state.threads.filter((t) => t.kind === "side").length + 1}`,
      kind: "side" as const,
      updatedAt: "Just now",
      messages: [],
    };
    setState((prev) => ({ ...prev, threads: [...prev.threads, newThread] }));
    setActiveThreadId(id);
    setActiveNav("chat");
  };

  const handleApproveAction = async (
    approvalId: string,
    decision: "deny" | "allow_once" | "always_allow"
  ) => {
    const res = await fetch("/api/approvals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approvalId, decision }),
    });
    if (res.ok) {
      const data = await res.json();
      setState((prev) => ({
        ...prev,
        pendingApprovals: prev.pendingApprovals.map((a) =>
          a.id === approvalId ? data.approval : a
        ),
        approvalsHistory: data.approvalsHistory || prev.approvalsHistory,
        activityLog: data.activityLog || prev.activityLog,
      }));
    }
  };

  const handleVoiceTurnSync = (userText: string, aiText: string) => {
    const ts = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    setState((prev) => ({
      ...prev,
      threads: prev.threads.map((t) => {
        if (t.id !== activeThreadId) return t;
        const added = [...t.messages];
        if (userText) {
          added.push({ id: `vu-${Date.now()}`, role: "user", content: userText, timestamp: ts, viaVoice: true });
        }
        if (aiText) {
          added.push({ id: `va-${Date.now() + 1}`, role: "assistant", content: aiText, timestamp: ts });
        }
        return { ...t, messages: added, updatedAt: "Just now" };
      }),
    }));
  };

  // === Workspace & Settings ===
  const handleSaveWorkspace = async (kind: "soul" | "memory" | "heartbeat", content: string) => {
    const res = await fetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, content, syncOrgo: true }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.workspace) setWorkspace(data.workspace);
    }
  };

  const handleSaveSettings = async (payload: {
    companion?: Partial<CompanionProfile>;
    settings?: Partial<RuntimeSettings>;
    secrets?: Record<string, string>;
  }) => {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = await res.json();
      setState((prev) => ({
        ...prev,
        companion: data.companion || prev.companion,
        settings: data.settings || prev.settings,
      }));
      if (data.integrations) setIntegrations(data.integrations);
    }
  };

  // === Feed, Ideas, Goals, Podcasts, Spaces, Tasks ===
  const handleGenerateFeed = async (promptOverride?: string, syncPodcast?: boolean) => {
    setGeneratingFeed(true);
    try {
      if (promptOverride !== undefined) {
        await fetch("/api/feed", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "save_prompt", prompt: promptOverride, syncPodcast }),
        });
      }
      const res = await fetch("/api/feed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate", prompt: promptOverride }),
      });
      if (res.ok) {
        const data = await res.json();
        setState((prev) => ({
          ...prev,
          feedItems: data.feedItems || prev.feedItems,
          settings: {
            ...prev.settings,
            feedPrompt: promptOverride ?? prev.settings.feedPrompt,
            feedSyncPodcast: syncPodcast ?? prev.settings.feedSyncPodcast,
          },
        }));
      }
    } finally {
      setGeneratingFeed(false);
    }
  };

  const handleDiscussFeedItem = (item: FeedItem) => {
    const id = `side-feed-${Date.now()}`;
    const thread = {
      id,
      title: item.title.slice(0, 28),
      kind: "side" as const,
      updatedAt: "Just now",
      messages: [],
    };
    setState((prev) => ({ ...prev, threads: [...prev.threads, thread] }));
    setActiveThreadId(id);
    setActiveNav("chat");
    handleSendMessage(
      id,
      `Let's discuss this Feed item: "${item.title}" — ${item.linkLabel}${item.bodyAfterLink}`
    );
  };

  const handleToggleGoal = async (goalId: string) => {
    const res = await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toggle", goalId }),
    });
    if (res.ok) {
      const data = await res.json();
      setState((prev) => ({ ...prev, goals: data.goals }));
    }
  };

  const handleCreateGoal = async (title: string, description: string) => {
    const res = await fetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", title, description }),
    });
    if (res.ok) {
      const data = await res.json();
      setState((prev) => ({ ...prev, goals: data.goals }));
    }
  };

  const handleRunIdeaInChat = async (ideaId: string) => {
    const res = await fetch("/api/ideas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "run_in_chat", ideaId }),
    });
    if (res.ok) {
      const data = await res.json();
      setState((prev) => ({ ...prev, threads: data.threads }));
      setActiveThreadId(data.thread.id);
      setActiveNav("chat");
    }
  };

  const handleDismissIdea = async (ideaId: string) => {
    const res = await fetch("/api/ideas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "dismiss", ideaId }),
    });
    if (res.ok) {
      const data = await res.json();
      setState((prev) => ({ ...prev, ideas: data.ideas }));
    }
  };

  const handleRefreshIdeas = async () => {
    setRefreshingIdeas(true);
    try {
      const res = await fetch("/api/ideas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refresh" }),
      });
      if (res.ok) {
        const data = await res.json();
        setState((prev) => ({ ...prev, ideas: data.ideas }));
      }
    } finally {
      setRefreshingIdeas(false);
    }
  };

  const handleCreatePodcast = async (data: { showName: string; topic: string }) => {
    const res = await fetch("/api/podcasts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, synthesizeAudio: true }),
    });
    if (res.ok) {
      const out = await res.json();
      setState((prev) => ({ ...prev, podcasts: out.podcasts }));
      setActiveNav("library");
      setActiveLibrarySection("podcasts");
    }
  };

  const handleCreateSpace = async (data: {
    name: string;
    icon: string;
    prompt: string;
    pinned: boolean;
  }) => {
    const res = await fetch("/api/spaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", ...data }),
    });
    if (res.ok) {
      const out = await res.json();
      setState((prev) => ({ ...prev, spaces: out.spaces }));
      setActiveSpaceId(out.space.id);
      setActiveNav("space");
    }
  };

  const handleRefreshSpace = async (spaceId: string, editPrompt?: string) => {
    setRefreshingSpace(true);
    try {
      const res = await fetch("/api/spaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: editPrompt ? "edit_prompt" : "refresh",
          spaceId,
          prompt: editPrompt,
        }),
      });
      if (res.ok) {
        const out = await res.json();
        setState((prev) => ({
          ...prev,
          spaces: out.spaces,
          activityLog: out.activityLog || prev.activityLog,
        }));
      }
    } finally {
      setRefreshingSpace(false);
    }
  };

  const handleRunTask = async (taskId?: string) => {
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: taskId ? "run_now" : "run_heartbeat",
        taskId,
      }),
    });
    if (res.ok) {
      const out = await res.json();
      setState((prev) => ({
        ...prev,
        activityLog: out.activityLog || prev.activityLog,
        scheduledTasks: out.scheduledTasks || prev.scheduledTasks,
      }));
    }
  };

  const handleSendEmail = async (to: string, subject: string, text: string) => {
    const res = await fetch("/api/agentmail", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "send", to, subject, text }),
    });
    if (res.ok) {
      const out = await res.json();
      setState((prev) => ({ ...prev, emails: [out.email, ...prev.emails] }));
    }
  };

  const activeSpace = state.spaces.find((s) => s.id === activeSpaceId) || state.spaces[0];

  return (
    <ConversationProvider>
      <div className="flex h-screen w-screen overflow-hidden bg-[#181819] text-white">
        {/* 1. Persistent Left 60px Icon Rail */}
        <AppRail
          companion={state.companion}
          activeNav={activeNav}
          activeSpaceId={activeSpaceId}
          spaces={state.spaces}
          onSelectNav={(nav) => setActiveNav(nav)}
          onOpenSearch={() => setSearchOpen(true)}
          onToggleInspector={() => setInspectorOpen((o) => !o)}
          onSelectSpace={(id) => {
            setActiveSpaceId(id);
            setActiveNav("space");
          }}
          onOpenCreateSpace={() => setCreateSpaceOpen(true)}
        />

        {/* 2. Primary Workspace Canvas */}
        <main className="flex h-full min-w-0 flex-1 overflow-hidden">
          {activeNav === "chat" && (
            <ChatView
              companion={state.companion}
              threads={state.threads}
              activeThreadId={activeThreadId}
              pendingApprovals={state.pendingApprovals}
              sidebarOpen={sidebarOpen}
              sending={sendingChat}
              callActive={callActive}
              callTimer={callTimer}
              showInviteDot={state.settings.invitesRemaining > 0}
              onSelectThread={setActiveThreadId}
              onCreateSideChat={handleCreateSideChat}
              onSendMessage={handleSendMessage}
              onApproveAction={handleApproveAction}
              onToggleInspector={() => setInspectorOpen((o) => !o)}
              onToggleCall={() => setCallActive((c) => !c)}
              onOpenInvite={() => setInviteOpen(true)}
              onOpenSearch={() => setSearchOpen(true)}
              onVoiceTurnSync={handleVoiceTurnSync}
            />
          )}

          {activeNav === "feed" && (
            <FeedView
              feedPrompt={state.settings.feedPrompt}
              items={state.feedItems}
              generating={generatingFeed}
              onToggleSidebar={() => setSidebarOpen((s) => !s)}
              onEditPrompt={() => setFeedPromptOpen(true)}
              onGenerate={() => handleGenerateFeed()}
              onToggleLike={async (id) => {
                const res = await fetch("/api/feed", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "toggle_like", itemId: id }),
                });
                if (res.ok) {
                  const data = await res.json();
                  setState((prev) => ({ ...prev, feedItems: data.feedItems }));
                }
              }}
              onDiscuss={handleDiscussFeedItem}
            />
          )}

          {activeNav === "ideas" && (
            <IdeasView
              ideas={state.ideas}
              refreshing={refreshingIdeas}
              onToggleSidebar={() => setSidebarOpen((s) => !s)}
              onSelectIdea={setActiveIdea}
              onRefreshIdeas={handleRefreshIdeas}
            />
          )}

          {activeNav === "goals" && (
            <GoalsView
              goals={state.goals}
              onToggleSidebar={() => setSidebarOpen((s) => !s)}
              onToggleGoal={handleToggleGoal}
              onCreateGoal={handleCreateGoal}
            />
          )}

          {activeNav === "library" && (
            <LibraryView
              section={activeLibrarySection}
              podcasts={state.podcasts}
              spaces={state.spaces}
              documents={state.documents}
              media={state.media}
              onSelectSection={setActiveLibrarySection}
              onOpenCreatePodcast={() => setCreatePodcastOpen(true)}
              onOpenCreateSpace={() => setCreateSpaceOpen(true)}
              onOpenSpace={(id) => {
                setActiveSpaceId(id);
                setActiveNav("space");
              }}
            />
          )}

          {activeNav === "space" && activeSpace && (
            <SpaceView
              space={activeSpace}
              refreshing={refreshingSpace}
              onRefresh={handleRefreshSpace}
              onActionInChat={(prompt) => {
                setActiveNav("chat");
                handleSendMessage(activeThreadId, prompt);
              }}
            />
          )}

          {activeNav === "settings" && (
            <SettingsView
              settings={state.settings}
              integrations={integrations}
              scheduledTasks={state.scheduledTasks}
              onSaveSettings={handleSaveSettings}
              onOpenWorkspaceEditor={(k) => setEditorKind(k)}
              onRunTask={handleRunTask}
            />
          )}
        </main>

        {/* 3. Right Companion Inspector Drawer (364px, exact 4-tab drawer) */}
        {inspectorOpen && (
          <InspectorDrawer
            companion={state.companion}
            activeTab={inspectorTab}
            workspace={workspace}
            scheduledTasks={state.scheduledTasks}
            activityLog={state.activityLog}
            approvalsHistory={state.approvalsHistory}
            emails={state.emails}
            agentMailInboxId={state.settings.agentMailInboxId}
            orgoConnected={integrations.orgo.configured && Boolean(integrations.orgo.computerId)}
            onSelectTab={handleSelectInspectorTab}
            onClose={() => setInspectorOpen(false)}
            onOpenEditor={(k) => setEditorKind(k)}
            onOpenAvatarAction={(action) => {
              if (action === "share") setInviteOpen(true);
              else setEditCompanionFocus(action);
            }}
            onRunTask={handleRunTask}
            onOpenSettings={() => {
              setInspectorOpen(false);
              setActiveNav("settings");
            }}
            onSendEmail={handleSendEmail}
            onRefreshEmails={refreshEmails}
          />
        )}

        {/* 4. Interactive Modals & Overlays */}
        {searchOpen && (
          <GlobalSearchModal
            threads={state.threads}
            onClose={() => setSearchOpen(false)}
            onSelectThread={(id) => {
              setActiveThreadId(id);
              setActiveNav("chat");
            }}
          />
        )}

        {editorKind && (
          <WorkspaceEditorModal
            kind={editorKind}
            initialContent={
              editorKind === "soul"
                ? workspace.soul
                : editorKind === "memory"
                  ? workspace.memory
                  : workspace.heartbeat
            }
            updatedAt={
              editorKind === "soul"
                ? workspace.soulUpdatedAt
                : editorKind === "memory"
                  ? workspace.memoryUpdatedAt
                  : workspace.heartbeatUpdatedAt
            }
            onClose={() => setEditorKind(null)}
            onSave={(content) => handleSaveWorkspace(editorKind, content)}
          />
        )}

        {activeIdea && (
          <IdeaActionModal
            idea={activeIdea}
            onClose={() => setActiveIdea(null)}
            onDismiss={handleDismissIdea}
            onRunInChat={handleRunIdeaInChat}
          />
        )}

        {feedPromptOpen && (
          <FeedPromptModal
            initialPrompt={state.settings.feedPrompt}
            syncPodcast={state.settings.feedSyncPodcast}
            onClose={() => setFeedPromptOpen(false)}
            onSaveAndGenerate={handleGenerateFeed}
          />
        )}

        {createSpaceOpen && (
          <CreateSpaceModal
            onClose={() => setCreateSpaceOpen(false)}
            onCreate={handleCreateSpace}
          />
        )}

        {createPodcastOpen && (
          <CreatePodcastModal
            onClose={() => setCreatePodcastOpen(false)}
            onCreate={handleCreatePodcast}
          />
        )}

        {inviteOpen && (
          <InviteShareModal
            companion={state.companion}
            invitesRemaining={state.settings.invitesRemaining}
            onClose={() => setInviteOpen(false)}
          />
        )}

        {editCompanionFocus && (
          <EditCompanionModal
            companion={state.companion}
            initialFocus={editCompanionFocus}
            onClose={() => setEditCompanionFocus(null)}
            onSave={(patch) => handleSaveSettings({ companion: patch })}
          />
        )}
      </div>
    </ConversationProvider>
  );
}
