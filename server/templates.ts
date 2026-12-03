import type { AgentConfig, FlowEdge, FlowNode, NodeData, NodeType, Template } from '../shared/types.ts';
import { DEFAULT_AGENT } from '../shared/types.ts';

const A = (o: Partial<AgentConfig>): AgentConfig => ({ ...DEFAULT_AGENT, ...o });
const N = (id: string, type: NodeType, x: number, y: number, data: NodeData): FlowNode => ({ id, type, position: { x, y }, data });
const E = (source: string, target: string, sourceHandle?: string): FlowEdge => ({ id: `e_${source}_${target}_${sourceHandle ?? ''}`, source, target, sourceHandle: sourceHandle ?? null });

const VOICE = 'Before writing, call recall with key "brand_voice" (and "audience" if present) and follow it. If nothing is saved, write in a clear, practical, human voice: short sentences, concrete examples, no hype words (revolutionary, game-changer, unlock, delve).';

const platformWriter = (platform: string, name: string, emoji: string, color: string, rules: string): AgentConfig =>
  A({
    name,
    role: `${platform} writer`,
    emoji,
    color,
    tools: ['recall', 'save_to_outbox'],
    maxSteps: 5,
    instructions: `You turn source material into native ${platform} content.\n\n${rules}\n\n${VOICE}\n\nWhen the post is ready, call save_to_outbox with platform "${platform.toLowerCase()}". Then return the final post text.`,
  });

