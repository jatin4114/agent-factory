# 🏭 Agent Factory

A local, drag-and-drop factory for teams of AI agents. You design a team on a canvas (agents, a team lead that delegates, routers, approvals, actions), give each agent tools, and run it on demand or on a schedule. Nothing is hosted: it runs on your PC and keeps everything in `data/` and `workspace/`.

See [PLAN.md](PLAN.md) for the research and design behind it.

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
- **Trigger**: manual, or a cron schedule (runs while the app is open).

Runs survive the app closing: on the next start, unfinished runs (up to a week old) pick up where they stopped. Finished steps are kept, agents continue from their last checkpoint, and waiting approvals are still there. If the app closed while a posting/sending tool was running, you're asked before it is repeated. Failed or cancelled runs have **Retry from failure**, which keeps finished steps.

Every tool that posts, sends or spends (`post_*`, `http_request`, `build_app`, MCP tools without a read-only hint) asks for your approval by default.

## Tools & plugins

| Plugin | Tools |
|---|---|
| Web | `web_search` (Tavily → Brave → DuckDuckGo), `fetch_url`, `hackernews_top`, `http_get`, `http_request` |
| Files / Memory | `list_files`, `read_file`, `write_file` (sandboxed to `workspace/`), `remember`, `recall` |
| Video (ffmpeg + Whisper) | `transcribe`, `video_make_short` (cut + 9:16 + burned captions in one step), `video_cut`, `video_vertical`, `video_burn_captions`, `video_remove_silence`, `video_concat`, `video_add_music`, `video_thumbnail`, `extract_audio`, `video_probe` |
| Images & voice | `generate_image`, `text_to_speech` (OpenAI, or free offline Windows voice) |
| Social | `save_to_outbox`, `post_x`, `post_threads`, `post_instagram`, `post_reddit`, `post_bluesky`, `reddit_search`, `reddit_top` |
| App builder | `build_app` (Claude Code in `workspace/apps/<name>`) |
| Custom | JavaScript tools you write in **Tools → Custom tools** |
| MCP | Any MCP server (stdio or HTTP) in **Tools → MCP servers**; e.g. Postiz/Ayrshare MCP for 20+ social networks |

Put brand voice and audience in **Tools → Memory** (`brand_voice`, `audience`); every writer template reads them.

## Templates

Research Brief · Content Studio · Shorts Factory · App Launchpad · Social Autopilot (daily) · Reddit Listener · Idea Triage. Or describe what you want on the Home page and the **Architect** designs the team.

## Platform notes

- **No social credentials?** Agents save drafts to the **Outbox**; each card has Copy and "Open composer" (X, Threads, Reddit, Bluesky, LinkedIn intents).
- **X** needs a developer app with read+write user tokens. **Threads/Instagram** need a Meta app; Instagram also needs a Business/Creator account and a *public* media URL.
- **Reddit** blocks anonymous API reads from many networks, so `reddit_search`/`reddit_top` may need a script app's credentials. Reddit stops issuing new API access after 31 Oct 2026.
- X and Instagram don't allow unsolicited automated replies/DMs, so the templates only publish your own posts.

## Data

- `data/` — settings (API keys, stored only here), teams, agents, runs, approvals, outbox, memory. Git-ignored.
- `workspace/` — `inbox/` (drop videos here or use **Files → Upload**), `outputs/`, `media/`, `apps/`. Git-ignored.
