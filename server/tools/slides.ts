import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DATA_DIR, getSettings, wsPath, wsRel } from '../store.ts';
import { autoPack, fontFaces, motif, motifCss, type Pack, packById, packCss, PACKS, type Theme } from './slide-packs.ts';
import { type Plugin, schema, str } from './types.ts';

// Carousel slides built from a short JSON plan: the agent picks a layout and writes the words, this file does the
// design. Graphics come from Phosphor icons, SVG and CSS, so nothing here costs money. PNGs come from headless Chrome.

const W = 1080;
const H = 1350;

/** The pack to use: a fixed one from Settings wins, then the agent's choice, then a guess from the topic. */
function resolvePack(choice: unknown, text: string): Pack {
  const fixed = getSettings().carouselPack;
  if (fixed && fixed !== 'auto' && packById(fixed)) return packById(fixed)!;
  return packById(choice) ?? autoPack(text);
}

// ---------- Icons ----------
let icons: Record<string, unknown> | null = null;
let iconByLower = new Map<string, string>();
async function loadIcons() {
  if (icons) return;
  icons = (await import('@phosphor-icons/react/dist/ssr')) as Record<string, unknown>;
  iconByLower = new Map(Object.keys(icons).filter((k) => /^[A-Z]/.test(k) && !k.endsWith('Icon') && !/^(SSRBase|IconBase|IconContext)$/.test(k)).map((k) => [k.toLowerCase(), k]));
}

// Words models reach for that are not Phosphor names.
const ALIAS: Record<string, string> = {
  bitcoin: 'CurrencyBtc', btc: 'CurrencyBtc', crypto: 'CurrencyBtc', ethereum: 'CurrencyEth', rupee: 'CurrencyInr', inr: 'CurrencyInr', dollar: 'CurrencyDollar',
  money: 'Money', cash: 'Money', note: 'Money', notes: 'Money', gold: 'Coins', coin: 'Coin', grain: 'Grains', wheat: 'Grains', receipt: 'Receipt', paper: 'Scroll',
  government: 'Bank', bank: 'Bank', law: 'Scales', legal: 'Scales', court: 'Gavel', rbi: 'Bank', india: 'MapPin', world: 'GlobeHemisphereEast', globe: 'GlobeHemisphereEast',
  computer: 'Desktop', laptop: 'Laptop', server: 'HardDrives', cpu: 'Cpu', chip: 'Cpu', mining: 'Pickaxe', miner: 'Pickaxe', network: 'Graph', blockchain: 'Cube',
  lock: 'LockKey', security: 'ShieldCheck', hacker: 'ShieldWarning', hack: 'ShieldWarning', risk: 'Warning', warning: 'Warning', danger: 'WarningOctagon',
  idea: 'Lightbulb', tip: 'Lightbulb', time: 'Clock', clock: 'Clock', date: 'CalendarBlank', calendar: 'CalendarBlank', document: 'FileText', file: 'FileText',
  person: 'User', user: 'User', people: 'Users', users: 'Users', anonymous: 'Detective', unknown: 'Detective', question: 'Question', chart: 'ChartLineUp',
  growth: 'TrendUp', up: 'TrendUp', down: 'TrendDown', inflation: 'TrendUp', price: 'Tag', prices: 'Tag', volatile: 'Pulse', volatility: 'Pulse',
  check: 'CheckCircle', yes: 'CheckCircle', no: 'XCircle', cross: 'XCircle', save: 'BookmarkSimple', bookmark: 'BookmarkSimple', share: 'ShareFat',
  follow: 'UserPlus', comment: 'ChatCircleDots', chat: 'ChatCircleDots', ai: 'Brain', brain: 'Brain', robot: 'Robot', code: 'Code', terminal: 'TerminalWindow',
  fire: 'Fire', rocket: 'Rocket', star: 'Star', heart: 'Heart', eye: 'Eye', search: 'MagnifyingGlass', key: 'Key', wallet: 'Wallet', shop: 'Storefront',
  potato: 'Plant', food: 'ForkKnife', factory: 'Factory', home: 'House', phone: 'DeviceMobile', video: 'VideoCamera', play: 'PlayCircle', link: 'Link',
};

/** Phosphor key for a name like "CurrencyBtc", "currency-btc" or "bitcoin", or null. */
function iconKey(name: string): string | null {
  const k = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!k) return null;
  return ALIAS[k] ?? iconByLower.get(k) ?? iconByLower.get(k.replace(/icon$/, '')) ?? null;
}

// ---------- Plan ----------
type Text = string;
interface Slide {
  layout?: string;
  kicker?: Text; title?: Text; subtitle?: Text; text?: Text; icon?: string; icons?: string[]; image?: string;
  value?: Text; label?: Text;
  items?: { icon?: string; title?: Text; text?: Text }[];
  steps?: { icon?: string; label?: Text; text?: Text }[];
  events?: { date?: Text; title?: Text; text?: Text; icon?: string }[];
  left?: { label?: Text; icon?: string; points?: Text[] }; right?: { label?: Text; icon?: string; points?: Text[] }; verdict?: Text;
  bars?: { label?: Text; value?: number; display?: Text }[]; highlight?: number; unit?: Text; note?: Text;
  quote?: Text; by?: Text;
  keyword?: Text; actions?: { icon?: string; label?: Text }[];
}
const LAYOUTS = ['cover', 'stat', 'points', 'flow', 'timeline', 'compare', 'chart', 'quote', 'statement', 'cta'];

