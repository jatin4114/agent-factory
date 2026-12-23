import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { wsPath } from '../store.ts';
import { type Plugin, schema, str, num } from './types.ts';

/**
 * Trend scanning for the Idea Team. Uses yt-dlp (no API key, no login) to read public YouTube listings.
 * Instagram has no safe keyless source, so the Instagram Scout works from links the owner drops in.
 */

interface Vid {
  id: string;
  title: string;
  channel: string;
  channelUrl: string;
  views: number;
  duration: number;
  url: string;
}

function ytdlp(args: string[], signal?: AbortSignal, timeoutMs = 90000): Promise<string> {
  return new Promise((resolve, reject) => {
    const bin = process.env.YT_DLP ?? 'yt-dlp';
    const child = spawn(bin, ['--flat-playlist', '--dump-json', '--no-warnings', '--ignore-errors', ...args], { signal, windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`yt-dlp not found or failed to start (${e.message}). Install it (winget install yt-dlp) or set YT_DLP.`));
    });
    child.on('close', () => {
      clearTimeout(timer);
      if (!out.trim() && err.trim()) reject(new Error(`yt-dlp gave nothing: ${err.slice(-600)}`));
      else resolve(out);
    });
  });
}

function parse(out: string): Vid[] {
  const vids: Vid[] = [];
  for (const line of out.split('\n')) {
    if (!line.trim().startsWith('{')) continue;
    try {
      const j = JSON.parse(line);
      if (!j.id) continue;
      vids.push({
        id: j.id,
        title: j.title ?? '',
        channel: j.channel ?? j.uploader ?? '',
        channelUrl: j.channel_url ?? j.uploader_url ?? '',
        views: Number(j.view_count ?? 0),
        duration: Number(j.duration ?? 0),
        url: j.url ?? `https://www.youtube.com/watch?v=${j.id}`,
      });
    } catch {
      /* skip a bad line */
    }
  }
  return vids;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

/** A channel's typical views: the median of its latest uploads, so one hit does not skew it. */
async function baseline(channelUrl: string, signal?: AbortSignal): Promise<number> {
  const base = channelUrl.replace(/\/+$/, '');
  const out = await ytdlp(['-I', '1:15', `${base}/videos`], signal).catch(() => '');
  const views = parse(out).map((v) => v.views).filter((v) => v > 0);
  return views.length >= 4 ? median(views) : 0;
}

async function inBatches<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

export const trendsPlugin: Plugin = {
  id: 'trends',
  name: 'Trend scan',
  icon: 'trending-up',
  description: 'Find fast-rising YouTube videos (views far above the channel\'s normal) with yt-dlp. No API key.',
  credentials: [],
  tools: [
    {
      name: 'ideas_prepare',
      description:
        'Start an idea scan: makes projects/ideas/YYYY-MM-DD/ (reused if it exists), and makes projects/ideas/watchlist.md, instagram-inbox.md and swipe-file.md the first time. Returns the job folder and the files to read.',
      parameters: schema({ request: ['string', 'The scan request: optional lines "focus: …", "watch: @channel, @channel", "keywords: …"'] }, []),
      async run(a) {
        const now = new Date(); // local date, so a morning run in India is not filed under yesterday's UTC date
        const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const root = 'projects/ideas';
        const job = `${root}/${day}`;
        fs.mkdirSync(wsPath(job), { recursive: true });
        const seed: Record<string, string> = {
          'watchlist.md': '# Watchlist\n\n## Niche\nHinglish shorts and videos on local AI, Ollama, AI tools, developer tools and developer comedy.\n\n## Keywords\n- ollama\n- local llm\n- run ai locally\n- ai coding tools\n- developer humour\n\n## YouTube creators to watch\n(add channel URLs, one per line, e.g. https://www.youtube.com/@name)\n\n## Subreddits\nLocalLLaMA, ollama, programming, ChatGPTCoding, ClaudeAI\n',
          'instagram-inbox.md': '# Instagram inbox\n\nPaste reel links here while you scroll Explore. One per line, then optional notes (views, followers, audio, why it caught your eye).\n',
          'swipe-file.md': '# Swipe file\n\n## Patterns that keep working\n\n## Entries\n',
        };
        const made: string[] = [];
        for (const [f, body] of Object.entries(seed)) {
          const p = wsPath(`${root}/${f}`);
          if (!fs.existsSync(p)) {
            fs.writeFileSync(p, body);
            made.push(f);
          }
        }
        const req = str(a.request).trim();
        return `Job folder: ${job}\nDate: ${day}\nWatchlist: ${root}/watchlist.md\nInstagram inbox: ${root}/instagram-inbox.md\nSwipe file: ${root}/swipe-file.md\n${made.length ? `Created first-time files: ${made.join(', ')}\n` : ''}${req ? `Request:\n${req}\n` : ''}Write everything for this scan inside the job folder.`;
      },
    },
    {
      name: 'youtube_outliers',
      description:
        'Search YouTube uploads from the last 7 days for a query and rank them by outlier ratio: the video\'s views divided by the median views of that channel\'s last 15 uploads. A ratio of 3 or more means the topic or format is beating the channel\'s normal. Only uploads from this week are read. Returns title, channel, views, duration, ratio and URL.',
      parameters: schema(
        {
          query: ['string', 'Search words, e.g. "ollama local llm"'],
          max_results: ['number', 'Uploads to read from the search (default 25, max 50)'],
          shorts_only: ['boolean', 'Keep only videos of 60 seconds or less'],
          min_views: ['number', 'Ignore videos under this many views (default 1000)'],
        },
        ['query'],
      ),
      async run(a, ctx) {
        const n = Math.min(50, Math.max(5, num(a.max_results, 25)));
        const minViews = num(a.min_views, 1000);
        // YouTube's own filter: uploaded this week, sorted by view count (sp=CAMSBAgDEAE%3D).
        const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(str(a.query))}&sp=CAMSBAgDEAE%253D`;
        const out = await ytdlp(['-I', `1:${n}`, url], ctx.signal);
        let vids = parse(out).filter((v) => v.views >= minViews);
        if (a.shorts_only) vids = vids.filter((v) => v.duration > 0 && v.duration <= 60);
        const channels = [...new Set(vids.map((v) => v.channelUrl).filter(Boolean))].slice(0, 12);
        ctx.log(`Checking ${channels.length} channels for their normal views`);
        const bases = new Map<string, number>();
        await inBatches(channels, 3, async (c) => bases.set(c, await baseline(c, ctx.signal)));
        const rows = vids.map((v) => {
          const b = bases.get(v.channelUrl) ?? 0;
          return { title: v.title, channel: v.channel, views: v.views, channel_median_views: b || null, outlier_ratio: b ? Math.round((v.views / b) * 10) / 10 : null, seconds: v.duration, url: v.url };
        });
        rows.sort((x, y) => (y.outlier_ratio ?? 0) - (x.outlier_ratio ?? 0) || y.views - x.views);
        return { query: str(a.query), note: 'outlier_ratio is null when the channel baseline could not be read; judge those by views alone.', results: rows.slice(0, 20) };
      },
    },
    {
      name: 'youtube_channel_recent',
      description:
        'List a channel\'s latest uploads with views and each video\'s ratio to the channel\'s median. Use it to watch specific creators. Accepts a channel URL such as https://www.youtube.com/@name.',
      parameters: schema({ channel_url: ['string', 'Channel URL (https://www.youtube.com/@name)'], count: ['number', 'How many latest uploads (default 15, max 30)'] }, ['channel_url']),
      async run(a, ctx) {
        const count = Math.min(30, Math.max(5, num(a.count, 15)));
        const base = str(a.channel_url).replace(/\/+$/, '').replace(/\/(videos|shorts)$/, '');
        const [long, short] = await Promise.all([ytdlp(['-I', `1:${count}`, `${base}/videos`], ctx.signal).catch(() => ''), ytdlp(['-I', `1:${count}`, `${base}/shorts`], ctx.signal).catch(() => '')]);
        const mk = (vs: Vid[], kind: string) => {
          const m = median(vs.map((v) => v.views).filter((x) => x > 0));
          return vs.map((v) => ({ kind, title: v.title, views: v.views, ratio: m ? Math.round((v.views / m) * 10) / 10 : null, url: v.url }));
        };
        const rows = [...mk(parse(long), 'long'), ...mk(parse(short), 'short')];
        if (!rows.length) throw new Error('No uploads found. Check the channel URL.');
        return rows.sort((x, y) => (y.ratio ?? 0) - (x.ratio ?? 0));
      },
    },
  ],
};
