<img src="assets/icon.svg" width="64" height="64" alt="OpenMuse">

# OpenMuse

> **Status: Early UI Prototype — Expect Rough Edges**
>
> **The UI is the main thing here.** OpenMuse is an experimental open-source interface inspired by Meta Muse, intended as a forkable starting point for builders who want the companion-OS UI shell and design system. **The underlying app and integrations do not work that well yet and need significant time and engineering work** before daily use.
>
> *Independent open-source project. Not affiliated with, endorsed by, or sponsored by Meta Platforms, Inc.*

---

## What OpenMuse Is Today

OpenMuse gives you a complete dark-mode Next.js 15 / React 19 / Tailwind CSS v4 frontend shell for a personal AI companion workspace, plus early-stage server routes wired to OpenClaw, Orgo, Meta Spark (via OpenAI-compatible gateways), Composio, AgentMail, and ElevenLabs.

### What's Solid Right Now (The UI)
- **Full Desktop Companion Layout:** Collapsible left App Rail, Main Chat + Side Chats + Channel shell, and 4-tab right Inspector Drawer (Tasks/Activity, Approvals History, Identity, Inbox).
- **Live Shader Identity Cards:** WebGL `GrainGradient` SOUL & MEMORY cards powered by `@paper-design/shaders-react`, paired with modal editors for `SOUL.md`, `MEMORY.md`, and `HEARTBEAT.md`.
- **Full Screen Suite:** Chat, Inline Approval Cards, Floating Voice Call PiP overlay, Feed, Proactive Ideas + Action Plan modal, Goals, Library (Podcasts player + RSS modal, Spaces, Documents, Media), Global `Cmd+K` Search, and multi-tab Settings.
- **Zero-Key UI Exploration:** Boots cleanly on `http://127.0.0.1:3000` with no API keys configured so you can explore, restyle, or extract components immediately.

### Current Limitations (Read Before Expecting a Finished App)
This is a prototype, not a production companion OS:

| Area | Current State | Known Gaps / Needs Work |
| --- | --- | --- |
| **Chat & Reasoning (`/api/chat`)** | Single-shot non-streaming `POST` using the `openai` SDK against Vercel AI Gateway (`meta/muse-spark-1.3`), OpenRouter, Meta Direct, OpenClaw Gateway, or a custom OpenAI-compatible URL. | No token streaming, only a single tool-call roundtrip, basic error handling, no retries or context compaction. Vercel AI Gateway also requires adding a payment card on Vercel before live completions work. |
| **OpenClaw + Orgo VM (`/api/orgo`)** | Can provision a Linux Orgo VM, install Node 24 + OpenClaw, write `openclaw.json`, sync `SOUL.md`/`MEMORY.md`/`HEARTBEAT.md`, and run bash commands. | The VM's OpenClaw Gateway listens on `127.0.0.1:18789` inside the VM with no built-in secure tunnel back to the web app. Heartbeat & cron tasks only run when manually triggered—there is no background daemon scheduler in the Next.js app. |
| **Composio Connectors (`/api/composio`)** | Lists toolkit connection status, launches OAuth authorize URLs, and gates tool calls behind Approval Cards. | No OAuth callback landing page, WhatsApp channel bridge is UI-only scaffolding, and tool execution needs much better error handling and per-action policies. |
| **AgentMail Inbox (`/api/agentmail`)** | Can create an inbox (within account limits), list recent messages, and send replies. | Manual refresh only (no webhooks or realtime sync), plain-text previews only (no rich HTML/attachment rendering). |
| **ElevenLabs Voice & Podcasts (`/api/voice/*`, `/api/podcasts/*`)** | Flash v2.5 TTS, Scribe STT upload endpoint, and basic two-host MP3 concatenation + RSS XML feed. | No barge-in or voice activity detection in duplex mode; native WebRTC ConvAI requires bringing your own `ELEVENLABS_AGENT_ID`; podcast episode durations are estimated; browser fallback is minimal. |
| **Persistence (`src/lib/store.ts`)** | Local JSON file (`data/openmuse-state.json`) + local Markdown files (`data/workspace/*.md`). | Single-user local filesystem only; no database, no concurrent write locking, no undo/migrations, and Library Documents/Media/Invites are UI scaffolds without upload/sharing backends. |
| **Tests & Assets** | TypeScript check (`pnpm typecheck`) and production build (`pnpm build`) verified. | No automated unit/E2E test suite yet. See [`ASSETS_PROVENANCE.md`](ASSETS_PROVENANCE.md) regarding visual assets and unresolved brand/license items. |

---

## Verified Local Setup

### Prerequisites
- **Node.js `>=22.22.3`** (verified with Node `24`/`26`; required by `@composio/core`)
- **pnpm `>=9`**

### 1. Install & Run (UI Only — No API Keys Required)

```bash
pnpm install
pnpm dev
```

Open **http://127.0.0.1:3000** (or **http://localhost:3000**).