const esc = (s: unknown) => str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Escape, then *word* becomes the serif-italic keyword. */
const rich = (s: unknown) => esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>').replace(/\n/g, '<br>');
const plain = (s: unknown) => str(s).replace(/\*/g, '');

// Hinglish markers: a slide plan in Hinglish is sent back so the agent rewrites it in English.
const HINGLISH = /\b(hai|hain|kya|nahi|nahin|aur|mein|matlab|paisa|kyun|kaise|toh|bhi|sirf|wala|waala|karo|samjho|dekho|kitna|kaun|jab|tab|agar|lekin|hota|hoti)\b/gi;

function headSize(s: unknown) {
  const n = plain(s).length;
  return n <= 18 ? 118 : n <= 32 ? 100 : n <= 50 ? 86 : n <= 70 ? 74 : 64;
}

// ---------- Render ----------
function renderDeck(plan: Slide[], pack: Pack, theme: Theme, opts: { handle?: string; topic?: string }, warn: (m: string) => void) {
  const N = plan.length;
  const ic = (name: string | undefined, fallback = 'Sparkle', weight: string = pack.iconWeight) => {
    let key = name ? iconKey(name) : null;
    if (name && !key) warn(`Unknown icon "${name}", used ${fallback}`);
    key ??= fallback;
    return renderToStaticMarkup(createElement(icons![key] as ComponentType<Record<string, unknown>>, { size: 96, color: 'currentColor', weight }));
  };

  const kicker = (s: Slide) => (s.kicker ? `<div class="kicker"><i></i>${esc(s.kicker)}</div>` : '');
  const title = (t: unknown, tag = 'h2') => (t ? `<${tag} style="--h:${headSize(t)}px">${rich(t)}</${tag}>` : '');
  const sub = (t: unknown) => (t ? `<p class="sub">${rich(t)}</p>` : '');
  const orb = (name: string | undefined, size: number, sats: string[] = []) => {
    const pos = [[-0.62, -0.38], [0.66, -0.12], [-0.5, 0.56]];
    return `<div class="orb" style="--o:${size}px"><div class="orb-glow"></div><div class="orb-ring r1"></div><div class="orb-ring r2"></div><div class="orb-core glass">${ic(name)}</div>${sats
      .slice(0, 3)
      .map((n, i) => `<div class="sat glass" style="left:calc(50% + ${pos[i][0] * size}px);top:calc(50% + ${pos[i][1] * size}px)">${ic(n)}</div>`)
      .join('')}</div>`;
  };
  const image = (p?: string) => {
    if (!p) return '';
    try {
      const abs = wsPath(p);
      const ext = path.extname(abs).slice(1).toLowerCase().replace('jpg', 'jpeg');
      return `data:image/${ext};base64,${fs.readFileSync(abs).toString('base64')}`;
    } catch {
      warn(`Image not found: ${p}`);
      return '';
    }
  };

  const body = (s: Slide, i: number): { cls: string; html: string; mark?: string } => {
    const L = LAYOUTS.includes(str(s.layout)) ? str(s.layout) : 'statement';
    if (s.layout && L !== s.layout) warn(`Slide ${i + 1}: unknown layout "${s.layout}", used statement`);
    switch (L) {
      case 'cover': {
        const img = image(s.image);
        const hero = img
          ? `<div class="photo glass"><img src="${img}"><div class="photo-fade"></div><div class="photo-chip glass">${ic(s.icon)}</div></div>`
          : orb(s.icon, 300, s.icons ?? []);
        return { cls: 'cover', mark: s.icon, html: `<div class="hero">${hero}</div>${kicker(s)}${title(s.title, 'h1')}${sub(s.subtitle ?? s.text)}` };
      }
      case 'stat': {
        const v = plain(s.value);
        const vs = v.length <= 4 ? 290 : v.length <= 7 ? 210 : 150;
        return {
          cls: 'stat', mark: s.icon,
          html: `${kicker(s)}${title(s.title)}<div class="statcard glass"><div class="statglow"></div><div class="statrow"><div class="tile">${ic(s.icon)}</div><div class="label">${rich(s.label)}</div></div><div class="value" style="--v:${vs}px">${esc(v)}</div>${sub(s.text)}</div>`,
        };
      }
      case 'points': {
        const items = (s.items ?? []).slice(0, 4);
        if ((s.items ?? []).length > 4) warn(`Slide ${i + 1}: points shows at most 4 items`);
        return {
          cls: 'points',
          html: `${kicker(s)}${title(s.title)}<div class="pts n${items.length}">${items
            .map((it, k) => `<div class="pt glass"><span class="idx">0${k + 1}</span><div class="tile">${ic(it.icon)}</div><div><h3>${rich(it.title)}</h3>${it.text ? `<p>${rich(it.text)}</p>` : ''}</div></div>`)
            .join('')}</div>`,
        };
      }
      case 'flow': {
        const steps = (s.steps ?? []).slice(0, 5);
        if (steps.length >= 5) {
          return { cls: 'timeline', html: `${kicker(s)}${title(s.title)}${timeline(steps.map((st, k) => ({ date: `Step ${k + 1}`, title: st.label, text: st.text, icon: st.icon })))}${sub(s.text)}` };
        }
        const arrow = ic('ArrowRight', 'ArrowRight', 'bold');
        return {
          cls: 'flowslide',
          html: `${kicker(s)}${title(s.title)}<div class="flow n${steps.length}">${steps
            .map((st, k) => `${k ? `<div class="arr">${arrow}</div>` : ''}<div class="node${k === steps.length - 1 ? ' last' : ''}"><div class="ring glass">${ic(st.icon)}</div><b>${rich(st.label)}</b>${st.text ? `<p>${rich(st.text)}</p>` : ''}</div>`)
            .join('')}</div>${s.text ? `<div class="callout glass"><div class="tile sm">${ic('Lightbulb')}</div><p>${rich(s.text)}</p></div>` : ''}`,
        };
      }
      case 'timeline':
        return { cls: 'timeline', html: `${kicker(s)}${title(s.title)}${timeline((s.events ?? []).slice(0, 5))}${sub(s.text)}` };
      case 'compare': {
        const side = (x: Slide['left'], cls: string, mark: string) =>
          `<div class="side ${cls} glass"><div class="sh"><div class="tile">${ic(x?.icon)}</div><b>${rich(x?.label)}</b></div><ul>${(x?.points ?? [])
            .slice(0, 4)
            .map((p) => `<li>${ic(mark, mark, 'fill')}<span>${rich(p)}</span></li>`)
            .join('')}</ul></div>`;
        return {
          cls: 'compare',
          html: `${kicker(s)}${title(s.title)}<div class="cmp">${side(s.left, 'l', 'XCircle')}<div class="vs">vs</div>${side(s.right, 'r', 'CheckCircle')}</div>${s.verdict ? `<div class="callout glass"><div class="tile sm">${ic('Lightbulb')}</div><p>${rich(s.verdict)}</p></div>` : ''}`,
        };
      }
      case 'chart': {
        const bars = (s.bars ?? []).slice(0, 6);
        const max = Math.max(...bars.map((b) => Number(b.value) || 0), 1);
        return {
          cls: 'chartslide',
          html: `${kicker(s)}${title(s.title)}<div class="chart glass">${bars
            .map((b, k) => {
              const pct = Math.max(4, ((Number(b.value) || 0) / max) * 100);
              const shown = b.display ?? `${b.value ?? ''}${s.unit ?? ''}`;
              return `<div class="bar${k === s.highlight ? ' hl' : ''}"><div class="bl"><span>${rich(b.label)}</span><b>${esc(shown)}</b></div><div class="track"><i style="width:${pct.toFixed(1)}%"></i></div></div>`;
            })
            .join('')}${s.note ? `<p class="note">${rich(s.note)}</p>` : ''}</div>${sub(s.text)}`,
        };
      }
      case 'quote': {
        const n = plain(s.quote).length;
        return { cls: 'quote', html: `${kicker(s)}<div class="qm">&ldquo;</div><blockquote style="--h:${n <= 60 ? 96 : n <= 110 ? 78 : 64}px">${rich(s.quote)}</blockquote>${s.by ? `<div class="by"><span></span>${esc(s.by)}</div>` : ''}` };
      }
      case 'cta': {
        const actions = s.actions?.length ? s.actions.slice(0, 3) : s.keyword ? [] : [{ icon: 'BookmarkSimple', label: 'Save this for later' }];
        return {
          cls: 'cta', mark: s.icon ?? 'BookmarkSimple',
          html: `<div class="hero sm">${orb(s.icon ?? (s.keyword ? 'ChatCircleDots' : 'BookmarkSimple'), 220)}</div>${kicker(s)}${title(s.title)}${sub(s.text)}${
            s.keyword ? `<div class="kw glass">${ic('ChatCircleDots')}<span>Comment</span><b>${esc(s.keyword)}</b></div>` : ''
          }${actions.length ? `<div class="acts">${actions.map((a) => `<div class="act glass">${ic(a.icon)}<span>${rich(a.label)}</span></div>`).join('')}</div>` : ''}`,
        };
      }
      default:
        return { cls: 'statement', mark: s.icon, html: `<div class="hero sm">${orb(s.icon, 240, s.icons ?? [])}</div>${kicker(s)}${title(s.title)}${sub(s.text ?? s.subtitle)}` };
    }
  };

  function timeline(events: NonNullable<Slide['events']>) {
    return `<div class="tl">${events
      .map((e, k) => `<div class="ev${k === events.length - 1 ? ' last' : ''}">${e.icon ? `<div class="dot ico glass">${ic(e.icon)}</div>` : '<div class="dot"></div>'}<div class="date">${esc(e.date)}</div><h3>${rich(e.title)}</h3>${e.text ? `<p>${rich(e.text)}</p>` : ''}</div>`)
      .join('')}</div>`;
  }

  const brand = opts.handle || opts.topic || '';
  const swipe = ic('ArrowRight', 'ArrowRight', 'bold');
  const slides = plan.map((s, i) => {
    const b = body(s, i);
    // The motif is drawn on one long canvas, so it carries on from one slide into the next.
    const bg = `<div class="bg">${motif({ ...pack, theme }, i, N, W, H)}${b.mark ? `<div class="mark">${ic(b.mark)}</div>` : ''}<div class="grain"></div></div>`;
    const last = i === N - 1;
    return `<section class="slide ${b.cls}">${bg}<header class="head">${brand ? `<div class="brand"><i></i>${esc(brand)}</div>` : '<div></div>'}<div class="count">${String(i + 1).padStart(2, '0')} / ${String(N).padStart(2, '0')}</div></header><div class="content">${b.html}</div><footer class="foot"><div class="prog"><b style="width:${(((i + 1) / N) * 100).toFixed(1)}%"></b></div>${
      last ? '' : `<div class="swipe${i === 0 ? ' first' : ''}">${i === 0 ? 'Swipe' : ''}${swipe}</div>`
    }</footer></section>`;
  });

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(opts.topic || 'Carousel')}</title><style>${fontFaces(pack.fonts)}${css(theme)}${motifCss({ ...pack, theme })}${packCss({ ...pack, theme })}</style></head><body class="p-${pack.id}"><main class="deck">${slides.join('\n')}</main><script>${FIT}</script></body></html>`;
}

// Shrinks a slide's type until its content fits, then shows one slide (?only=N, for screenshots) or all of them.
const FIT = `
document.fonts.ready.then(() => {
  for (const s of document.querySelectorAll('.slide')) {
    const c = s.querySelector('.content');
    let v = 1;
    for (let i = 0; i < 24 && (c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1); i++) { v -= 0.03; s.style.setProperty('--s', v.toFixed(2)); }
  }
  const only = new URLSearchParams(location.search).get('only');
  if (only) { document.body.classList.add('only'); document.querySelectorAll('.slide')[Number(only) - 1]?.classList.add('on'); }
  document.body.dataset.ready = '1';
});`;

function css(t: Theme) {
  const noise = `url("data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='240' height='240'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>")}")`;
  const mix = (c: string, p: number) => `color-mix(in srgb,${c} ${p}%,transparent)`;
  return `
:root{--bg:${t.bg};--bg2:${t.bg2};--fg:${t.fg};--muted:${t.muted};--accent:${t.accent};--accent2:${t.accent2};--num:${t.num};--key:${t.key};--danger:${t.danger};
--line:${mix(t.fg, 5)};--line2:${mix(t.fg, 13)};--glass:${mix(t.fg, t.light ? 4 : 4)};--glass2:${mix(t.fg, t.light ? 7 : 9)}}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#0a0a0f}
body{font-family:Inter,system-ui,sans-serif;color:var(--fg);-webkit-font-smoothing:antialiased;text-rendering:geometricPrecision}
.deck{display:flex;flex-wrap:wrap;justify-content:center;gap:40px;padding:40px}
body:not(.only) .slide{zoom:.42}
body.only .deck{padding:0;gap:0;display:block}
body.only .slide:not(.on){display:none}
svg{display:block;width:100%;height:100%}
.slide{--s:1;position:relative;width:${W}px;height:${H}px;overflow:hidden;flex:none;background:radial-gradient(120% 80% at 50% 0%,var(--bg2),var(--bg) 70%)}
.bg{position:absolute;inset:0;z-index:0;pointer-events:none}
.blob{position:absolute;border-radius:50%;filter:blur(150px);opacity:${t.light ? 0.22 : 0.42}}
.grid{position:absolute;inset:0;background-image:linear-gradient(var(--line) 1px,transparent 1px),linear-gradient(90deg,var(--line) 1px,transparent 1px);background-size:72px 72px;-webkit-mask-image:radial-gradient(ellipse 75% 65% at 50% 45%,#000 25%,transparent 100%)}
.wave{position:absolute;inset:0;width:${W}px;height:${H}px}
.mark{position:absolute;right:-170px;bottom:90px;width:760px;height:760px;opacity:${t.light ? 0.06 : 0.05};transform:rotate(-12deg);color:var(--fg)}
.grain{position:absolute;inset:0;background-image:${noise};opacity:${t.light ? 0.1 : 0.07};mix-blend-mode:overlay}
.head{position:absolute;top:64px;left:84px;right:84px;display:flex;justify-content:space-between;align-items:center;z-index:2;font-family:'Geist Mono';font-size:25px;color:var(--muted);letter-spacing:.04em}
.brand{display:flex;align-items:center;gap:14px;padding:12px 24px;border:1px solid var(--line2);border-radius:999px;background:var(--glass);color:var(--fg)}
.brand i,.kicker i{width:12px;height:12px;border-radius:50%;background:linear-gradient(135deg,var(--accent),var(--accent2));box-shadow:0 0 16px var(--accent2);flex:none}
.content{position:absolute;top:170px;bottom:168px;left:84px;right:84px;display:flex;flex-direction:column;justify-content:center;gap:calc(38px*var(--s));z-index:2}
.content>*{flex-shrink:0}
.foot{position:absolute;left:84px;right:84px;bottom:72px;display:flex;align-items:center;gap:26px;z-index:2;font-family:'Geist Mono';font-size:25px;color:var(--fg)}
.prog{flex:1;height:6px;border-radius:6px;background:var(--line2);overflow:hidden}
.prog b{display:block;height:100%;border-radius:6px;background:linear-gradient(90deg,var(--accent),var(--accent2),var(--num))}
.swipe{display:flex;align-items:center;gap:12px;letter-spacing:.08em;text-transform:uppercase}
.swipe svg{width:30px;height:30px}
.swipe.first{padding:14px 22px 14px 28px;border-radius:999px;background:linear-gradient(135deg,var(--accent),var(--accent2));color:#fff;box-shadow:0 10px 40px -8px var(--accent2)}
.glass{background:linear-gradient(160deg,var(--glass2),var(--glass));border:1px solid var(--line2);border-radius:36px;box-shadow:0 30px 80px -30px rgba(0,0,0,${t.light ? 0.18 : 0.65}),inset 0 1px 0 ${mix(t.fg, 10)};backdrop-filter:blur(10px)}
.kicker{align-self:flex-start;display:inline-flex;align-items:center;gap:14px;font-family:'Geist Mono';font-weight:500;font-size:calc(25px*var(--s));letter-spacing:.14em;text-transform:uppercase;color:var(--num);padding:12px 22px;border-radius:999px;background:${mix(t.num, 10)};border:1px solid ${mix(t.num, 32)}}
h1,h2{font-weight:800;letter-spacing:-.035em;line-height:1.02;font-size:calc(var(--h)*var(--s));text-wrap:balance}
h1{line-height:.98}
.sub{font-size:calc(37px*var(--s));line-height:1.32;color:var(--muted);font-weight:500;text-wrap:pretty;max-width:880px}
.sub em,p em{font-size:1.18em}
.tile{flex:none;width:calc(104px*var(--s));height:calc(104px*var(--s));border-radius:calc(28px*var(--s));display:grid;place-items:center;color:var(--fg);background:linear-gradient(140deg,${mix(t.accent, 40)},${mix(t.accent2, 28)});border:1px solid var(--line2);box-shadow:0 12px 40px -12px var(--accent2)}
.tile svg{width:58%;height:58%}
.tile.sm{width:calc(76px*var(--s));height:calc(76px*var(--s));border-radius:22px}
/* orb hero */
.hero{display:flex;justify-content:center;align-items:center;padding:calc(30px*var(--s)) 0 calc(10px*var(--s))}
.orb{position:relative;width:calc(var(--o)*var(--s));height:calc(var(--o)*var(--s));margin:calc(var(--o)*.12*var(--s))}
.orb-glow{position:absolute;inset:-45%;border-radius:50%;background:radial-gradient(circle,${mix(t.accent2, 60)},${mix(t.accent, 25)} 40%,transparent 68%);filter:blur(20px)}
.orb-ring{position:absolute;border-radius:50%;border:1px solid var(--line2)}
.orb-ring.r1{inset:-14%;border-style:dashed}
.orb-ring.r2{inset:-32%;opacity:.6}
.orb-core{position:absolute;inset:0;border-radius:50%;display:grid;place-items:center;color:var(--key);background:radial-gradient(circle at 30% 25%,${mix(t.fg, 18)},${mix(t.bg2, 85)} 70%);box-shadow:0 0 0 1px var(--line2),0 0 90px ${mix(t.accent2, 55)},inset 0 0 60px ${mix(t.accent, 30)}}
.orb-core svg{width:52%;height:52%;filter:drop-shadow(0 0 24px ${mix(t.key, 55)})}
.sat{position:absolute;width:calc(118px*var(--s));height:calc(118px*var(--s));border-radius:30px;transform:translate(-50%,-50%);display:grid;place-items:center;color:var(--num)}
.sat svg{width:52%;height:52%}
.cover .hero{flex:1;min-height:0}
.cover .content{justify-content:flex-end}
.hero.sm{justify-content:flex-start;padding-left:calc(40px*var(--s))}
/* photo cover */
.photo{position:relative;width:100%;height:calc(560px*var(--s));overflow:hidden;padding:0}
.photo img{width:100%;height:100%;object-fit:cover;display:block}
.photo-fade{position:absolute;inset:0;background:linear-gradient(180deg,transparent 40%,${mix(t.bg, 85)})}
.photo-chip{position:absolute;right:28px;bottom:28px;width:120px;height:120px;border-radius:30px;display:grid;place-items:center;color:var(--key)}
.photo-chip svg{width:55%;height:55%}
/* stat */
.statcard{position:relative;overflow:hidden;padding:calc(48px*var(--s)) calc(52px*var(--s));display:flex;flex-direction:column;gap:calc(18px*var(--s))}
.statglow{position:absolute;right:-160px;top:-160px;width:520px;height:520px;border-radius:50%;background:radial-gradient(circle,${mix(t.num, 35)},transparent 65%)}
.statrow{display:flex;align-items:center;gap:26px;position:relative}
.label{font-size:calc(40px*var(--s));font-weight:800;letter-spacing:-.02em;line-height:1.1}
.value{position:relative;font-family:Inter;font-weight:800;font-size:calc(var(--v)*var(--s));letter-spacing:-.055em;line-height:.95;background:linear-gradient(110deg,var(--num),var(--accent) 55%,var(--accent2));-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 40px ${mix(t.num, 35)})}
/* points */
.pts{display:flex;flex-direction:column;gap:calc(22px*var(--s))}
.pt{position:relative;display:flex;gap:calc(32px*var(--s));align-items:center;padding:calc(32px*var(--s)) calc(38px*var(--s))}
.pt h3{font-size:calc(40px*var(--s));font-weight:800;letter-spacing:-.02em;line-height:1.12}
.pt p{font-size:calc(30px*var(--s));color:var(--muted);line-height:1.34;margin-top:calc(8px*var(--s))}
.idx{position:absolute;top:22px;right:28px;font-family:'Geist Mono';font-size:22px;color:var(--muted);opacity:.7}
.pts.n4{display:grid;grid-template-columns:1fr 1fr}
.pts.n4 .pt{flex-direction:column;align-items:flex-start;padding:calc(36px*var(--s))}
/* flow */
.flow{display:flex;align-items:flex-start;justify-content:space-between;padding:calc(20px*var(--s)) 0}
.node{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;text-align:center;gap:calc(18px*var(--s))}
.ring{width:calc(168px*var(--s));height:calc(168px*var(--s));border-radius:50%;display:grid;place-items:center;color:var(--num)}
.n4 .ring{width:calc(150px*var(--s));height:calc(150px*var(--s))}
.ring svg{width:48%;height:48%}
.node.last .ring{color:var(--key);box-shadow:0 0 0 2px var(--key),0 0 70px ${mix(t.key, 45)}}
.node b{font-size:calc(34px*var(--s));font-weight:800;letter-spacing:-.02em;line-height:1.12}
.node p{font-size:calc(25px*var(--s));color:var(--muted);line-height:1.32}
.arr{flex:none;width:calc(40px*var(--s));height:calc(40px*var(--s));margin-top:calc(64px*var(--s));color:var(--muted)}
.n4 .arr{margin-top:calc(55px*var(--s))}
.callout{display:flex;align-items:center;gap:calc(28px*var(--s));padding:calc(28px*var(--s)) calc(34px*var(--s))}
.callout p{font-size:calc(31px*var(--s));line-height:1.32}
/* timeline */
.tl{position:relative;padding-left:calc(84px*var(--s));display:flex;flex-direction:column;gap:calc(34px*var(--s))}
.tl::before{content:'';position:absolute;left:calc(19px*var(--s));top:12px;bottom:12px;width:3px;border-radius:3px;background:linear-gradient(var(--num),var(--accent2) 70%,transparent)}
.ev{position:relative}
.dot{position:absolute;left:calc(-84px*var(--s) + 7px);top:calc(4px*var(--s));width:calc(28px*var(--s));height:calc(28px*var(--s));border-radius:50%;background:var(--bg);border:4px solid var(--num);box-shadow:0 0 26px var(--num)}
.dot.ico{left:calc(-84px*var(--s) - 18px);top:calc(-6px*var(--s));width:calc(76px*var(--s));height:calc(76px*var(--s));border-radius:22px;border:1px solid var(--line2);display:grid;place-items:center;color:var(--num);box-shadow:0 0 30px ${mix(t.num, 30)};background:var(--bg2)}
.dot.ico svg{width:55%;height:55%}
.ev.last .dot{border-color:var(--key);box-shadow:0 0 26px var(--key)}
.ev.last .dot.ico{color:var(--key)}
.date{font-family:'Geist Mono';color:var(--num);font-size:calc(26px*var(--s));letter-spacing:.08em;text-transform:uppercase;margin-bottom:calc(6px*var(--s))}
.ev.last .date{color:var(--key)}
.ev h3{font-size:calc(40px*var(--s));font-weight:800;letter-spacing:-.02em;line-height:1.12}
.ev p{font-size:calc(29px*var(--s));color:var(--muted);line-height:1.34;margin-top:calc(6px*var(--s))}
/* compare */
.cmp{position:relative;display:grid;grid-template-columns:1fr 1fr;gap:calc(48px*var(--s))}
.side{padding:calc(36px*var(--s)) calc(32px*var(--s));display:flex;flex-direction:column;gap:calc(26px*var(--s))}
.side.r{border-color:${mix(t.num, 45)};box-shadow:0 0 90px -20px ${mix(t.num, 50)}}
.side.l .tile{background:var(--glass2);box-shadow:none}
.sh{display:flex;flex-direction:column;gap:calc(18px*var(--s))}
.sh b{font-size:calc(38px*var(--s));font-weight:800;letter-spacing:-.02em;line-height:1.1}
.side ul{display:flex;flex-direction:column;gap:calc(18px*var(--s))}
.side li{list-style:none;display:flex;gap:14px;font-size:calc(28px*var(--s));line-height:1.3}
.side li svg{flex:none;width:calc(34px*var(--s));height:calc(34px*var(--s));margin-top:2px}
.side.l li svg{color:var(--danger)}
.side.l li{color:var(--muted)}
.side.r li svg{color:var(--num)}
.vs{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:calc(78px*var(--s));height:calc(78px*var(--s));border-radius:50%;display:grid;place-items:center;background:var(--bg2);border:1px solid var(--line2);font-family:'Instrument Serif';font-style:italic;font-size:calc(46px*var(--s));color:var(--key);z-index:3;box-shadow:0 0 40px ${mix(t.key, 30)}}
/* chart */
.chart{padding:calc(44px*var(--s)) calc(46px*var(--s));display:flex;flex-direction:column;gap:calc(30px*var(--s))}
.bl{display:flex;justify-content:space-between;align-items:baseline;gap:20px;font-size:calc(30px*var(--s));margin-bottom:calc(12px*var(--s))}
.bl b{font-family:'Geist Mono';font-weight:600;color:var(--num);white-space:nowrap}
.track{height:calc(34px*var(--s));border-radius:12px;background:var(--glass2);overflow:hidden}
.track i{display:block;height:100%;border-radius:12px;background:linear-gradient(90deg,${mix(t.accent, 80)},var(--accent2))}
.bar.hl .track i{background:linear-gradient(90deg,var(--accent2),var(--key));box-shadow:0 0 30px ${mix(t.key, 60)}}
.bar.hl .bl b{color:var(--key)}
.note{font-family:'Geist Mono';font-size:calc(22px*var(--s));color:var(--muted)}
/* quote */
.qm{font-family:'Instrument Serif';font-size:calc(380px*var(--s));line-height:.7;height:calc(180px*var(--s));color:var(--accent2);text-shadow:0 0 70px var(--accent2)}
blockquote{font-family:'Instrument Serif';font-size:calc(var(--h)*var(--s));line-height:1.08;letter-spacing:-.01em;text-wrap:balance}
blockquote em{font-size:1em}
.by{display:flex;align-items:center;gap:20px;font-family:'Geist Mono';font-size:calc(26px*var(--s));color:var(--muted);letter-spacing:.06em;text-transform:uppercase}
.by span{width:60px;height:2px;background:var(--key)}
/* cta */
.kw{align-self:flex-start;display:flex;align-items:center;gap:22px;padding:calc(26px*var(--s)) calc(36px*var(--s));border-radius:999px;font-size:calc(34px*var(--s))}
.kw svg{width:calc(48px*var(--s));height:calc(48px*var(--s));color:var(--num)}
.kw b{font-family:'Geist Mono';color:var(--key);letter-spacing:.06em}
.acts{display:flex;flex-wrap:wrap;gap:calc(20px*var(--s))}
.act{display:flex;align-items:center;gap:18px;padding:calc(24px*var(--s)) calc(32px*var(--s));border-radius:999px;font-size:calc(32px*var(--s));font-weight:800;letter-spacing:-.01em}
.act svg{width:calc(44px*var(--s));height:calc(44px*var(--s));color:var(--key)}
`;
}