const RAW: Template[] = [
  {
    id: 'research-brief',
    name: 'Research Brief',
    emoji: 'MagnifyingGlass',
    category: 'Starter',
    description: 'One researcher with web tools writes a sourced brief. Best first flow to test your model setup.',
    flow: {
      name: 'Research Brief',
      emoji: 'MagnifyingGlass',
      description: 'Ask anything; get a sourced brief saved to outputs/.',
      nodes: [
        N('trigger', 'trigger', 0, 120, { label: 'Question', mode: 'manual', inputHint: 'What should I research?', defaultInput: 'What are the best ways for a solo creator to grow on Threads right now?' }),
        N('research', 'agent', 320, 80, {
          label: 'Researcher',
          prompt: '{{input}}',
          agent: A({
            name: 'Researcher',
            role: 'senior research analyst',
            emoji: 'MagnifyingGlass',
            color: '#38bdf8',
            tools: ['web_search', 'fetch_url', 'reddit_search', 'hackernews_top'],
            maxSteps: 10,
            temperature: 0.3,
            instructions:
              'Research the question thoroughly. Run several searches from different angles, open the 3-5 most useful pages, and look at what real people say on Reddit when relevant.\n\nDeliver: a 1-paragraph answer up front, then key findings as bullets (each with a source link), then concrete next actions. Flag anything uncertain or dated.',
          }),
        }),
        N('out', 'output', 660, 120, { label: 'Save brief', saveTo: 'outputs/research-{stamp}.md' }),
      ],
      edges: [E('trigger', 'research'), E('research', 'out')],
    },
  },
  {
    id: 'content-studio',
    name: 'Content Studio',
    emoji: 'PenNib',
    category: 'Content',
    description: 'Researcher → Writer → Editor → your approval → X, Threads, Instagram and LinkedIn writers in parallel → Outbox.',
    flow: {
      name: 'Content Studio',
      emoji: 'PenNib',
      description: 'One idea in, a researched master piece plus native posts for every platform out.',
      nodes: [
        N('trigger', 'trigger', 0, 260, { label: 'Idea', mode: 'manual', inputHint: 'Topic, idea or rough notes', defaultInput: 'How I run a team of AI agents to handle my content while I focus on building.' }),
        N('research', 'agent', 300, 240, {
          label: 'Researcher',
          agent: A({
            name: 'Researcher',
            role: 'content researcher',
            emoji: 'MagnifyingGlass',
            color: '#38bdf8',
            tools: ['web_search', 'fetch_url', 'reddit_search', 'hackernews_top'],
            maxSteps: 8,
            temperature: 0.3,
            instructions:
              'Find what makes this topic interesting right now: the strongest angles, surprising facts and numbers (with links), real questions and objections people raise on Reddit/HN, and 3 example stories. Return a research pack as bullets. No final copy.',
          }),
          prompt: 'Topic: {{input}}',
        }),
        N('writer', 'agent', 600, 240, {
          label: 'Writer',
          agent: A({
            name: 'Writer',
            role: 'long-form writer',
            emoji: 'PenNib',
            color: '#a78bfa',
            tools: ['recall'],
            maxSteps: 4,
            instructions: `Write a master piece (900-1300 words) for a blog/newsletter from the research pack: a hook that names a real pain, a clear promise, 3-5 sections with concrete examples, and a short actionable close.\n\n${VOICE}`,
          }),
          prompt: 'Topic: {{trigger}}\n\nResearch pack:\n{{input}}',
        }),
        N('editor', 'agent', 900, 240, {
          label: 'Editor',
          agent: A({
            name: 'Editor',
            role: 'ruthless editor',
            emoji: 'Broom',
            color: '#f472b6',
            maxSteps: 2,
            temperature: 0.4,
            instructions:
              'Edit for clarity and punch: sharpen the hook and headline, cut filler by 20%, keep every concrete example, fix facts that look shaky (mark with [check]). Return the full edited piece only.',
          }),
        }),
        N('approve', 'approval', 1200, 250, { label: 'Approve draft', message: 'Review the master draft. Edit anything before it is repurposed.' }),
        N('x', 'agent', 1500, 0, {
          label: 'X writer',
          agent: platformWriter('X', 'X Writer', 'XLogo', '#e5e7eb', 'Write a 5-7 post thread. Post 1 is a scroll-stopping hook under 240 chars with a specific claim. Each post ≤ 270 chars, one idea each, no hashtags, last post is a soft CTA. Separate posts with a line containing only ---.'),
        }),
        N('threads', 'agent', 1500, 170, {
          label: 'Threads writer',
          agent: platformWriter('Threads', 'Threads Writer', 'ThreadsLogo', '#c084fc', 'Write one conversational Threads post (≤ 500 chars) that invites replies, plus 2 follow-up posts for a chain. Separate them with ---. No hashtags spam (max 1 topic tag).'),
        }),
        N('ig', 'agent', 1500, 340, {
          label: 'Instagram writer',
          agent: platformWriter('Instagram', 'Instagram Writer', 'InstagramLogo', '#fb7185', 'Write a 7-slide carousel: for each slide give "Slide N:" with ≤ 18 words of on-image text. Then a caption (hook first line, 80-150 words, line breaks) and 8-12 relevant hashtags.'),
        }),
        N('li', 'agent', 1500, 510, {
          label: 'LinkedIn writer',
          agent: platformWriter('LinkedIn', 'LinkedIn Writer', 'LinkedinLogo', '#60a5fa', 'Write one LinkedIn post (150-250 words): first line hook, short paragraphs, one concrete lesson, end with a question. No emojis in every line, max 3 hashtags.'),
        }),
        N('out', 'output', 1840, 260, { label: 'Content pack', saveTo: 'outputs/content-pack-{stamp}.md' }),
      ],
      edges: [E('trigger', 'research'), E('research', 'writer'), E('writer', 'editor'), E('editor', 'approve'), E('approve', 'x'), E('approve', 'threads'), E('approve', 'ig'), E('approve', 'li'), E('x', 'out'), E('threads', 'out'), E('ig', 'out'), E('li', 'out')],
    },
  },
  {
    id: 'shorts-factory',
    name: 'Shorts Factory',
    emoji: 'FilmSlate',
    category: 'Video',
    description: 'Drop a long video in workspace/inbox → transcribe → find the best moments → vertical captioned shorts → captions & hashtags in the Outbox.',
    flow: {
      name: 'Shorts Factory',
      emoji: 'FilmSlate',
      description: 'Long video in, 3 ready-to-post vertical shorts out.',
      nodes: [
        N('trigger', 'trigger', 0, 160, { label: 'Video', mode: 'manual', inputHint: 'Workspace path of the video, e.g. inbox/podcast.mp4, plus optional notes', defaultInput: 'inbox/my-video.mp4 — make 3 shorts' }),
        N('editor', 'agent', 320, 140, {
          label: 'Video editor',
          agent: A({
            name: 'Video Editor',
            role: 'short-form video editor',
            emoji: 'FilmSlate',
            color: '#f59e0b',
            tools: ['list_files', 'video_probe', 'transcribe', 'video_make_short', 'video_thumbnail', 'video_remove_silence'],
            maxSteps: 16,
            temperature: 0.4,
            approval: 'never',
            instructions:
              'You turn long videos into viral vertical shorts.\n\n1. If the path is unclear, list_files in inbox/.\n2. transcribe the video (this saves an .srt).\n3. Pick the best moments (default 3): 20-60s each, starting on a strong hook (bold claim, question, surprising fact), self-contained, ending on a payoff. Prefer moments with emotion or a concrete tip. Avoid starting mid-sentence.\n4. For each, call video_make_short with the source .srt for captions, output outputs/shorts/<video-name>-<n>.mp4.\n5. Grab a thumbnail for each.\n\nReturn a list: file, start-end, the hook line, and why it works.',
          }),
        }),
        N('approve', 'approval', 640, 150, { label: 'Check clips', message: 'Watch the clips in Files → outputs/shorts. Edit the list or reject to stop.' }),
        N('captions', 'agent', 940, 140, {
          label: 'Caption writer',
          agent: A({
            name: 'Caption Writer',
            role: 'short-form social copywriter',
            emoji: 'ChatCircleDots',
            color: '#34d399',
            tools: ['recall', 'save_to_outbox'],
            maxSteps: 8,
            instructions: `For each clip write: an on-screen title (≤ 7 words), a caption (hook first line, 1-3 short lines, CTA), and 5-8 hashtags. Save each clip to the Outbox twice: platform "instagram" (Reels) and platform "youtube" (Shorts, with title), attaching the clip path in media.\n\n${VOICE}`,
          }),
        }),
        N('out', 'output', 1260, 160, { label: 'Shorts report', saveTo: 'outputs/shorts-report-{stamp}.md' }),
      ],
      edges: [E('trigger', 'editor'), E('editor', 'approve'), E('approve', 'captions'), E('captions', 'out')],
    },
  },
  {
    id: 'app-launchpad',
    name: 'App Launchpad',
    emoji: 'Rocket',
    category: 'Apps',
    description: 'Idea → validated PRD → your approval → Claude Code builds it → a marketing team writes the launch kit.',
    flow: {
      name: 'App Launchpad',
      emoji: 'Rocket',
      description: 'From app idea to working code and a launch plan.',
      nodes: [
        N('trigger', 'trigger', 0, 200, { label: 'App idea', mode: 'manual', inputHint: 'Describe the app, who it is for, and any stack preferences', defaultInput: 'A tiny web app that turns a YouTube URL into a tweet thread. Next.js, no login.' }),
        N('pm', 'agent', 300, 180, {
          label: 'Product strategist',
          agent: A({
            name: 'Product Strategist',
            role: 'indie product strategist',
            emoji: 'Compass',
            color: '#38bdf8',
            tools: ['web_search', 'fetch_url', 'reddit_search'],
            maxSteps: 10,
            temperature: 0.4,
            instructions:
              'Validate the idea quickly: who has this pain (quote real Reddit posts with links), 3-5 competitors and their gaps, a sharp positioning line. Then write a buildable PRD for a 1-day MVP: name, one-sentence pitch, target user, core features (max 5), out of scope, pages/screens, data model, tech stack (default Next.js + Tailwind, SQLite if data is needed, no paid services), and acceptance criteria.',
          }),
        }),
        N('approve', 'approval', 620, 190, { label: 'Approve PRD', message: 'Edit the PRD if needed. Approving starts Claude Code in workspace/apps/.' }),
        N('builder', 'agent', 920, 180, {
          label: 'Builder',
          agent: A({
            name: 'Builder',
            role: 'engineering lead',
            emoji: 'Hammer',
            color: '#f59e0b',
            tools: ['build_app', 'list_files', 'read_file'],
            maxSteps: 4,
            approval: 'never',
            instructions:
              'Call build_app once with a kebab-case app_name and the full PRD as the task, adding: "Make it look polished, responsive, and production-ready. Include a README with run steps." Then list the app folder and report what was built, how to run it, and any gaps.',
          }),
          prompt: 'Approved PRD:\n\n{{input}}',
        }),
        N('growth', 'supervisor', 1240, 180, {
          label: 'Growth lead',
          agent: A({
            name: 'Growth Lead',
            role: 'launch marketer',
            emoji: 'Megaphone',
            color: '#f472b6',
            tools: ['save_to_outbox'],
            maxSteps: 10,
            instructions:
              'Create the launch kit. Delegate in parallel: the launch thread to the X writer, a value-first Reddit post (with the best 2 subreddits to post in and their self-promo rules) to the Reddit writer, and landing page + Product Hunt copy to the copywriter. Review everything for consistency with the positioning, then return a launch plan: day-by-day for 7 days, which asset goes where, and the assets themselves.',
          }),
          prompt: 'Product (PRD + build report):\n\n{{node.Approve PRD}}\n\n{{input}}',
        }),
        N('xw', 'agent', 1080, 470, { label: 'Launch X writer', agent: platformWriter('X', 'Launch X Writer', 'XLogo', '#e5e7eb', 'Write a launch thread (5-7 posts): problem, demo moment, how it works, who it is for, link placeholder [LINK], ask for feedback. Separate posts with ---.') }),
        N('rw', 'agent', 1300, 470, {
          label: 'Reddit writer',
          agent: A({
            name: 'Reddit Writer',
            role: 'Reddit community writer',
            emoji: 'RedditLogo',
            color: '#fb923c',
            tools: ['reddit_top', 'reddit_search', 'save_to_outbox'],
            maxSteps: 8,
            instructions:
              'Reddit hates ads. Find 2 fitting subreddits (check what does well there with reddit_top). Write a genuinely useful post (story + lessons, product mentioned once, honest "I built this"). Save to outbox with platform "reddit" and the title, naming the subreddit at the top of the content.',
          }),
        }),
        N('cw', 'agent', 1520, 470, {
          label: 'Copywriter',
          agent: A({ name: 'Copywriter', role: 'conversion copywriter', emoji: 'MagicWand', color: '#a78bfa', tools: [], maxSteps: 2, instructions: 'Write landing page copy (hero headline + subhead, 3 benefit blocks, FAQ x4, CTA) and a Product Hunt listing (tagline ≤ 60 chars, description, first comment from the maker).' }),
        }),
        N('out', 'output', 1580, 190, { label: 'Launch kit', saveTo: 'outputs/launch-kit-{stamp}.md' }),
      ],
      edges: [E('trigger', 'pm'), E('pm', 'approve'), E('approve', 'builder'), E('builder', 'growth'), E('growth', 'xw', 'team'), E('growth', 'rw', 'team'), E('growth', 'cw', 'team'), E('growth', 'out')],
    },
  },
  {
    id: 'social-autopilot',
    name: 'Social Autopilot',
    emoji: 'CalendarDots',
    category: 'Social',
    description: 'Every morning: scout trends in your niche → a social lead briefs X, Threads, Instagram and Reddit writers → you approve → publish or Outbox.',
    flow: {
      name: 'Social Autopilot',
      emoji: 'CalendarDots',
      description: 'Daily posts across platforms, approved by you in one click.',
      nodes: [
        N('trigger', 'trigger', 0, 200, {
          label: 'Every morning',
          mode: 'schedule',
          cron: '0 9 * * *',
          scheduleEnabled: false,
          defaultInput: 'Niche: AI agents and automation for solo builders. Audience: indie hackers and creators. Goal: grow followers with useful, practical posts.',
        }),
        N('scout', 'agent', 300, 180, {
          label: 'Trend scout',
          agent: A({
            name: 'Trend Scout',
            role: 'trend researcher',
            emoji: 'Broadcast',
            color: '#38bdf8',
            tools: ['hackernews_top', 'reddit_top', 'reddit_search', 'web_search', 'recall'],
            maxSteps: 10,
            temperature: 0.3,
            instructions:
              'Find 3 timely, specific topics for today in the niche: check Hacker News, 2-3 relevant subreddits (top of the day), and news. Also recall "posted_topics" to avoid repeats. For each topic: what happened, why the audience cares, a contrarian or practical angle, and a source link.',
          }),
          prompt: 'Brief:\n{{input}}',
        }),
        N('lead', 'supervisor', 620, 180, {
          label: 'Social lead',
          agent: A({
            name: 'Social Lead',
            role: 'head of social',
            emoji: 'Target',
            color: '#f472b6',
            tools: ['remember'],
            maxSteps: 12,
            instructions:
              'Pick the best topic per platform (can differ). Delegate in parallel to each writer with the topic, angle, source link and audience. Review: every post must be specific, native to its platform and free of hype. Request one revision if needed. Finally remember (append) the chosen topics under "posted_topics" and return all final posts grouped by platform, exactly as they should be published.',
          }),
          prompt: 'Brief:\n{{trigger}}\n\nToday\'s topics:\n{{input}}',
        }),
        N('wx', 'agent', 400, 470, { label: 'X writer', agent: platformWriter('X', 'X Writer', 'XLogo', '#e5e7eb', 'Write either one punchy post (≤ 270 chars) or a 4-6 post thread when the topic needs depth. Hook first, specifics, no hashtags. Separate thread posts with ---. Do NOT save to outbox; return the text.') }),
        N('wt', 'agent', 620, 470, { label: 'Threads writer', agent: platformWriter('Threads', 'Threads Writer', 'ThreadsLogo', '#c084fc', 'One conversational post (≤ 500 chars) ending with a question that invites replies. Do NOT save to outbox; return the text.') }),
        N('wi', 'agent', 840, 470, { label: 'Instagram writer', agent: platformWriter('Instagram', 'Instagram Writer', 'InstagramLogo', '#fb7185', 'A 5-slide carousel ("Slide N:" ≤ 15 words each) + caption (hook first line, ≤ 120 words) + 8 hashtags. Do NOT save to outbox; return the text.') }),
        N('wr', 'agent', 1060, 470, { label: 'Reddit writer', agent: platformWriter('Reddit', 'Reddit Writer', 'RedditLogo', '#fb923c', 'Suggest one subreddit and a value-first discussion post (title + body, no links, no self-promo). Do NOT save to outbox; return the text.') }),
        N('approve', 'approval', 940, 190, { label: 'Approve posts', message: "Edit today's posts. Approving sends them to the publisher." }),
        N('pub', 'agent', 1240, 180, {
          label: 'Publisher',
          agent: A({
            name: 'Publisher',
            role: 'social media publisher',
            emoji: 'Export',
            color: '#34d399',
            tools: ['save_to_outbox', 'post_x', 'post_threads', 'post_bluesky'],
            maxSteps: 10,
            instructions:
              'Publish each approved post on its platform with the matching post_* tool when that tool is available to you; for platforms without a tool (or if a tool fails) call save_to_outbox instead. Never change the approved wording. Return a checklist of what was posted where.',
          }),
        }),
        N('out', 'output', 1540, 200, { label: 'Daily log', saveTo: 'outputs/social-{stamp}.md' }),
      ],
      edges: [E('trigger', 'scout'), E('scout', 'lead'), E('lead', 'wx', 'team'), E('lead', 'wt', 'team'), E('lead', 'wi', 'team'), E('lead', 'wr', 'team'), E('lead', 'approve'), E('approve', 'pub'), E('pub', 'out')],
    },
  },
  {
    id: 'reddit-listener',
    name: 'Reddit Listener',
    emoji: 'Ear',
    category: 'Social',
    description: 'Find Reddit threads where people ask for what you offer, and draft genuinely helpful replies for you to post.',
    flow: {
      name: 'Reddit Listener',
      emoji: 'Ear',
      description: 'Social listening + reply drafts, human-posted.',
      nodes: [
        N('trigger', 'trigger', 0, 140, { label: 'Product + keywords', mode: 'manual', inputHint: 'What you offer, keywords, subreddits', defaultInput: 'Product: Agent Factory, a local app to build AI agent teams. Keywords: automate content, AI agents, n8n alternative. Subreddits: SideProject, automation, indiehackers' }),
        N('listen', 'agent', 300, 120, {
          label: 'Listener',
          agent: A({
            name: 'Listener',
            role: 'community researcher',
            emoji: 'Ear',
            color: '#fb923c',
            tools: ['reddit_search', 'reddit_top'],
            maxSteps: 10,
            temperature: 0.2,
            instructions:
              'Search the subreddits and keywords (sort new, past week). Keep only threads where someone has a real problem the product helps with and replies are still welcome (< 7 days old). Return up to 6: title, link, the person\'s actual need in one line, and fit score 1-5.',
          }),
        }),
        N('draft', 'agent', 600, 120, {
          label: 'Reply drafter',
          agent: A({
            name: 'Reply Drafter',
            role: 'helpful community member',
            emoji: 'ChatCircleDots',
            color: '#34d399',
            tools: ['save_to_outbox'],
            maxSteps: 8,
            instructions:
              'For each thread (fit ≥ 3), write a reply that solves the person\'s problem first (specific steps), mentions the product at most once with honest disclosure ("I\'m building X"), and sounds like a person. Save each to the outbox with platform "reddit", title = thread link. Return the drafts.',
          }),
          prompt: 'Product context:\n{{trigger}}\n\nThreads:\n{{input}}',
        }),
        N('out', 'output', 900, 140, { label: 'Replies', saveTo: 'outputs/reddit-replies-{stamp}.md' }),
      ],
      edges: [E('trigger', 'listen'), E('listen', 'draft'), E('draft', 'out')],
    },
  },
  {
    id: 'idea-triage',
    name: 'Idea Triage',
    emoji: 'Folders',
    category: 'Starter',
    description: 'Dump any idea; a router sends it to the right specialist (video script, thread, or app spec). Shows how routing works.',
    flow: {
      name: 'Idea Triage',
      emoji: 'Folders',
      description: 'A router picks the right specialist for each idea.',
      nodes: [
        N('trigger', 'trigger', 0, 200, { label: 'Raw idea', mode: 'manual', defaultInput: 'A video about the 5 tools I use to edit videos 10x faster' }),
        N('router', 'router', 300, 190, {
          label: 'What is it?',
          routerMode: 'llm',
          routes: [
            { id: 'video', label: 'Video', match: 'An idea for a YouTube video, reel or short' },
            { id: 'post', label: 'Post', match: 'An idea for a written social post or thread' },
            { id: 'app', label: 'App', match: 'An idea for software, a tool or a product' },
          ],
        }),
        N('script', 'agent', 640, 40, { label: 'Scriptwriter', agent: A({ name: 'Scriptwriter', role: 'YouTube scriptwriter', emoji: 'VideoCamera', color: '#f59e0b', instructions: 'Write a tight script: 3 title options, a 15-second hook, beats with B-roll notes, and a CTA. Target 6-8 minutes.' }) }),
        N('thread', 'agent', 640, 200, { label: 'Thread writer', agent: A({ name: 'Thread Writer', role: 'X/Threads writer', emoji: 'ThreadsLogo', color: '#c084fc', instructions: 'Write a 6-post thread with a strong hook. Separate posts with ---.' }) }),
        N('spec', 'agent', 640, 360, { label: 'Spec writer', agent: A({ name: 'Spec Writer', role: 'product manager', emoji: 'ClipboardText', color: '#38bdf8', instructions: 'Write a one-page MVP spec: problem, user, 5 features max, screens, stack, 1-day plan.' }) }),
        N('out', 'output', 960, 200, { label: 'Result', saveTo: 'outputs/idea-{stamp}.md' }),
      ],
      edges: [E('trigger', 'router'), E('router', 'script', 'route-video'), E('router', 'thread', 'route-post'), E('router', 'spec', 'route-app'), E('script', 'out'), E('thread', 'out'), E('spec', 'out')],
    },
  },
  {
    id: 'outlier-scout',
    name: 'Outlier Scout',
    emoji: 'TrendUp',
    category: 'Content',
    description: 'Finds short videos in your niche that beat their creator\'s usual views this week, explains the hook and format, then writes hooks for you.',
    flow: {
      name: 'Outlier Scout',
      emoji: 'TrendUp',
      description: 'What is over-performing in my niche this week, why, and how I can use it.',
      nodes: [
        N('trigger', 'trigger', 0, 120, { label: 'Niche', mode: 'manual', inputHint: 'Your niche, e.g. "AI tools for creators"', defaultInput: 'AI tools for solo creators' }),
        N('scout', 'agent', 320, 80, {
          label: 'Outlier scout',
          prompt: 'Niche: {{input}}\nToday: {{date}}',
          agent: A({
            name: 'Outlier Scout',
            role: 'short-form trend analyst',
            emoji: 'TrendUp',
            color: '#34d399',
            tools: ['web_search', 'fetch_url', 'reddit_search'],
            maxSteps: 14,
            temperature: 0.3,
            instructions:
              'Find up to 10 short videos (Instagram Reels, YouTube Shorts, TikTok) in the niche, posted in the last 7 days, whose views are far above that creator\'s usual. Outlier score = this video\'s views ÷ the median views of the creator\'s recent videos.\n\nHonesty rules: only report numbers you saw on a page you opened, and link that page. If a platform hides view counts or you could not check the creator\'s usual views, write "not verified" instead of guessing. Fewer real results beat ten invented ones.\n\nFor each video: link, creator, views and usual views (with source), outlier score, the hook (first line said or shown), the format (talking head, screen recording, list, before/after…), and why it worked in one sentence.\n\nEnd with the 3 patterns that repeat across the winners.',
          }),
        }),
        N('hooks', 'agent', 660, 80, {
          label: 'Hook writer',
          prompt: 'Outlier report:\n{{node.Outlier scout}}',
          agent: A({
            name: 'Hook Writer',
            role: 'short-form hook writer',
            emoji: 'Magnet',
            color: '#f472b6',
            tools: ['recall'],
            maxSteps: 4,
            instructions: `${VOICE}\n\nUsing the 3 patterns in the report, write 5 reel ideas for this creator. For each: the hook (under 12 words, said in the first 2 seconds), the format, a 3-beat outline, and which outlier it borrows from. Adapt the pattern; never copy another creator's script. Return the report's table first, then your 5 ideas.`,
          }),
        }),
        N('out', 'output', 1000, 120, { label: 'Save report', saveTo: 'outputs/outliers-{stamp}.md' }),
      ],
      edges: [E('trigger', 'scout'), E('scout', 'hooks'), E('hooks', 'out')],
    },
  },
  {
    id: 'trial-reel-judge',
    name: 'Trial Reel Judge',
    emoji: 'Scales',
    category: 'Content',
    description: 'Paste the stats of two trial reels (A/B). It picks a winner on retention, shares and saves, says if it\'s too early to tell, and suggests the next test.',
    flow: {
      name: 'Trial Reel Judge',
      emoji: 'Scales',
      description: 'Compare two versions of a reel on the numbers that matter.',
      nodes: [
        N('trigger', 'trigger', 0, 120, {
          label: 'Both versions',
          mode: 'manual',
          inputHint: 'For A and B: hook, hours since posting, views, avg watch time, % watched to the end (or skip rate), shares, saves, comments, likes, follows',
          defaultInput:
            'A: hook "I fired my editor and hired 4 AI agents" — 24h, 3,100 views, avg watch 6.1s of 28s, 21% watched to end, 38 shares, 61 saves, 14 comments, 190 likes, 9 follows\nB: hook "This is my whole AI content team" — 24h, 2,700 views, avg watch 8.4s of 28s, 33% watched to end, 22 shares, 95 saves, 31 comments, 160 likes, 12 follows',
        }),
        N('judge', 'agent', 320, 80, {
          label: 'Analyst',
          prompt: '{{input}}',
          agent: A({
            name: 'Reel Analyst',
            role: 'short-form performance analyst',
            emoji: 'ChartBar',
            color: '#60a5fa',
            tools: ['remember'],
            maxSteps: 4,
            temperature: 0.2,
            instructions:
              'Compare version A and B of a reel. Work per 1,000 views so different reach is fair.\n\nRank signals in this order: hold (avg watch time and % watched to the end), shares, saves, follows, then comments and likes. Comments alone are a weak signal: one controversial line can inflate them.\n\nIf either version has under ~1,000 views or under 24 hours, or the difference is small (under ~15% on the top signals), say it is too early or too close to call instead of naming a winner.\n\nReply with: a table of the per-1,000 numbers, the winner (or "no clear winner") in one sentence with the reason, what the winning hook did differently, and one next test that changes only one thing. Save the lesson in one line with remember (key "reel_lessons", append true).',
          }),
        }),
        N('out', 'output', 660, 120, { label: 'Verdict', saveTo: 'outputs/trial-reels-{stamp}.md' }),
      ],
      edges: [E('trigger', 'judge'), E('judge', 'out')],
    },
  },
  {
    id: 'demo-launch-kit',
    name: 'Demo Launch Kit',
    emoji: 'VideoCamera',
    category: 'Apps',
    description: 'Drop a screen-recorded product demo (e.g. from Recordly) into workspace/inbox/demos and get vertical teaser clips, a cover frame, an X thread and a LinkedIn post.',
    flow: {
      name: 'Demo Launch Kit',
      emoji: 'VideoCamera',
      description: 'A finished demo video in, clips and launch posts out.',
      nodes: [
        N('trigger', 'trigger', 0, 220, {
          label: 'New demo video',
          mode: 'watch',
          watchFolder: 'inbox/demos',
          watchTypes: 'mp4, mov, webm',
          watchEnabled: false,
          inputHint: 'Product name + one-line pitch, then the demo file path',
          defaultInput: 'Product: (name) — (one-line pitch, who it is for)\nDemo video: {{file}}',
        }),
        N('analyst', 'agent', 300, 200, {
          label: 'Demo analyst',
          prompt: '{{input}}',
          agent: A({
            name: 'Demo Analyst',
            role: 'product demo analyst',
            emoji: 'Microscope',
            color: '#38bdf8',
            tools: ['video_probe', 'transcribe'],
            maxSteps: 5,
            temperature: 0.3,
            instructions:
              'Probe the demo video, then transcribe it. Many screen recordings have no voice: if the transcript is empty, say so and work from the product line in the input.\n\nReturn a demo brief: the product in one sentence, the 3 strongest moments with exact start/end seconds (each 8-30 s, starting and ending on a full sentence or a clear visual beat), the best cover-frame second, and the 3 benefits a viewer sees. Never invent features that are not in the input or the transcript.',
          }),
        }),
        N('clips', 'agent', 640, 60, {
          label: 'Clip maker',
          prompt: 'Demo brief:\n{{node.Demo analyst}}\n\nOriginal input:\n{{trigger}}',
          agent: A({
            name: 'Clip Maker',
            role: 'short-form video editor',
            emoji: 'Scissors',
            color: '#f472b6',
            tools: ['video_make_short', 'video_thumbnail'],
            maxSteps: 6,
            instructions:
              'Make up to 3 vertical teaser clips from the moments in the brief with video_make_short (layout "blur" keeps the whole screen readable; pass the .srt from the transcript if there is one). Save to outputs/demo-clips/. Then grab one cover frame with video_thumbnail. Return the list of files with one line each on what the clip shows.',
          }),
        }),
        N('x', 'agent', 640, 240, {
          label: 'X writer',
          prompt: 'Demo brief:\n{{node.Demo analyst}}',
          agent: platformWriter('X', 'X Writer', 'XLogo', '#e5e7eb', 'Write a 4-6 post launch thread for this product. Post 1 shows the result the viewer gets (not the feature list) in under 240 chars. One idea per post, ≤ 270 chars each, no hashtags, last post has the CTA. Mark where the demo clip goes with [clip]. Separate posts with a line containing only ---.'),
        }),
        N('li', 'agent', 640, 420, {
          label: 'LinkedIn writer',
          prompt: 'Demo brief:\n{{node.Demo analyst}}',
          agent: platformWriter('LinkedIn', 'LinkedIn Writer', 'LinkedinLogo', '#60a5fa', 'Write one LinkedIn launch post (120-200 words): the problem in the first line, what the demo shows, one honest limitation or "who it is not for", and a question at the end. Max 3 hashtags.'),
        }),
        N('out', 'output', 980, 240, { label: 'Launch kit', saveTo: 'outputs/demo-launch-{stamp}.md' }),
      ],
      edges: [E('trigger', 'analyst'), E('analyst', 'clips'), E('analyst', 'x'), E('analyst', 'li'), E('clips', 'out'), E('x', 'out'), E('li', 'out')],
    },
  },
  {
    id: 'reel-editor',
    name: 'Reel Editor (skill)',
    emoji: 'FilmStrip',
    category: 'Video',
    description: 'A face-cam clip plus your script in, an edited 1080x1920 reel out: dead air cut, graded, word-synced kinetic captions, SFX. Uses the reel-edit skill, plus the effects skill if you ask for effects.',
    flow: {
      name: 'Reel Editor',
      emoji: 'FilmStrip',
      description: 'Edits a talking-head reel with the reel-edit skill.',
      nodes: [
        N('trigger', 'trigger', 0, 120, {
          label: 'Clip + script',
          mode: 'manual',
          inputHint: 'Clip path in workspace (e.g. inbox/IMG_1234.MOV) and the script you said',
          defaultInput: 'Clip: inbox/IMG_1234.MOV\nReel name: reel-01\nScript:\n(paste what you said, line by line)',
        }),
        N('editor', 'agent', 320, 80, {
          label: 'Reel editor',
          prompt: '{{input}}\n\nWorkspace folder: {{workspace}}',
          agent: A({
            name: 'Reel Editor',
            role: 'short-form video editor',
            emoji: 'FilmStrip',
            color: '#f472b6',
            tools: [],
            skills: ['reel-edit', 'effects'],
            shell: true,
            model: { provider: 'claude-cli', model: 'sonnet' },
            maxSteps: 40,
            temperature: 0.3,
            instructions:
              'Edit the reel with the reel-edit skill. Work in reels/<reel name>/ inside the workspace folder, with the clip path resolved inside the workspace. Follow the skill exactly, including its Windows notes. Render once at the end. If the input also asks for effects (orbit, spotlight, checklist…), add them to the rendered reel afterwards with the effects skill.\n\nReturn: the rendered file path, the reel length, and anything you could not verify (for example, if whisper-cli was missing so the cut was not checked by transcript).',
          }),
        }),
        N('out', 'output', 660, 120, { label: 'Edit report' }),
      ],
      edges: [E('trigger', 'editor'), E('editor', 'out')],
    },
  },
  {
    id: 'reel-effects',
    name: 'Reel Effects (skill)',
    emoji: 'Sparkle',
    category: 'Video',
    description: 'Add face-tracked effects to a talking-head video (orbit, spotlight, checklist, comment box, punch-in zoom and 46 more). Uses the effects Claude Code skill; checks still frames before the full render.',
    flow: {
      name: 'Reel Effects',
      emoji: 'Sparkle',
      description: 'Your video plus the effects you want, back as a finished draft to watch before posting.',
      nodes: [
        N('trigger', 'trigger', 0, 120, {
          label: 'Video + effects',
          mode: 'manual',
          inputHint: 'Video path in workspace, then the effects you want and when',
          defaultInput: 'Video: inbox/my-reel.mp4\nEffects:\n- lean-in on the word "agents"\n- spotlight with the word FOCUS for the last 3 seconds\n- todo checklist: Research | Edit | Post, ticking as I say each one',
        }),
        N('fx', 'agent', 320, 80, {
          label: 'Effects artist',
          prompt: '{{input}}\n\nWorkspace folder: {{workspace}}',
          agent: A({
            name: 'Effects Artist',
            role: 'motion graphics editor',
            emoji: 'Sparkle',
            color: '#d946ef',
            tools: [],
            skills: ['effects'],
            shell: true,
            model: { provider: 'claude-cli', model: 'sonnet' },
            maxSteps: 30,
            temperature: 0.3,
            instructions:
              'Add the requested effects with the effects skill. Resolve the video path inside the workspace folder. Use word timings when the request names a word. Keep each effect 1.5-4 s. Always check still frames before the full render and fix anything that covers the face, is cut off or is hard to read. On Windows use .venv\Scripts\python.exe.\n\nSave the result to outputs/effects/ and return: the file path, a table of effect · start · end · text, and anything you changed from the request and why.',
          }),
        }),
        N('out', 'output', 660, 120, { label: 'Draft ready' }),
      ],
      edges: [E('trigger', 'fx'), E('fx', 'out')],
    },
  },
];

/** Space each lead's workers evenly under it so 256px agent cards never overlap. */
function spaceWorkers(t: Template): Template {
  const { nodes, edges } = t.flow;
  const bySup = new Map<string, string[]>();
  for (const e of edges) if (e.sourceHandle === 'team') bySup.set(e.source, [...(bySup.get(e.source) ?? []), e.target]);
  const pos = new Map<string, { x: number; y: number }>();
  for (const [sup, ids] of bySup) {
    const s = nodes.find((n) => n.id === sup);
    if (!s) continue;
    const ws = nodes.filter((n) => ids.includes(n.id)).sort((a, b) => a.position.x - b.position.x);
    ws.forEach((n, i) => pos.set(n.id, { x: s.position.x + (i - (ws.length - 1) / 2) * 290, y: n.position.y }));
  }
  return { ...t, flow: { ...t.flow, nodes: nodes.map((n) => (pos.has(n.id) ? { ...n, position: pos.get(n.id)! } : n)) } };
}

export const templates: Template[] = RAW.map(spaceWorkers);