On first run, OpenMuse initializes clean starter Markdown files from `data/workspace.example/` into `data/workspace/` and creates a clean local state file at `data/openmuse-state.json` (both gitignored).

### 2. Optional: Add API Keys for Live Integrations

```bash
cp .env.example .env.local
chmod 600 .env.local
```

Or enter keys via **Settings (`=` icon at bottom-left)**, which writes `.env.local` atomically with `0600` permissions:
- `AI_GATEWAY_API_KEY` (Vercel AI Gateway for `meta/muse-spark-1.3`) or `OPENROUTER_API_KEY` / `META_AI_API_KEY` / `CUSTOM_LLM_API_KEY` + `CUSTOM_LLM_BASE_URL`
- `ORGO_API_KEY` (Orgo cloud Linux VM runtime)
- `COMPOSIO_API_KEY` (Composio OAuth connectors)
- `AGENTMAIL_API_KEY` + optional `AGENTMAIL_INBOX_ID` (AgentMail companion inbox)
- `ELEVENLABS_API_KEY` + optional `ELEVENLABS_AGENT_ID` (ElevenLabs TTS/STT/ConvAI)

### 3. Verified Local Checks & Production Build

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm start
```

> **Note on `postcss` (`pnpm-workspace.yaml`):** `pnpm-workspace.yaml` overrides `next@15.5.29`'s transitive `postcss@8.4.31` to `postcss@8.5.35` (patching `CVE-2026-41305`, `CVE-2026-45623`, `CVE-2026-73646`, and `CVE-2026-69153`). Verified with `pnpm audit` (`0` known vulnerabilities), `pnpm test`, `pnpm typecheck`, and `pnpm build`.

---

## Codebase Map (How to Fork & Build On It)

If you are forking OpenMuse primarily for the UI—or to wire up a better agent backend—start here:

- **UI Shell & Components ([`src/components/`](src/components/)):**
  - `OpenMuseApp.tsx` — Top-level state container, view router, modals, and API client calls
  - `AppRail.tsx`, `TopActionPills.tsx` — Navigation rail and header controls
  - `ChatView.tsx`, `ChatComposer.tsx`, `VoiceCallPiP.tsx` — Conversation view, inline Approval Cards, Hold-to-Talk & floating Voice Call PiP
  - `InspectorDrawer.tsx`, `SoulMemoryCard.tsx` — Right drawer + live WebGL `GrainGradient` SOUL/MEMORY cards
  - `FeedView.tsx`, `IdeasView.tsx`, `GoalsView.tsx`, `LibraryView.tsx`, `SpaceView.tsx`, `SettingsView.tsx`, `Modals.tsx`, `GlobalSearchModal.tsx`
- **API Routes ([`src/app/api/`](src/app/api/)):** Thin Next.js App Router handlers for chat, workspace Markdown, Orgo VM, Composio, AgentMail, approvals, voice, feed, ideas, goals, spaces, tasks, podcasts, and settings.
- **Integration Adapters ([`src/lib/`](src/lib/)):** `store.ts`, `llm.ts`, `openclaw.ts`, `orgo.ts`, `composio.ts`, `agentmail.ts`, `elevenlabs.ts`, `security.ts`, `types.ts`.
- **Scripts & Templates:** [`scripts/orgo-bootstrap-openclaw.sh`](scripts/orgo-bootstrap-openclaw.sh), [`scripts/keepalive-server.sh`](scripts/keepalive-server.sh), and [`data/workspace.example/`](data/workspace.example/).

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for concrete next steps (replacing the JSON store, adding streaming chat, building a real scheduler, and adding tests).

---

## Security Model

- **Localhost-only by default:** `pnpm dev`, `pnpm start`, and `scripts/keepalive-server.sh` bind strictly to `127.0.0.1:3000`.
- **CSRF & DNS-rebinding protection:** [`src/middleware.ts`](src/middleware.ts) validates `Host`, blocks `Sec-Fetch-Site: cross-site` and cross-origin mutations, and requires `application/json` on JSON endpoints.
- **Fail-closed remote auth:** Non-localhost hosts are blocked unless `OPENMUSE_ALLOWED_HOSTS` and a strong `OPENMUSE_API_TOKEN` are set.
- **Approval-gated side effects:** Agent tool calls for Orgo VM bash (`run_orgo_bash`), outbound AgentMail (`send_agentmail`), and Composio actions surface inline Approval Cards unless explicitly marked *Always allowed*.
- **Local data hygiene:** `.env.local`, `data/openmuse-state.json`, `data/workspace/*.md`, and `data/podcasts/*.mp3` are gitignored and written with `0600` permissions.

See [`SECURITY.md`](SECURITY.md) and [`ASSETS_PROVENANCE.md`](ASSETS_PROVENANCE.md) before hosting or redistributing.

---

## License

Released under the [MIT License](LICENSE). OpenMuse is an independent open-source project and is not affiliated with, endorsed by, or sponsored by Meta Platforms, Inc.