function slidesMd(plan: Slide[]) {
  const lines: string[] = [];
  plan.forEach((s, i) => {
    const parts = [s.kicker, s.title, s.subtitle, s.value && `${s.value} ${plain(s.label)}`, s.quote && `"${plain(s.quote)}"${s.by ? ` (${s.by})` : ''}`].filter(Boolean).map(plain);
    for (const it of s.items ?? []) parts.push(`- ${plain(it.title)}${it.text ? `: ${plain(it.text)}` : ''}`);
    for (const st of s.steps ?? []) parts.push(`- ${plain(st.label)}${st.text ? `: ${plain(st.text)}` : ''}`);
    for (const e of s.events ?? []) parts.push(`- ${plain(e.date)}: ${plain(e.title)}${e.text ? `. ${plain(e.text)}` : ''}`);
    if (s.left || s.right) for (const x of [s.left, s.right]) parts.push(`- ${plain(x?.label)}: ${(x?.points ?? []).map(plain).join('; ')}`);
    for (const b of s.bars ?? []) parts.push(`- ${plain(b.label)}: ${b.display ?? `${b.value}${s.unit ?? ''}`}`);
    for (const x of [s.text, s.verdict, s.note, s.keyword && `Comment ${s.keyword}`]) if (x) parts.push(plain(x));
    lines.push(`## Slide ${i + 1} (${s.layout ?? 'statement'})\n${parts.join('\n')}`);
  });
  return lines.join('\n\n') + '\n';
}

