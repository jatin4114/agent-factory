# Agent Factory — plan

A local-only, personal "AI team" builder. You design teams of agents on a drag-and-drop canvas, give them tools and plugins, and let an orchestrator run them on demand or on a schedule. Nothing is hosted: it runs on your PC (`npm start` → http://localhost:4317) and keeps everything in `data/` and `workspace/`.

## 1. What people use today (research, Dec 2026)

| Area | What exists | What we take from it |
|---|---|---|
| Visual agent builders | Langflow (Python, MIT), Flowise (TS, now Workday), n8n (automation-first, not OSI), Dify (app layer) | Node canvas + inspector panel; templates; but they are generic and heavy. We keep the canvas, drop the plumbing nodes, and make **agents** the first-class unit. |
| Orchestration patterns | Microsoft Agent Framework / AutoGen: sequential, concurrent, supervisor-worker, handoff, group chat, plan-execute; approval-required tools | Graph = sequential/parallel. **Supervisor node** = orchestrator-worker (workers become tools). **Router** = handoff. **Approval** node + approval-required tools = HITL. |
| Social automation | Native APIs (X v2, Threads Graph, Instagram Graph, Reddit OAuth, Bluesky), unified layers (Postiz, Ayrshare, Blotato with MCP servers) | Native tools for each network + **Outbox** for zero-credential copy/paste posting + MCP so Postiz/Ayrshare MCP servers plug in. Reddit closes new API access 31 Oct 2026, so Reddit *reading* uses public JSON and posting is opt-in. X and Instagram forbid unsolicited automated replies/DMs, so we only publish, and **every side-effect needs your approval by default**. |
| Video editing agents | vidpipe, cutagent, graphcut, OpenEdit: Whisper + ffmpeg, transcript is the source of truth, silence removal, karaoke captions, vertical crops | Video plugin built on ffmpeg (installed) + local Whisper CLI (installed) or OpenAI-compatible transcription. |

## 2. Product shape

- **Dashboard** — "Describe a team" box (Architect builds a flow from one sentence), templates gallery, recent runs, approvals waiting.
- **Flow editor** — palette (node types + your saved agents) → canvas (React Flow, snap, minimap, multi-select, copy/paste, undo) → inspector (edit everything about the selected node) → run drawer (live events over SSE).
- **Agents library** — reusable agents (role, instructions, model, tools, approval policy). Drag onto any flow.
- **Tools & plugins** — built-in plugins, your custom JS tools (written in the UI), and MCP servers (stdio or HTTP) — all appear in the same tool picker.
- **Runs** — every run with per-node status, inputs/outputs, tool calls, timings, cost-free replay.
- **Inbox** — approvals across all runs; edit the text before approving.
- **Outbox** — drafts per platform with copy buttons and "mark posted".
- **Files** — the workspace: upload videos, preview outputs.
- **Settings** — model providers and keys (stored locally), plugin credentials, MCP servers.

## 3. Runtime

Node types: `trigger` (manual / cron schedule), `agent`, `supervisor`, `router`, `approval`, `tool` (deterministic action), `output`, `note`.

- Execution is a ready-queue over the graph: a node runs when all its upstream nodes are finished; independent branches run in parallel.
- Node input = upstream outputs. Prompts can use `{{input}}`, `{{trigger}}`, `{{date}}` and `{{node.<Label>}}`.
- Router picks one branch (LLM or keyword); unpicked branches are skipped, and skipping propagates.
- Supervisor: workers connected to its **team** handle become `delegate_to_<worker>` tools; it plans, delegates, reviews, and returns the final answer.
- Agent loop: LLM ↔ tools up to `maxSteps`. Tools marked `sideEffect` pause for approval unless the agent's policy says otherwise.
- Providers: Anthropic (native), any OpenAI-compatible API (OpenAI, OpenRouter, Groq, LM Studio, your `llm-gateway`), Ollama, and Claude Code CLI (uses your subscription, no key).
- Storage: JSON files in `data/` (no database to install). Workspace files in `workspace/`.

## 4. Plugins shipped

| Plugin | Tools |
|---|---|
| Web | `web_search` (Tavily / Brave / DuckDuckGo fallback), `fetch_url`, `hackernews_top`, `http_request` |
| Files | `read_file`, `write_file`, `list_files` (sandboxed to workspace) |
| Memory | `remember`, `recall` (persistent notes for the team) |
| Video | `video_probe`, `video_cut`, `video_vertical`, `video_remove_silence`, `video_burn_captions`, `video_concat`, `extract_audio`, `transcribe` |
| Media | `generate_image`, `text_to_speech` (OpenAI-compatible) |
| Social | `save_to_outbox`, `post_x`, `post_threads`, `post_instagram`, `post_reddit`, `post_bluesky`, `reddit_search`, `reddit_top`, `webhook_post` |
| Builder | `build_app` (Claude Code CLI in `workspace/apps/<name>`) |
| Custom | any JS tool you write in the UI |
| MCP | every tool from every MCP server you add |

## 5. Templates (first goals)

1. **Content Studio** — Researcher → Writer → Editor → Approval → Platform Formatter → Outbox.
2. **Shorts Factory** — raw video → transcribe → Clip Picker → cut + vertical + captions → Caption Writer → Approval → Outbox.
3. **App Launchpad** — idea → Product Manager (PRD) → Builder (Claude Code) → Marketer (launch kit) → Approval → posts.
4. **Social Autopilot** (daily schedule) — Trend Scout → Supervisor with X / Threads / Instagram / Reddit writers → Approval → publish or Outbox.
5. **Reddit Listener** — search subreddits for your niche → Reply Drafter → Approval → Outbox.

## 6. Milestones

- M1 ✅ (2026-12-02): everything above runs locally with one command; 7 templates; Architect; undo/redo, copy/paste, duplicate, tidy layout; live run panel; dry runs. Verified in the browser end to end against a mock model (tool approval → node approval → lead delegating to 2 workers → saved output) and the video tools against ffmpeg. Not yet tested against a real LLM key or real social accounts.
- Resumable runs ✅ (2026-12-02): per-step agent checkpoints, approvals re-attach by key, startup resume, retry from failure, re-approval before repeating an interrupted side-effect tool.
- Claude plan ✅ (2026-12-02): default engine is Claude Code on the user's Pro/Max subscription; factory tools exposed per agent over a local MCP bridge; auto-detects the CLI; session resume; tested end to end on the real plan.
- M2:
  - Done (2026-12-06): live streaming of replies (Claude plan, Anthropic API, OpenAI-compatible); per-run and per-agent
    cost tracking (real API spend vs. Claude-plan usage valued at API prices, editable prices in settings);
    per-team budget that stops the run; Claude plan 5-hour and weekly meters; monthly spend on Home; cost column in Runs.
  - Still to do: for-each node, run diffing, Windows startup task.
- M3: media uploads for X/Threads, analytics pull-back (likes/views) feeding a "what worked" memory.
