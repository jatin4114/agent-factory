import crypto from 'node:crypto';
import { bus } from '../bus.ts';
import { outbox, uid } from '../store.ts';
import type { OutboxItem } from '../../shared/types.ts';
import { type Plugin, type ToolContext, schema, str, num } from './types.ts';

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

/** OAuth 1.0a header for X (user context). JSON bodies are not part of the signature. */
function oauth1(method: string, url: string, ck: string, cs: string, at: string, ats: string) {
  const oauth: Record<string, string> = {
    oauth_consumer_key: ck,
    oauth_nonce: crypto.randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_token: at,
    oauth_version: '1.0',
  };
  const u = new URL(url);
  const params: Record<string, string> = { ...oauth };
  u.searchParams.forEach((v, k) => (params[k] = v));
  const paramStr = Object.keys(params)
    .sort()
    .map((k) => `${enc(k)}=${enc(params[k])}`)
    .join('&');
  const base = [method.toUpperCase(), enc(u.origin + u.pathname), enc(paramStr)].join('&');
  oauth.oauth_signature = crypto.createHmac('sha1', `${enc(cs)}&${enc(ats)}`).update(base).digest('base64');
  return 'OAuth ' + Object.entries(oauth).map(([k, v]) => `${enc(k)}="${enc(v)}"`).join(', ');
}

async function xTweet(ctx: ToolContext, text: string, replyTo?: string) {
  const url = 'https://api.twitter.com/2/tweets';
  const auth = oauth1('POST', url, ctx.cred('X_API_KEY'), ctx.cred('X_API_SECRET'), ctx.cred('X_ACCESS_TOKEN'), ctx.cred('X_ACCESS_SECRET'));
  const body: Record<string, unknown> = { text };
  if (replyTo) body.reply = { in_reply_to_tweet_id: replyTo };
  const r = await fetch(url, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`X API ${r.status}: ${JSON.stringify(j).slice(0, 400)}`);
  return j.data.id as string;
}

const threadsBase = 'https://graph.threads.net/v1.0';
async function threadsPost(ctx: ToolContext, text: string, imageUrl?: string, replyTo?: string) {
  const token = ctx.cred('THREADS_ACCESS_TOKEN');
  const q = new URLSearchParams({ media_type: imageUrl ? 'IMAGE' : 'TEXT', text, access_token: token });
  if (imageUrl) q.set('image_url', imageUrl);
  if (replyTo) q.set('reply_to_id', replyTo);
  const c = await fetch(`${threadsBase}/me/threads?${q}`, { method: 'POST' });
  const cj = await c.json();
  if (!c.ok) throw new Error(`Threads ${c.status}: ${JSON.stringify(cj).slice(0, 400)}`);
  await new Promise((r) => setTimeout(r, imageUrl ? 8000 : 1500));
  const p = await fetch(`${threadsBase}/me/threads_publish?${new URLSearchParams({ creation_id: cj.id, access_token: token })}`, { method: 'POST' });
  const pj = await p.json();
  if (!p.ok) throw new Error(`Threads publish ${p.status}: ${JSON.stringify(pj).slice(0, 400)}`);
  return pj.id as string;
}

async function redditToken(ctx: ToolContext) {
  const id = ctx.cred('REDDIT_CLIENT_ID');
  const secret = ctx.cred('REDDIT_CLIENT_SECRET');
  if (!id || !secret || !ctx.cred('REDDIT_USERNAME')) return null;
  const r = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: { authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'content-type': 'application/x-www-form-urlencoded', 'user-agent': redditUA(ctx) },
    body: new URLSearchParams({ grant_type: 'password', username: ctx.cred('REDDIT_USERNAME'), password: ctx.cred('REDDIT_PASSWORD') }).toString(),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error(`Reddit auth failed: ${JSON.stringify(j).slice(0, 300)}`);
  return j.access_token as string;
}
const redditUA = (ctx: ToolContext) => `windows:agent-factory:0.1 (by /u/${ctx.cred('REDDIT_USERNAME') || 'agent-factory'})`;