// ---------- PNG export ----------
function findBrowser() {
  const la = process.env.LOCALAPPDATA ?? '';
  return [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    la && path.join(la, 'Google/Chrome/Application/chrome.exe'),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].find((p) => p && fs.existsSync(p));
}

// Chrome locks its profile folder, so at most 4 run at once across all carousels, each with its own slot.
const freeSlots = [0, 1, 2, 3];
const waiting: ((slot: number) => void)[] = [];
const takeSlot = () => new Promise<number>((res) => (freeSlots.length ? res(freeSlots.shift()!) : waiting.push(res)));
const giveSlot = (slot: number) => (waiting.length ? waiting.shift()!(slot) : freeSlots.push(slot));

function screenshot(browser: string, url: string, png: string, profile: string, signal?: AbortSignal) {
  const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--mute-audio', `--user-data-dir=${profile}`, '--force-device-scale-factor=1', `--window-size=${W},${H}`, '--virtual-time-budget=8000', `--screenshot=${png}`, url];
  return new Promise<void>((resolve, reject) => {
    const c = spawn(browser, args, { signal, windowsHide: true });
    const t = setTimeout(() => c.kill(), 60_000);
    let err = '';
    c.stderr.on('data', (d) => (err += d));
    c.on('error', reject);
    c.on('close', () => {
      clearTimeout(t);
      fs.existsSync(png) ? resolve() : reject(new Error(`screenshot failed: ${err.slice(-300)}`));
    });
  });
}

