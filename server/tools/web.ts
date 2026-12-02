import { type Plugin, schema, str, num } from './types.ts';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36';

export function htmlToText(html: string) {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

async function ddgSearch(q: string, n: number) {
  const res = await fetch('https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html', 'accept-language': 'en-US,en;q=0.9' },
    body: new URLSearchParams({ q }).toString(),
  });
  const html = await res.text();
  const out: { title: string; url: string; snippet: string }[] = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && out.length < n) {
    let url = m[1];
    const u = url.match(/uddg=([^&]+)/);
    if (u) url = decodeURIComponent(u[1]);
    out.push({ title: htmlToText(m[2]), url, snippet: htmlToText(m[3]) });
  }
  if (!out.length) throw new Error('No results (DuckDuckGo may be rate limiting). Add a Tavily or Brave key in Tools → Web for reliable search.');
  return out;
}

export const webPlugin: Plugin = {
  id: 'web',
  name: 'Web',
  icon: 'globe',
  description: 'Search the web, read pages, pull trending topics, call APIs.',
  credentials: [
    { key: 'TAVILY_API_KEY', label: 'Tavily API key (optional, best search)', secret: true, help: 'tavily.com — free tier available' },
    { key: 'BRAVE_API_KEY', label: 'Brave Search API key (optional)', secret: true },
  ],
  tools: [
    {
      name: 'web_search',
      description: 'Search the web. Returns titles, URLs and snippets. Use for research, news, competitors, trends.',
      parameters: schema({ query: ['string', 'Search query'], max_results: ['number', 'How many results (default 6)'] }, ['query']),
      async run(a, ctx) {
        const q = str(a.query);
        const n = num(a.max_results, 6);
        const tavily = ctx.cred('TAVILY_API_KEY');
        if (tavily) {
          const r = await fetch('https://api.tavily.com/search', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${tavily}` },
            body: JSON.stringify({ query: q, max_results: n, include_answer: true }),
          });
          if (r.ok) {
            const j = await r.json();
            return { answer: j.answer, results: (j.results ?? []).map((x: { title: string; url: string; content: string }) => ({ title: x.title, url: x.url, snippet: x.content })) };
          }
        }
        const brave = ctx.cred('BRAVE_API_KEY');
        if (brave) {
          const r = await fetch(`https://api.search.brave.com/res/v1/web/search?count=${n}&q=${encodeURIComponent(q)}`, { headers: { 'X-Subscription-Token': brave, accept: 'application/json' } });
          if (r.ok) {
            const j = await r.json();
            return (j.web?.results ?? []).map((x: { title: string; url: string; description: string }) => ({ title: x.title, url: x.url, snippet: htmlToText(x.description ?? '') }));
          }
        }
        return ddgSearch(q, n);
      },
    },
    {
      name: 'fetch_url',
      description: 'Download a web page and return its readable text (max ~15k chars).',
      parameters: schema({ url: ['string', 'Full URL'] }, ['url']),
      async run(a, ctx) {
        const r = await fetch(str(a.url), { headers: { 'user-agent': UA }, signal: ctx.signal, redirect: 'follow' });
        const ct = r.headers.get('content-type') ?? '';
        const body = await r.text();
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        if (ct.includes('json')) return body.slice(0, 15000);
        const title = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? '';
        return `# ${htmlToText(title)}\n\n${htmlToText(body).slice(0, 15000)}`;
      },
    },
    {
      name: 'hackernews_top',
      description: 'Current Hacker News front page stories (title, points, comments, url). Good for tech trend scouting.',
      parameters: schema({ limit: ['number', 'Max stories (default 20)'] }),
      async run(a) {
        const r = await fetch('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=' + num(a.limit, 20));
        const j = await r.json();
        return (j.hits ?? []).map((h: { title: string; url: string; points: number; num_comments: number; objectID: string }) => ({
          title: h.title,
          url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
          points: h.points,
          comments: h.num_comments,
        }));
      },
    },
    {
      name: 'http_get',
      description: 'GET any URL (JSON APIs, RSS feeds). Returns the raw body (max 20k chars).',
      parameters: schema({ url: ['string', 'URL'], headers: ['object', 'Optional headers'] }, ['url']),
      async run(a, ctx) {
        const r = await fetch(str(a.url), { headers: { 'user-agent': UA, ...((a.headers as Record<string, string>) ?? {}) }, signal: ctx.signal });
        return `HTTP ${r.status}\n${(await r.text()).slice(0, 20000)}`;
      },
    },
    {
      name: 'http_request',
      description: 'Send an HTTP request with any method/body (webhooks, Zapier, Make, Postiz, your own APIs).',
      sideEffect: true,
      parameters: schema(
        { url: ['string', 'URL'], method: ['string', 'GET, POST, PUT, PATCH or DELETE'], headers: ['object', 'Headers'], body: ['string', 'Request body (JSON text or plain)'] },
        ['url'],
      ),
      async run(a, ctx) {
        const method = str(a.method, 'POST').toUpperCase();
        const body = a.body === undefined ? undefined : typeof a.body === 'string' ? a.body : JSON.stringify(a.body);
        const headers: Record<string, string> = { ...((a.headers as Record<string, string>) ?? {}) };
        if (body && !Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['content-type'] = 'application/json';
        const r = await fetch(str(a.url), { method, headers, body: method === 'GET' ? undefined : body, signal: ctx.signal });
        return `HTTP ${r.status}\n${(await r.text()).slice(0, 10000)}`;
      },
    },
  ],
};