async function redditGet(ctx: ToolContext, pathAndQuery: string) {
  let r = await fetch(`https://www.reddit.com${pathAndQuery}`, { headers: { 'user-agent': redditUA(ctx) } });
  if (r.status === 403 || r.status === 429) {
    const token = await redditToken(ctx);
    if (token) r = await fetch(`https://oauth.reddit.com${pathAndQuery.replace('.json', '')}`, { headers: { authorization: `Bearer ${token}`, 'user-agent': redditUA(ctx) } });
  }
  if (!r.ok) throw new Error(`Reddit ${r.status}. Reddit blocks anonymous API reads from many networks; add Reddit credentials in Tools → Social media.`);
  const j = await r.json();
  return (j.data?.children ?? []).map((c: { data: Record<string, unknown> }) => ({
    title: c.data.title,
    subreddit: c.data.subreddit,
    score: c.data.score,
    comments: c.data.num_comments,
    url: `https://reddit.com${c.data.permalink}`,
    text: str(c.data.selftext).slice(0, 500),
    created: new Date(Number(c.data.created_utc) * 1000).toISOString().slice(0, 16),
  }));
}

export function addToOutbox(item: Omit<OutboxItem, 'id' | 'createdAt' | 'status'>) {
  const it: OutboxItem = { ...item, id: uid('ob_'), status: 'draft', createdAt: Date.now() };
  outbox.put(it);
  bus.emit({ type: 'outbox', item: it });
  return it;
}

