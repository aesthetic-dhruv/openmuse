export type NavView =
  | "chat"
  | "feed"
  | "ideas"
  | "goals"
  | "library"
  | "space"
  | "settings";

export type InspectorTab = "tasks" | "approvals" | "identity" | "inbox";

export type LibrarySection = "spaces" | "documents" | "images" | "videos" | "podcasts";

export type LlmProvider =
  | "vercel-ai-gateway"
  | "openrouter"
  | "meta-direct"
  | "openclaw-gateway"
  | "custom";

export interface ToolTrace {
  id: string;
  label: string;
  status: "running" | "done" | "error";
  detail?: string;
  durationMs?: number;
}

export interface PendingApproval {
  id: string;
  threadId: string;
  toolName: string;
  toolkit: string; // e.g. "notion" | "googledrive" | "agentmail" | "orgo" | "slack" | "public_link"
  title: string;
  description: string;
  args: Record<string, unknown>;
  status: "pending" | "allowed_once" | "always_allowed" | "denied";
  createdAt: string;
  result?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  viaVoice?: boolean;
  toolTraces?: ToolTrace[];
  approvalId?: string;
}

export interface ChatThread {
  id: string;
  title: string;
  kind: "main" | "channel" | "side";
  channelType?: "whatsapp" | "slack" | "agentmail";
  channelMeta?: string;
  sharedMemory?: boolean;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface ScheduledTask {
  id: string;
  title: string;
  nextRunLabel: string;
  cadence: "Daily" | "Weekly" | "Hourly" | "Heartbeat";
  cronExpr: string;
  prompt: string;
  enabled: boolean;
  lastRunAt?: string;
}

export interface ActivityLogItem {
  id: string;
  title: string;
  summary: string;
  timeLabel: string;
  status: "completed" | "running" | "failed";
}

export interface ApprovalHistoryItem {
  id: string;
  toolkit: string;
  title: string;
  description: string;
  policy: "Always allowed" | "Allowed" | "Denied";
  timeAgo: string;
  toolName?: string;
  result?: string;
}

export interface EmailMessage {
  id: string;
  threadId?: string;
  from: string;
  to: string;
  subject: string;
  snippet: string;
  body: string;
  dateLabel: string;
  direction: "inbound" | "outbound";
  verified?: boolean;
}

export interface FeedItem {
  id: string;
  icon: string;
  title: string;
  timeAgo: string;
  linkLabel: string;
  linkUrl: string;
  bodyAfterLink: string;
  codeSnippet?: string;
  bodyAfterCode?: string;
  previewImage?: string;
  liked: boolean;
}

export interface IdeaItem {
  id: string;
  section: "main" | "shopping";
  icon: string;
  title: string;
  description: string;
  linkedGoal?: string;
  steps: string[];
  toolsRequired: string[];
  dismissed?: boolean;
}

export interface GoalItem {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  updatedAt: string;
}

export interface PodcastEpisode {
  id: string;
  number: number;
  title: string;
  description: string;
  durationLabel: string;
  durationSeconds: number;
  coverImage: string;
  audioUrl?: string;
  script?: string;
  publishedAt: string;
}

export interface SpaceWidgetItem {
  id: string;
  title: string;
  subtitle: string;
  actionLabel: string;
  accent?: "blue" | "default";
}

export interface SpaceItem {
  id: string;
  name: string;
  icon: string;
  pinned: boolean;
  badgeText: string;
  badgeTone: "green" | "blue" | "neutral";
  description: string;
  meta: string;
  prompt: string;
  refreshSchedule: string;
  refreshedLabel: string;
  kpis: { label: string; value: string; note: string; accent?: "blue" | "green" | "default" }[];
  needsInput: SpaceWidgetItem[];
  radar: { title: string; subtitle: string; badge: string; tone: "blue" | "amber" | "muted" }[];
}

export interface DocumentItem {
  id: string;
  title: string;
  subtitle: string;
  updatedAt: string;
  content: string;
}

export interface MediaAssetItem {
  id: string;
  kind: "image" | "video";
  title: string;
  subtitle: string;
  badge: string;
  src: string;
  shareUrl?: string;
}

export interface CompanionProfile {
  name: string;
  vibe: string;
  emoji: string;
  avatarUrl: string;
  standingAvatarUrl: string;
  voiceId: string;
  voiceName: string;
  cohostVoiceId: string;
}

export interface OpenClawWorkspaceFiles {
  soul: string;
  soulUpdatedAt: string;
  memory: string;
  memoryUpdatedAt: string;
  heartbeat: string;
  heartbeatUpdatedAt: string;
}

export interface RuntimeSettings {
  llmProvider: LlmProvider;
  llmModel: string;
  customBaseUrl: string;
  openclawGatewayUrl: string;
  orgoComputerId: string;
  orgoWorkspaceName: string;
  orgoStatus: "connected" | "provisioning" | "disconnected";
  composioEntityId: string;
  composioAlwaysAllow: string[];
  agentMailInboxId: string;
  elevenLabsAgentId: string;
  elevenLabsVoiceId: string;
  elevenLabsCohostVoiceId: string;
  feedPrompt: string;
  feedSyncPodcast: boolean;
  invitesRemaining: number;
}

export interface IntegrationStatus {
  llm: { configured: boolean; provider: LlmProvider; model: string; baseUrl: string };
  openclaw: { configured: boolean; gatewayUrl: string; workspaceDir: string };
  orgo: { configured: boolean; computerId: string; workspace: string; status: string };
  composio: { configured: boolean; entityId: string };
  agentmail: { configured: boolean; inboxId: string };
  elevenlabs: { configured: boolean; hasAgentId: boolean; voiceId: string };
}

export interface OpenMuseState {
  companion: CompanionProfile;
  settings: RuntimeSettings;
  threads: ChatThread[];
  pendingApprovals: PendingApproval[];
  approvalsHistory: ApprovalHistoryItem[];
  scheduledTasks: ScheduledTask[];
  activityLog: ActivityLogItem[];
  emails: EmailMessage[];
  feedItems: FeedItem[];
  ideas: IdeaItem[];
  goals: GoalItem[];
  podcasts: PodcastEpisode[];
  spaces: SpaceItem[];
  documents: DocumentItem[];
  media: MediaAssetItem[];
}
