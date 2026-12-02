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
    emoji: '🔎',
    category: 'Starter',
    description: 'One researcher with web tools writes a sourced brief. Best first flow to test your model setup.',
    flow: {
      name: 'Research Brief',
      emoji: '🔎',
      description: 'Ask anything; get a sourced brief saved to outputs/.',
      nodes: [
        N('trigger', 'trigger', 0, 120, { label: 'Question', mode: 'manual', inputHint: 'What should I research?', defaultInput: 'What are the best ways for a solo creator to grow on Threads right now?' }),
        N('research', 'agent', 320, 80, {
          label: 'Researcher',
          prompt: '{{input}}',
          agent: A({
            name: 'Researcher',
            role: 'senior research analyst',
            emoji: '🔎',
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
    emoji: '✍️',
    category: 'Content',
    description: 'Researcher → Writer → Editor → your approval → X, Threads, Instagram and LinkedIn writers in parallel → Outbox.',
    flow: {
      name: 'Content Studio',
      emoji: '✍️',
      description: 'One idea in, a researched master piece plus native posts for every platform out.',
      nodes: [
        N('trigger', 'trigger', 0, 260, { label: 'Idea', mode: 'manual', inputHint: 'Topic, idea or rough notes', defaultInput: 'How I run a team of AI agents to handle my content while I focus on building.' }),
        N('research', 'agent', 300, 240, {
          label: 'Researcher',
          agent: A({
            name: 'Researcher',
            role: 'content researcher',
            emoji: '🔎',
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
            emoji: '✍️',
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
            emoji: '🧹',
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
          agent: platformWriter('X', 'X Writer', '𝕏', '#e5e7eb', 'Write a 5-7 post thread. Post 1 is a scroll-stopping hook under 240 chars with a specific claim. Each post ≤ 270 chars, one idea each, no hashtags, last post is a soft CTA. Separate posts with a line containing only ---.'),
        }),
        N('threads', 'agent', 1500, 170, {
          label: 'Threads writer',
          agent: platformWriter('Threads', 'Threads Writer', '🧵', '#c084fc', 'Write one conversational Threads post (≤ 500 chars) that invites replies, plus 2 follow-up posts for a chain. Separate them with ---. No hashtags spam (max 1 topic tag).'),
        }),
        N('ig', 'agent', 1500, 340, {
          label: 'Instagram writer',
          agent: platformWriter('Instagram', 'Instagram Writer', '📸', '#fb7185', 'Write a 7-slide carousel: for each slide give "Slide N:" with ≤ 18 words of on-image text. Then a caption (hook first line, 80-150 words, line breaks) and 8-12 relevant hashtags.'),
        }),
        N('li', 'agent', 1500, 510, {
          label: 'LinkedIn writer',
          agent: platformWriter('LinkedIn', 'LinkedIn Writer', '💼', '#60a5fa', 'Write one LinkedIn post (150-250 words): first line hook, short paragraphs, one concrete lesson, end with a question. No emojis in every line, max 3 hashtags.'),
        }),
        N('out', 'output', 1840, 260, { label: 'Content pack', saveTo: 'outputs/content-pack-{stamp}.md' }),
      ],
      edges: [E('trigger', 'research'), E('research', 'writer'), E('writer', 'editor'), E('editor', 'approve'), E('approve', 'x'), E('approve', 'threads'), E('approve', 'ig'), E('approve', 'li'), E('x', 'out'), E('threads', 'out'), E('ig', 'out'), E('li', 'out')],
    },
  },
  {
    id: 'shorts-factory',
    name: 'Shorts Factory',
    emoji: '🎬',
    category: 'Video',
    description: 'Drop a long video in workspace/inbox → transcribe → find the best moments → vertical captioned shorts → captions & hashtags in the Outbox.',
    flow: {
      name: 'Shorts Factory',
      emoji: '🎬',
      description: 'Long video in, 3 ready-to-post vertical shorts out.',
      nodes: [
        N('trigger', 'trigger', 0, 160, { label: 'Video', mode: 'manual', inputHint: 'Workspace path of the video, e.g. inbox/podcast.mp4, plus optional notes', defaultInput: 'inbox/my-video.mp4 — make 3 shorts' }),
        N('editor', 'agent', 320, 140, {
          label: 'Video editor',
          agent: A({
            name: 'Video Editor',
            role: 'short-form video editor',
            emoji: '🎬',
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
            emoji: '💬',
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
    emoji: '🚀',
    category: 'Apps',
    description: 'Idea → validated PRD → your approval → Claude Code builds it → a marketing team writes the launch kit.',
    flow: {
      name: 'App Launchpad',
      emoji: '🚀',
      description: 'From app idea to working code and a launch plan.',
      nodes: [
        N('trigger', 'trigger', 0, 200, { label: 'App idea', mode: 'manual', inputHint: 'Describe the app, who it is for, and any stack preferences', defaultInput: 'A tiny web app that turns a YouTube URL into a tweet thread. Next.js, no login.' }),
        N('pm', 'agent', 300, 180, {
          label: 'Product strategist',
          agent: A({
            name: 'Product Strategist',
            role: 'indie product strategist',
            emoji: '🧭',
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
            emoji: '🛠️',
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
            emoji: '📣',
            color: '#f472b6',
            tools: ['save_to_outbox'],
            maxSteps: 10,
            instructions:
              'Create the launch kit. Delegate in parallel: the launch thread to the X writer, a value-first Reddit post (with the best 2 subreddits to post in and their self-promo rules) to the Reddit writer, and landing page + Product Hunt copy to the copywriter. Review everything for consistency with the positioning, then return a launch plan: day-by-day for 7 days, which asset goes where, and the assets themselves.',
          }),
          prompt: 'Product (PRD + build report):\n\n{{node.Approve PRD}}\n\n{{input}}',
        }),
        N('xw', 'agent', 1080, 470, { label: 'Launch X writer', agent: platformWriter('X', 'Launch X Writer', '𝕏', '#e5e7eb', 'Write a launch thread (5-7 posts): problem, demo moment, how it works, who it is for, link placeholder [LINK], ask for feedback. Separate posts with ---.') }),
        N('rw', 'agent', 1300, 470, {
          label: 'Reddit writer',
          agent: A({
            name: 'Reddit Writer',
            role: 'Reddit community writer',
            emoji: '👽',
            color: '#fb923c',
            tools: ['reddit_top', 'reddit_search', 'save_to_outbox'],
            maxSteps: 8,
            instructions:
              'Reddit hates ads. Find 2 fitting subreddits (check what does well there with reddit_top). Write a genuinely useful post (story + lessons, product mentioned once, honest "I built this"). Save to outbox with platform "reddit" and the title, naming the subreddit at the top of the content.',
          }),
        }),
        N('cw', 'agent', 1520, 470, {
          label: 'Copywriter',
          agent: A({ name: 'Copywriter', role: 'conversion copywriter', emoji: '🪄', color: '#a78bfa', tools: [], maxSteps: 2, instructions: 'Write landing page copy (hero headline + subhead, 3 benefit blocks, FAQ x4, CTA) and a Product Hunt listing (tagline ≤ 60 chars, description, first comment from the maker).' }),
        }),
        N('out', 'output', 1580, 190, { label: 'Launch kit', saveTo: 'outputs/launch-kit-{stamp}.md' }),
      ],
      edges: [E('trigger', 'pm'), E('pm', 'approve'), E('approve', 'builder'), E('builder', 'growth'), E('growth', 'xw', 'team'), E('growth', 'rw', 'team'), E('growth', 'cw', 'team'), E('growth', 'out')],
    },
  },
  {
    id: 'social-autopilot',
    name: 'Social Autopilot',
    emoji: '📅',
    category: 'Social',
    description: 'Every morning: scout trends in your niche → a social lead briefs X, Threads, Instagram and Reddit writers → you approve → publish or Outbox.',
    flow: {
      name: 'Social Autopilot',
      emoji: '📅',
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
            emoji: '📡',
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
            emoji: '🎯',
            color: '#f472b6',
            tools: ['remember'],
            maxSteps: 12,
            instructions:
              'Pick the best topic per platform (can differ). Delegate in parallel to each writer with the topic, angle, source link and audience. Review: every post must be specific, native to its platform and free of hype. Request one revision if needed. Finally remember (append) the chosen topics under "posted_topics" and return all final posts grouped by platform, exactly as they should be published.',
          }),
          prompt: 'Brief:\n{{trigger}}\n\nToday\'s topics:\n{{input}}',
        }),
        N('wx', 'agent', 400, 470, { label: 'X writer', agent: platformWriter('X', 'X Writer', '𝕏', '#e5e7eb', 'Write either one punchy post (≤ 270 chars) or a 4-6 post thread when the topic needs depth. Hook first, specifics, no hashtags. Separate thread posts with ---. Do NOT save to outbox; return the text.') }),
        N('wt', 'agent', 620, 470, { label: 'Threads writer', agent: platformWriter('Threads', 'Threads Writer', '🧵', '#c084fc', 'One conversational post (≤ 500 chars) ending with a question that invites replies. Do NOT save to outbox; return the text.') }),
        N('wi', 'agent', 840, 470, { label: 'Instagram writer', agent: platformWriter('Instagram', 'Instagram Writer', '📸', '#fb7185', 'A 5-slide carousel ("Slide N:" ≤ 15 words each) + caption (hook first line, ≤ 120 words) + 8 hashtags. Do NOT save to outbox; return the text.') }),
        N('wr', 'agent', 1060, 470, { label: 'Reddit writer', agent: platformWriter('Reddit', 'Reddit Writer', '👽', '#fb923c', 'Suggest one subreddit and a value-first discussion post (title + body, no links, no self-promo). Do NOT save to outbox; return the text.') }),
        N('approve', 'approval', 940, 190, { label: 'Approve posts', message: "Edit today's posts. Approving sends them to the publisher." }),
        N('pub', 'agent', 1240, 180, {
          label: 'Publisher',
          agent: A({
            name: 'Publisher',
            role: 'social media publisher',
            emoji: '📤',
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
    emoji: '👂',
    category: 'Social',
    description: 'Find Reddit threads where people ask for what you offer, and draft genuinely helpful replies for you to post.',
    flow: {
      name: 'Reddit Listener',
      emoji: '👂',
      description: 'Social listening + reply drafts, human-posted.',
      nodes: [
        N('trigger', 'trigger', 0, 140, { label: 'Product + keywords', mode: 'manual', inputHint: 'What you offer, keywords, subreddits', defaultInput: 'Product: Agent Factory, a local app to build AI agent teams. Keywords: automate content, AI agents, n8n alternative. Subreddits: SideProject, automation, indiehackers' }),
        N('listen', 'agent', 300, 120, {
          label: 'Listener',
          agent: A({
            name: 'Listener',
            role: 'community researcher',
            emoji: '👂',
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
            emoji: '💬',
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
    emoji: '🗂️',
    category: 'Starter',
    description: 'Dump any idea; a router sends it to the right specialist (video script, thread, or app spec). Shows how routing works.',
    flow: {
      name: 'Idea Triage',
      emoji: '🗂️',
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
        N('script', 'agent', 640, 40, { label: 'Scriptwriter', agent: A({ name: 'Scriptwriter', role: 'YouTube scriptwriter', emoji: '🎥', color: '#f59e0b', instructions: 'Write a tight script: 3 title options, a 15-second hook, beats with B-roll notes, and a CTA. Target 6-8 minutes.' }) }),
        N('thread', 'agent', 640, 200, { label: 'Thread writer', agent: A({ name: 'Thread Writer', role: 'X/Threads writer', emoji: '🧵', color: '#c084fc', instructions: 'Write a 6-post thread with a strong hook. Separate posts with ---.' }) }),
        N('spec', 'agent', 640, 360, { label: 'Spec writer', agent: A({ name: 'Spec Writer', role: 'product manager', emoji: '📋', color: '#38bdf8', instructions: 'Write a one-page MVP spec: problem, user, 5 features max, screens, stack, 1-day plan.' }) }),
        N('out', 'output', 960, 200, { label: 'Result', saveTo: 'outputs/idea-{stamp}.md' }),
      ],
      edges: [E('trigger', 'router'), E('router', 'script', 'route-video'), E('router', 'thread', 'route-post'), E('router', 'spec', 'route-app'), E('script', 'out'), E('thread', 'out'), E('spec', 'out')],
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
