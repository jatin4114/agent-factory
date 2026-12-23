# 🏭 Agent Factory

**Build teams of AI agents on a canvas and run them on your own PC, on your Claude Pro/Max plan.**

Drag agents onto a canvas, give each one tools, wire in a team lead that delegates, add approval gates, and run the team on demand or on a schedule. It's built for one person's day-to-day work: content creation, video editing, building small apps and marketing them on X, Threads, Instagram and Reddit. Nothing is hosted; everything stays in `data/` and `workspace/`.

![Team editor: a daily social-media team with a team lead delegating to four platform writers](docs/editor.png)

| Home: describe a team or start from a template | Settings: one click to run on your Claude plan |
|---|---|
| ![Home page](docs/dashboard.png) | ![Settings page](docs/settings.png) |

## Highlights

- **Visual team builder.** React Flow canvas with drag-and-drop, undo/redo, copy/paste, auto-layout, and an inspector for each agent's instructions, model, tools and approval policy.
- **Architect.** Describe what you want in plain words and it drafts the whole team: agents, tools, routing and approval steps.
- **Team leads that delegate.** Workers wired to a lead become its tools. The lead plans, sends work out in parallel, reviews it, and delivers.
- **Runs on a Claude subscription, no API key.** Each agent runs as a Claude Code session. The factory's own tools reach it through a per-agent MCP endpoint served by the app.
- **Human in the loop.** Anything that posts, sends or spends waits for your approval, and you can edit the content before it goes on.
- **Resumable runs.** Close the app mid-run and it picks up where it stopped: checkpointed agent state, re-attached approvals, and no repeated side effects.
- **Claude Code skills.** Give an agent any skill (a folder with a `SKILL.md` and scripts), from `~/.claude/skills` or installed from a GitHub link, plus optional shell access that you approve once per run.
- **Real tools.** ffmpeg + Whisper video editing (one call turns a long video into a captioned 9:16 short), social posting APIs, web research, sandboxed files, long-term memory, an app builder, custom JS tools and any MCP server.

## Architecture

```
React UI (Vite, React Flow, Zustand)  ──REST + SSE──▶  Express API (Node 22, TypeScript)
                                                         │
                     ┌───────────────────────────────────┼──────────────────────────┐
                     ▼                                   ▼                          ▼
           Graph runner                           Model providers              Tool registry
   parallel ready-queue, routers,        Claude Code (claude -p, stream-json)   web · files · memory
   team leads, approvals, checkpoints    Anthropic · OpenAI-compatible · Ollama  video · social · media
                     │                                   │                       custom JS · MCP clients
                     └──── per-agent MCP endpoint ◀──────┘
                           (factory tools exposed to Claude Code)
```

Storage is plain JSON files with debounced atomic writes; there's no database to install. See [PLAN.md](PLAN.md) for the research and design decisions behind it.

## Start