export const socialPlugin: Plugin = {
  id: 'social',
  name: 'Social media',
  icon: 'megaphone',
  description: 'Publish to X, Threads, Instagram, Reddit and Bluesky, research Reddit, or queue drafts in the Outbox.',
  docs:
    'Every publish tool needs your approval by default. No credentials? Agents use save_to_outbox and you post with one click. Instagram needs a Business/Creator account and a public media URL. Reddit stops issuing new API keys after 31 Oct 2026; reading works without keys.',
  credentials: [
    { key: 'X_API_KEY', label: 'X API key (consumer key)', secret: true, help: 'developer.x.com → your app → Keys and tokens' },
    { key: 'X_API_SECRET', label: 'X API secret', secret: true },
    { key: 'X_ACCESS_TOKEN', label: 'X access token (read+write)', secret: true },
    { key: 'X_ACCESS_SECRET', label: 'X access token secret', secret: true },
    { key: 'THREADS_ACCESS_TOKEN', label: 'Threads long-lived access token', secret: true, help: 'Meta developer app with threads_content_publish' },
    { key: 'INSTAGRAM_USER_ID', label: 'Instagram business user id' },
    { key: 'INSTAGRAM_ACCESS_TOKEN', label: 'Instagram access token', secret: true },
    { key: 'REDDIT_CLIENT_ID', label: 'Reddit app client id (script app)' },
    { key: 'REDDIT_CLIENT_SECRET', label: 'Reddit app secret', secret: true },
    { key: 'REDDIT_USERNAME', label: 'Reddit username' },
    { key: 'REDDIT_PASSWORD', label: 'Reddit password', secret: true },
    { key: 'BLUESKY_HANDLE', label: 'Bluesky handle (you.bsky.social)' },
    { key: 'BLUESKY_APP_PASSWORD', label: 'Bluesky app password', secret: true },
  ],
  tools: [
    {
      name: 'save_to_outbox',
      description:
        'Queue a ready-to-post draft in the Outbox for a platform (x, threads, instagram, reddit, linkedin, youtube, tiktok, bluesky, newsletter, blog). The user posts it with one click. Safe default for publishing.',
      parameters: schema(
        {
          platform: ['string', 'Platform id, lowercase'],
          content: ['string', 'Post text exactly as it should be posted. For X threads separate tweets with a line containing only ---'],
          title: ['string', 'Title (Reddit / YouTube / blog)'],
          media: ['array', 'Workspace paths of images/videos to attach', { items: { type: 'string' } }],
        },
        ['platform', 'content'],
      ),
      async run(a, ctx) {
        const it = addToOutbox({ platform: str(a.platform).toLowerCase(), content: str(a.content), title: a.title ? str(a.title) : undefined, media: (a.media as string[]) ?? [], runId: ctx.runId, flowName: ctx.flowName });
        return `Queued in Outbox (${it.platform}) id=${it.id}`;
      },
    },
    {
      name: 'post_x',
      description: 'Publish a post on X. Pass several texts in "thread" to publish a thread. Max 280 chars each.',
      sideEffect: true,
      needs: ['X_API_KEY', 'X_API_SECRET', 'X_ACCESS_TOKEN', 'X_ACCESS_SECRET'],
      parameters: schema({ text: ['string', 'Post text (≤280 chars)'], thread: ['array', 'Optional: list of posts for a thread', { items: { type: 'string' } }] }),
      async run(a, ctx) {
        const parts = (a.thread as string[] | undefined)?.length ? (a.thread as string[]) : [str(a.text)];
        let prev: string | undefined;
        const ids: string[] = [];
        for (const p of parts) {
          prev = await xTweet(ctx, p.slice(0, 280), prev);
          ids.push(prev);
        }
        return `Posted on X: https://x.com/i/web/status/${ids[0]}${ids.length > 1 ? ` (+${ids.length - 1} replies)` : ''}`;
      },
    },
    {
      name: 'post_threads',
      description: 'Publish on Threads (text, optional public image URL, optional follow-up posts as a chain).',
      sideEffect: true,
      needs: ['THREADS_ACCESS_TOKEN'],
      parameters: schema({ text: ['string', 'Post text (≤500 chars)'], image_url: ['string', 'Public image URL (optional)'], chain: ['array', 'Follow-up replies', { items: { type: 'string' } }] }, ['text']),
      async run(a, ctx) {
        const first = await threadsPost(ctx, str(a.text).slice(0, 500), a.image_url ? str(a.image_url) : undefined);
        let prev = first;
        for (const t of (a.chain as string[]) ?? []) prev = await threadsPost(ctx, t.slice(0, 500), undefined, prev);
        return `Posted on Threads, id ${first}`;
      },
    },
    {
      name: 'post_instagram',
      description: 'Publish an image post or a Reel on Instagram. Media must be a PUBLIC URL (upload to a host first).',
      sideEffect: true,
      needs: ['INSTAGRAM_USER_ID', 'INSTAGRAM_ACCESS_TOKEN'],
      parameters: schema({ caption: ['string', 'Caption with hashtags'], image_url: ['string', 'Public JPG URL (for image posts)'], video_url: ['string', 'Public MP4 URL (for Reels)'] }, ['caption']),
      async run(a, ctx) {
        const ig = ctx.cred('INSTAGRAM_USER_ID');
        const token = ctx.cred('INSTAGRAM_ACCESS_TOKEN');
        const base = 'https://graph.facebook.com/v21.0';
        const q = new URLSearchParams({ caption: str(a.caption), access_token: token });
        if (a.video_url) {
          q.set('media_type', 'REELS');
          q.set('video_url', str(a.video_url));
        } else if (a.image_url) q.set('image_url', str(a.image_url));
        else throw new Error('Instagram needs image_url or video_url (public URL)');
        const c = await fetch(`${base}/${ig}/media?${q}`, { method: 'POST' });
        const cj = await c.json();
        if (!c.ok) throw new Error(`Instagram ${c.status}: ${JSON.stringify(cj).slice(0, 400)}`);
        for (let i = 0; i < 60; i++) {
          const s = await (await fetch(`${base}/${cj.id}?fields=status_code&access_token=${token}`)).json();
          if (s.status_code === 'FINISHED') break;
          if (s.status_code === 'ERROR') throw new Error('Instagram could not process the media');
          await new Promise((r) => setTimeout(r, 4000));
        }
        const p = await fetch(`${base}/${ig}/media_publish?${new URLSearchParams({ creation_id: cj.id, access_token: token })}`, { method: 'POST' });
        const pj = await p.json();
        if (!p.ok) throw new Error(`Instagram publish ${p.status}: ${JSON.stringify(pj).slice(0, 400)}`);
        return `Published on Instagram, media id ${pj.id}`;
      },
    },
    {
      name: 'post_reddit',
      description: 'Submit a post to a subreddit (text post, or link post if url is given). Read the subreddit rules first.',
      sideEffect: true,
      needs: ['REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET', 'REDDIT_USERNAME', 'REDDIT_PASSWORD'],
      parameters: schema({ subreddit: ['string', 'Subreddit name without r/'], title: ['string', 'Title'], text: ['string', 'Body (markdown)'], url: ['string', 'Link (for link posts)'] }, ['subreddit', 'title']),
      async run(a, ctx) {
        const token = await redditToken(ctx);
        const form = new URLSearchParams({ sr: str(a.subreddit).replace(/^r\//, ''), title: str(a.title), api_type: 'json', kind: a.url ? 'link' : 'self' });
        if (a.url) form.set('url', str(a.url));
        else form.set('text', str(a.text));
        const r = await fetch('https://oauth.reddit.com/api/submit', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'user-agent': redditUA(ctx), 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString() });
        const j = await r.json();
        if (j.json?.errors?.length) throw new Error(`Reddit: ${JSON.stringify(j.json.errors)}`);
        return `Posted to Reddit: ${j.json?.data?.url ?? 'ok'}`;
      },
    },
    {
      name: 'post_bluesky',
      description: 'Publish a post on Bluesky (≤300 chars).',
      sideEffect: true,
      needs: ['BLUESKY_HANDLE', 'BLUESKY_APP_PASSWORD'],
      parameters: schema({ text: ['string', 'Post text'] }, ['text']),
      async run(a, ctx) {
        const s = await (await fetch('https://bsky.social/xrpc/com.atproto.server.createSession', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: ctx.cred('BLUESKY_HANDLE'), password: ctx.cred('BLUESKY_APP_PASSWORD') }) })).json();
        if (!s.accessJwt) throw new Error(`Bluesky login failed: ${JSON.stringify(s).slice(0, 200)}`);
        const r = await fetch('https://bsky.social/xrpc/com.atproto.repo.createRecord', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${s.accessJwt}` },
          body: JSON.stringify({ repo: s.did, collection: 'app.bsky.feed.post', record: { $type: 'app.bsky.feed.post', text: str(a.text).slice(0, 300), createdAt: new Date().toISOString() } }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(`Bluesky ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
        return `Posted on Bluesky: ${j.uri}`;
      },
    },
    {
      name: 'reddit_search',
      description: 'Search Reddit posts (all of Reddit or one subreddit). Great for finding pain points, questions and trends in a niche.',
      parameters: schema({ query: ['string', 'Search terms'], subreddit: ['string', 'Limit to subreddit (optional)'], sort: ['string', 'relevance, new, top, comments'], time: ['string', 'hour, day, week, month, year, all'], limit: ['number', 'Max results (default 15)'] }, ['query']),
      async run(a, ctx) {
        const sub = str(a.subreddit).replace(/^r\//, '');
        const q = new URLSearchParams({ q: str(a.query), sort: str(a.sort, 'relevance'), t: str(a.time, 'month'), limit: String(num(a.limit, 15)) });
        if (sub) q.set('restrict_sr', '1');
        return redditGet(ctx, `${sub ? `/r/${sub}` : ''}/search.json?${q}`);
      },
    },
    {
      name: 'reddit_top',
      description: 'Top or hot posts of a subreddit right now. Use to learn what resonates in a community.',
      parameters: schema({ subreddit: ['string', 'Subreddit without r/'], listing: ['string', 'hot or top (default hot)'], time: ['string', 'For top: day, week, month'], limit: ['number', 'Max results (default 15)'] }, ['subreddit']),
      async run(a, ctx) {
        const listing = str(a.listing, 'hot');
        return redditGet(ctx, `/r/${str(a.subreddit).replace(/^r\//, '')}/${listing}.json?limit=${num(a.limit, 15)}&t=${str(a.time, 'day')}`);
      },
    },
  ],
};