export async function makeCarousel(a: { output_dir: string; slides: Slide[]; pack?: string; theme?: unknown; colors?: Partial<Theme>; handle?: string; topic?: string }, ctx: { signal?: AbortSignal; log(m: string): void }) {
  const plan = a.slides;
  if (!Array.isArray(plan) || !plan.length) throw new Error('slides must be a non-empty array');
  const all = JSON.stringify(plan);
  const hinglish = all.match(HINGLISH) ?? [];
  if (hinglish.length >= 3) throw new Error(`The slides must be in English only. Found Hinglish words: ${[...new Set(hinglish.map((w) => w.toLowerCase()))].join(', ')}. Rewrite every slide in English and call make_carousel again.`);
  await loadIcons();

  const warnings: string[] = [];
  const dir = wsPath(str(a.output_dir));
  fs.mkdirSync(dir, { recursive: true });
  const pack = resolvePack(a.pack ?? a.theme, `${a.topic ?? ''} ${all}`);
  const colors = a.colors && typeof a.colors === 'object' ? a.colors : a.theme && typeof a.theme === 'object' ? (a.theme as Partial<Theme>) : {};
  const theme = { ...pack.theme, ...colors };
  const html = renderDeck(plan, pack, theme, { handle: a.handle, topic: a.topic }, (m) => warnings.push(m));
  const htmlFile = path.join(dir, 'slides.html');
  fs.writeFileSync(htmlFile, html);
  fs.writeFileSync(path.join(dir, 'slides.md'), slidesMd(plan));
  fs.writeFileSync(path.join(dir, 'slides.json'), JSON.stringify({ pack: pack.id, colors: Object.keys(colors).length ? colors : undefined, handle: a.handle, topic: a.topic, slides: plan }, null, 2));

  const browser = findBrowser();
  const pngs: string[] = [];
  const failed: string[] = [];
  if (!browser) {
    warnings.push('No Chrome or Edge found, so only slides.html was made. Install Chrome or set CHROME_PATH to export PNGs.');
  } else {
    // Drop PNGs from an earlier, longer render of this carousel.
    for (const f of fs.readdirSync(dir)) if (/^slide-\d+\.png$/.test(f) && Number(f.match(/\d+/)![0]) > plan.length) fs.rmSync(path.join(dir, f));
    const base = pathToFileURL(htmlFile).href;
    await Promise.all(
      plan.map(async (_, i) => {
        const png = path.join(dir, `slide-${String(i + 1).padStart(2, '0')}.png`);
        fs.rmSync(png, { force: true });
        // Headless Chrome now and then exits without writing the image (more often with several at once): try again.
        for (let attempt = 1; attempt <= 3 && !pngs[i]; attempt++) {
          const slot = await takeSlot();
          try {
            await screenshot(browser, `${base}?only=${i + 1}`, png, path.join(DATA_DIR, 'chrome', `w${slot}`), ctx.signal);
            pngs[i] = wsRel(png);
          } catch (e) {
            if (ctx.signal?.aborted) throw e;
            if (attempt === 3) failed.push(`slide ${i + 1} (${(e as Error).message.slice(0, 120) || 'no error text'})`);
          } finally {
            giveSlot(slot);
          }
        }
      }),
    );
    if (failed.length) warnings.push(`Not rendered after 3 tries: ${failed.join(', ')}. Call make_carousel again with the same slides.`);
  }
  return [
    `Design pack: ${pack.name} (${pack.id})`,
    pngs.some(Boolean) ? `Rendered ${pngs.filter(Boolean).length} of ${plan.length} slides (1080x1350 PNG):\n${pngs.filter(Boolean).map((p) => `- ${p}`).join('\n')}` : '',
    `Preview: ${wsRel(htmlFile)}`,
    `Text: ${wsRel(path.join(dir, 'slides.md'))}  Plan: ${wsRel(path.join(dir, 'slides.json'))}`,
    warnings.length ? `Warnings:\n${warnings.map((w) => `- ${w}`).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export const slidesPlugin: Plugin = {
  id: 'slides',
  name: 'Carousel slides',
  icon: 'image',
  description: 'Design ready-to-post carousel slides (1080x1350 PNG) from a short plan, in one of several design packs (tech, finance, health, study, news, motivation): icons, charts, timelines and cards. Free, renders with your local Chrome or Edge.',
  credentials: [],
  tools: [
    {
      name: 'make_carousel',
      description: `Render a carousel as ready-to-post 1080x1350 PNG slides plus slides.html (preview), slides.md (text) and slides.json (the plan) in output_dir. You write the words and pick a layout per slide; the design is done for you. Text must be English. Wrap the one payoff word of a title in *asterisks* to highlight it.
Layouts and their fields (every layout also takes an optional kicker, a short uppercase label):
- cover: title, subtitle, icon, icons (up to 3 small side icons), image (optional workspace path to a photo, e.g. a clip thumbnail)
- stat: title, value (a short number like "30s", "21M", "2008"), label, text, icon
- points: title, items [{icon, title, text}] (2 to 4)
- flow: title, steps [{icon, label, text}] (3 or 4 in a row; 5 becomes a vertical list), text (optional takeaway)
- timeline: title, events [{date, title, text, icon?}] (3 to 5)
- compare: title, left {label, icon, points[]} (the worse/old side), right {label, icon, points[]} (the better/new side), verdict
- chart: title, bars [{label, value (number), display?}], unit, highlight (bar index), note, text
- quote: quote, by
- statement: title, text, icon, icons
- cta: title, text, keyword (comment-to-get keyword) or actions [{icon, label}] (1 to 3), icon
Design packs (pick the one that fits the topic; leave pack out to let the topic decide):
${PACKS.map((p) => `- ${p.id}: ${p.for} Best layouts: ${p.best.join(', ')}.`).join('\n')}
Icons are Phosphor names (PascalCase), e.g. CurrencyBtc, Bank, Coins, Money, Grains, Scroll, Receipt, Cpu, Desktop, Pickaxe, Cube, LockKey, ShieldCheck, ShieldWarning, Warning, Scales, Gavel, MapPin, TrendUp, TrendDown, Pulse, ChartLineUp, Lightbulb, Clock, CalendarBlank, FileText, Users, Detective, Question, Brain, Robot, Code, TerminalWindow, Rocket, Fire, Wallet, Storefront, Plant, Factory, Globe, BookmarkSimple, ShareFat, UserPlus, ChatCircleDots. Plain words like "bitcoin" or "bank" also work.`,
      parameters: schema(
        {
          output_dir: ['string', 'Workspace folder for the carousel, e.g. outputs/<video-name>/carousel'],
          slides: ['array', 'One object per slide, in order (6 to 8 is best). Each has a layout and that layout\'s fields.', { items: { type: 'object' } }],
          pack: ['string', `Design pack: ${PACKS.map((p) => p.id).join(', ')}. Leave out to pick from the topic.`],
          colors: ['object', 'Optional colour overrides for the pack, e.g. from a brand sheet: {bg, bg2, fg, muted, accent, accent2, num, key}'],
          handle: ['string', 'Optional @handle shown on every slide'],
          topic: ['string', 'Short topic, shown on slides when there is no handle'],
        },
        ['output_dir', 'slides'],
      ),
      async run(a, ctx) {
        return makeCarousel(a as unknown as Parameters<typeof makeCarousel>[0], ctx);
      },
    },
  ],
};