Double-click **`Start Agent Factory.cmd`** (it builds the app and opens http://localhost:4317), or:

```powershell
npm install
npm start          # build UI + serve on http://localhost:4317
npm run dev        # hot reload: UI on http://localhost:5173, API on 4317
```

**Runs on your Claude Pro/Max plan by default.** No API key needed: the app finds Claude Code automatically (bundled with the Claude desktop app, the VS Code/Cursor extension, or the installer) and uses your signed-in Claude account. On first launch, click **Use my plan** on the Home page (or Settings) to check it.

How it works: each agent is run by Claude Code (`claude -p`) with your agent's instructions as its system prompt. The factory hands Claude Code exactly that agent's tools through a local MCP endpoint (`/mcp/<token>`), so video, social, files, memory, delegation to teammates and approvals all work as usual. Agents with `web_search`/`fetch_url` get Claude's own WebSearch/WebFetch instead.

Usage counts toward your plan's limits. Haiku is the lightest, Sonnet the best default, Opus the strongest. Pick per agent in its Model tab. If you hit the limit, the run stops with the reset time; press **Retry from failure** afterwards.

Other model options (Settings → Model providers), mixable per agent:

| Option | Cost | Notes |
|---|---|---|
| Claude plan (default) | your subscription | Full agents with tools, via Claude Code. |
| Anthropic API key | pay per use | Same models, billed per token. |
| OpenAI / OpenRouter / any OpenAI-compatible URL | pay per use | Also powers Whisper API, image generation and voice. |
| Ollama (local) | free | `ollama pull qwen3:8b` (or another tool-capable model). |

No model yet? **Dry run** walks the whole graph without calling anything.

## How it works

- **Teams** (flows) are graphs. A node runs when everything upstream has finished; independent branches run in parallel.
- **Agent**: instructions + model + tools + "ask me before…" policy. Its task template can use `{{input}}`, `{{trigger}}`, `{{node.<Label>}}`, `{{date}}`.
- **Team lead**: drag from its bottom **team** handle to agents. They become its workers (`delegate_to_*` tools); the lead plans, delegates in parallel, reviews, and delivers.
- **Router**: picks one outgoing branch (AI judgment or keywords).
- **Approval**: pauses; you edit the content in **Approvals** (or the run panel) and the edited text flows on.
- **Action**: calls one tool directly with JSON args.
- **Output**: final result, optionally saved to `workspace/outputs/…`.
- **Trigger**: manual, a cron schedule, or a watched folder (each new file in e.g. `workspace/inbox/demos` starts a run). Schedules and watches run while the app is open.

Runs survive the app closing: on the next start, unfinished runs (up to a week old) pick up where they stopped. Finished steps are kept, agents continue from their last checkpoint, and waiting approvals are still there. If the app closed while a posting/sending tool was running, you're asked before it is repeated. Failed or cancelled runs have **Retry from failure**, which keeps finished steps.

Every tool that posts, sends or spends (`post_*`, `http_request`, `build_app`, MCP tools without a read-only hint) asks for your approval by default.

## Tools & plugins

| Plugin | Tools |
|---|---|
| Web | `web_search` (Tavily → Brave → DuckDuckGo), `fetch_url`, `hackernews_top`, `http_get`, `http_request` |
| Files / Memory | `list_files`, `read_file`, `write_file` (sandboxed to `workspace/`), `remember`, `recall` |
| Video (ffmpeg + Whisper) | `transcribe`, `video_make_short` (cut + 9:16 + voice levelled to -14 LUFS + burned captions in one step), `video_cut`, `video_vertical`, `video_burn_captions`, `video_remove_silence`, `video_concat`, `video_add_music`, `video_thumbnail`, `extract_audio`, `video_probe` |
| Images & voice | `generate_image`, `text_to_speech` (OpenAI, or free offline Windows voice) |
| Social | `save_to_outbox`, `post_x`, `post_threads`, `post_instagram`, `post_reddit`, `post_bluesky`, `reddit_search`, `reddit_top` |
| App builder | `build_app` (Claude Code in `workspace/apps/<name>`) |
| Claude Code skills | Any skill folder (`SKILL.md` + scripts) in `~/.claude/skills` or installed from GitHub in **Tools → Skills**. Pick them per agent in its Tools tab, with optional shell and file access. Needs the Claude plan engine. |
| Custom | JavaScript tools you write in **Tools → Custom tools** |
| MCP | Any MCP server (stdio or HTTP) in **Tools → MCP servers**; e.g. Postiz/Ayrshare MCP for 20+ social networks |

Put brand voice and audience in **Tools → Memory** (`brand_voice`, `audience`); every writer template reads them.

## Templates

Research Brief · Content Studio · Shorts Factory · App Launchpad · Social Autopilot (daily) · Reddit Listener · Idea Triage · Outlier Scout (videos beating their creator's usual views, with sources) · Trial Reel Judge (A/B verdict on hold, shares and saves) · Demo Launch Kit (watches `inbox/demos` for a screen-recorded demo, e.g. from [Recordly](https://github.com/webadderallorg/Recordly), and turns it into clips and launch posts) · Reel Editor (uses the [reel-edit](https://github.com/Aadi1659/reel-edit-skill) skill) · Reel Effects (51 face-tracked effects via the `effects` skill). Skill templates need those skills in `~/.claude/skills`. Or describe what you want on the Home page and the **Architect** designs the team.

Two ready-made teams live in `teams/` as editable Markdown agents plus a `team.json`:

- **Content Team** (`npm run team:content`): one video in, every ticked output out (edit, clips, thumbnail, titles, carousel, posts, article), with Pilot or Ready review.
- **Idea Team** (`npm run team:ideas`): runs every morning with no approvals. Scouts YouTube outliers (fast-rising videos, via `yt-dlp`, no API key), the web and Instagram links you drop in, scores the patterns, writes ranked ideas and outlines the top three.

## Platform notes

- **No social credentials?** Agents save drafts to the **Outbox**; each card has Copy and "Open composer" (X, Threads, Reddit, Bluesky, LinkedIn intents).
- **X** needs a developer app with read+write user tokens. **Threads/Instagram** need a Meta app; Instagram also needs a Business/Creator account and a *public* media URL.
- **Reddit** blocks anonymous API reads from many networks, so `reddit_search`/`reddit_top` may need a script app's credentials. Reddit stops issuing new API access after 31 Oct 2026.
- X and Instagram don't allow unsolicited automated replies/DMs, so the templates only publish your own posts.

## Data

- `data/` — settings (API keys, stored only here), teams, agents, runs, approvals, outbox, memory. Git-ignored.
- `workspace/` — `inbox/` (drop videos here or use **Files → Upload**), `outputs/`, `media/`, `apps/`. Git-ignored.

## License

MIT. See [LICENSE](LICENSE).
