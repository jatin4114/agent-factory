import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Design packs for carousels. A pack is a whole look: colours, fonts, how the keyword is marked, card style and a
// background motif that runs across all slides. The Slide Maker picks one per topic; the renderer stays the same.

export interface Theme { bg: string; bg2: string; fg: string; muted: string; accent: string; accent2: string; num: string; key: string; danger: string; light?: boolean }

export interface Pack {
  id: string;
  name: string;
  for: string; // what it suits, shown to the agent
  topics: string[]; // words that make auto-pick choose it
  best: string[]; // layouts that look best in it
  theme: Theme;
  fonts: string[]; // FONT ids to embed
  head: string; // headline font stack
  headWeight: number;
  headTrack: string;
  headUpper?: boolean;
  headLine: number;
  numFont: string; // big numbers on stat slides
  key: 'glow' | 'serif' | 'marker' | 'block'; // how the *keyword* looks
  cards: 'glass' | 'soft' | 'paper' | 'solid';
  motif: 'glow' | 'chart' | 'soft' | 'ruled' | 'halftone' | 'rays';
  iconWeight: 'duotone' | 'regular' | 'bold' | 'fill' | 'light';
  radius: number;
}

const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');
const FONTS: Record<string, [file: string, family: string, weight: string, style?: string][]> = {
  inter: [['Inter-500.woff2', 'Inter', '500'], ['Inter-800.woff2', 'Inter', '800']],
  instrument: [['InstrumentSerif-Regular.woff2', 'Instrument Serif', '400'], ['InstrumentSerif-Italic.woff2', 'Instrument Serif', '400', 'italic']],
  geistmono: [['GeistMono-Variable.woff2', 'Geist Mono', '100 900']],
  geist: [['Geist-Variable.woff2', 'Geist', '100 900']],
  archivo: [['ArchivoBlack-Regular.ttf', 'Archivo Black', '400']],
  playfair: [['PlayfairDisplay.ttf', 'Playfair Display', '400 900'], ['PlayfairDisplay-Italic.ttf', 'Playfair Display', '400 900', 'italic']],
  marker: [['PermanentMarker-Regular.ttf', 'Permanent Marker', '400']],
  spacemono: [['SpaceMono-Bold.ttf', 'Space Mono', '700']],
};
const fontCache = new Map<string, string>();
export function fontFaces(ids: string[]) {
  return ['inter', 'geistmono', ...ids]
    .filter((id, i, a) => a.indexOf(id) === i)
    .map((id) => {
      if (!fontCache.has(id))
        fontCache.set(
          id,
          FONTS[id]
            .map(([file, family, weight, style = 'normal']) => {
              const type = file.endsWith('.ttf') ? ['font/ttf', 'truetype'] : ['font/woff2', 'woff2'];
              return `@font-face{font-family:'${family}';src:url(data:${type[0]};base64,${fs.readFileSync(path.join(FONT_DIR, file)).toString('base64')}) format('${type[1]}');font-weight:${weight};font-style:${style};font-display:block}`;
            })
            .join('\n'),
        );
      return fontCache.get(id)!;
    })
    .join('\n');
}

const INTER = "Inter,system-ui,sans-serif";

export const PACKS: Pack[] = [
  {
    id: 'midnight-glass',
    name: 'Midnight Glass',
    for: 'Tech, AI, coding, apps, gadgets. The owner\'s own brand: dark, violet and blue glow, glass cards, amber serif keyword.',
    topics: ['ai', 'llm', 'gpt', 'chatgpt', 'claude', 'ollama', 'tech', 'technology', 'software', 'code', 'coding', 'programming', 'developer', 'app', 'apps', 'gadget', 'phone', 'laptop', 'computer', 'gpu', 'internet', 'cyber', 'data', 'robot', 'automation', 'tool', 'tools', 'startup', 'model', 'models', 'agent', 'agents'],
    best: ['flow', 'stat', 'points', 'compare'],
    theme: { bg: '#07080F', bg2: '#0B1230', fg: '#F5F7FF', muted: '#8A93B2', accent: '#2F6BFF', accent2: '#8B5CF6', num: '#3EC6FF', key: '#FFB547', danger: '#E5484D' },
    fonts: ['instrument'], head: INTER, headWeight: 800, headTrack: '-.035em', headLine: 1.02, numFont: INTER,
    key: 'glow', cards: 'glass', motif: 'glow', iconWeight: 'duotone', radius: 36,
  },
  {
    id: 'ledger',
    name: 'Ledger',
    for: 'Money, finance, investing, crypto, banking, business, economy. Deep green with gold, a rising chart running behind the slides, ticker-style numbers.',
    topics: ['money', 'finance', 'financial', 'invest', 'investing', 'investment', 'stock', 'stocks', 'market', 'share', 'crypto', 'bitcoin', 'btc', 'bank', 'banks', 'banking', 'tax', 'loan', 'salary', 'income', 'economy', 'economics', 'business', 'price', 'prices', 'inflation', 'trading', 'budget', 'saving', 'savings', 'wealth', 'fund', 'sip', 'rupee', 'currency', 'gold', 'rich'],
    best: ['stat', 'chart', 'compare', 'timeline'],
    theme: { bg: '#040D0A', bg2: '#0A2219', fg: '#EEF8F2', muted: '#8DAA9C', accent: '#10B981', accent2: '#0E7490', num: '#34D399', key: '#F2C14E', danger: '#F87171' },
    fonts: ['instrument', 'spacemono'], head: INTER, headWeight: 800, headTrack: '-.035em', headLine: 1.02, numFont: "'Space Mono',monospace",
    key: 'glow', cards: 'glass', motif: 'chart', iconWeight: 'duotone', radius: 28,
  },
  {
    id: 'calm',
    name: 'Calm',
    for: 'Health, fitness, food, sleep, mental health, wellness. Light mint and coral, soft rounded cards, gentle shapes.',
    topics: ['health', 'healthy', 'fitness', 'gym', 'workout', 'exercise', 'diet', 'food', 'eat', 'eating', 'sleep', 'mental', 'stress', 'anxiety', 'wellness', 'yoga', 'meditation', 'skin', 'skincare', 'hair', 'doctor', 'disease', 'nutrition', 'protein', 'weight', 'body', 'heart', 'sugar', 'water'],
    best: ['points', 'stat', 'flow', 'statement'],
    theme: { bg: '#F3F8F5', bg2: '#DDEFE6', fg: '#12302A', muted: '#587168', accent: '#14B8A6', accent2: '#F4A6A0', num: '#0D9488', key: '#E0705A', danger: '#E05555', light: true },
    fonts: ['geist', 'instrument'], head: "Geist,Inter,sans-serif", headWeight: 700, headTrack: '-.035em', headLine: 1.04, numFont: "Geist,Inter,sans-serif",
    key: 'serif', cards: 'soft', motif: 'soft', iconWeight: 'duotone', radius: 48,
  },
  {
    id: 'notebook',
    name: 'Notebook',
    for: 'Study, exams, learning, history, science, how-to guides, explainers. Ruled paper, ink blue, a highlighter on the keyword, paper cards.',
    topics: ['study', 'exam', 'exams', 'learn', 'learning', 'school', 'college', 'student', 'students', 'history', 'science', 'physics', 'math', 'maths', 'chemistry', 'biology', 'how', 'guide', 'explained', 'explainer', 'basics', 'upsc', 'notes', 'english', 'grammar', 'language', 'book', 'books', 'teach', 'lesson', 'concept'],
    best: ['timeline', 'points', 'flow', 'compare'],
    theme: { bg: '#FBF8F1', bg2: '#F2EBDC', fg: '#1C1B19', muted: '#5E5A52', accent: '#1D4ED8', accent2: '#F59E0B', num: '#1D4ED8', key: '#FFD43B', danger: '#D9480F', light: true },
    fonts: ['marker'], head: INTER, headWeight: 800, headTrack: '-.03em', headLine: 1.04, numFont: INTER,
    key: 'marker', cards: 'paper', motif: 'ruled', iconWeight: 'duotone', radius: 14,
  },
  {
    id: 'headline',
    name: 'Headline',
    for: 'News, politics, law, rules, policy, controversies, "what changed" updates. Black and white with red, heavy uppercase type, newsprint dots.',
    topics: ['news', 'election', 'elections', 'government', 'policy', 'law', 'laws', 'legal', 'court', 'supreme', 'rbi', 'war', 'politics', 'political', 'update', 'breaking', 'ban', 'banned', 'rule', 'rules', 'scam', 'controversy', 'minister', 'parliament', 'bill', 'regulation', 'india', 'world', 'country'],
    best: ['timeline', 'stat', 'compare', 'quote'],
    theme: { bg: '#0A0A0A', bg2: '#171717', fg: '#FFFFFF', muted: '#A3A3A3', accent: '#E11D2E', accent2: '#7F1D1D', num: '#FFD60A', key: '#E11D2E', danger: '#E11D2E' },
    fonts: ['archivo'], head: "'Archivo Black',Inter,sans-serif", headWeight: 400, headTrack: '-.01em', headUpper: true, headLine: 0.98, numFont: "'Archivo Black',Inter,sans-serif",
    key: 'block', cards: 'solid', motif: 'halftone', iconWeight: 'fill', radius: 4,
  },
  {
    id: 'sunrise',
    name: 'Sunrise',
    for: 'Motivation, mindset, career, productivity, habits, life lessons, quotes, stories. Warm dusk gradient, a rising sun, elegant serif type.',
    topics: ['motivation', 'motivational', 'mindset', 'success', 'career', 'job', 'life', 'discipline', 'habit', 'habits', 'productivity', 'goal', 'goals', 'confidence', 'lesson', 'lessons', 'quote', 'quotes', 'relationship', 'self', 'growth', 'focus', 'dream', 'failure', 'story', 'journey', 'hustle'],
    best: ['quote', 'statement', 'points', 'cta'],
    theme: { bg: '#12060E', bg2: '#3A1230', fg: '#FFF4EC', muted: '#C9ABA8', accent: '#FF7A59', accent2: '#C2417A', num: '#FFB86B', key: '#FFC58A', danger: '#FF6B6B' },
    fonts: ['playfair'], head: "'Playfair Display',Georgia,serif", headWeight: 700, headTrack: '-.02em', headLine: 1.04, numFont: "'Playfair Display',Georgia,serif",
    key: 'serif', cards: 'glass', motif: 'rays', iconWeight: 'duotone', radius: 32,
  },
];

export const DEFAULT_PACK = 'midnight-glass';
export const packById = (id: unknown) => PACKS.find((p) => p.id === String(id ?? '').toLowerCase().trim());

/** The pack whose topic words appear most in the text; the owner's brand when nothing matches. */
export function autoPack(text: string): Pack {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  let best = packById(DEFAULT_PACK)!;
  let bestScore = 0;
  for (const p of PACKS) {
    const set = new Set(p.topics);
    const score = words.filter((w) => set.has(w)).length;
    if (score > bestScore) [best, bestScore] = [p, score];
  }
  return best;
}

// ---------- Look ----------
const mix = (c: string, p: number) => `color-mix(in srgb,${c} ${p}%,transparent)`;

/** CSS that turns the shared slide markup into this pack's look. */
export function packCss(p: Pack) {
  const t = p.theme;
  const card = {
    glass: `background:linear-gradient(160deg,${mix(t.fg, 9)},${mix(t.fg, 4)});border:1px solid ${mix(t.fg, 13)};box-shadow:0 30px 80px -30px rgba(0,0,0,.65),inset 0 1px 0 ${mix(t.fg, 10)};backdrop-filter:blur(10px)`,
    soft: `background:rgba(255,255,255,.78);border:1px solid ${mix(t.fg, 7)};box-shadow:0 24px 60px -28px ${mix(t.fg, 30)}`,
    paper: `background:#fff;border:2px solid ${mix(t.fg, 85)};box-shadow:7px 8px 0 ${mix(t.fg, 85)}`,
    solid: `background:#141414;border:1px solid #2A2A2A;border-left:8px solid ${t.accent};box-shadow:none`,
  }[p.cards];
  const tile = {
    glass: `background:linear-gradient(140deg,${mix(t.accent, 40)},${mix(t.accent2, 28)});border:1px solid ${mix(t.fg, 13)};box-shadow:0 12px 40px -12px ${t.accent2};color:${t.fg}`,
    soft: `background:${mix(t.accent, 16)};border:none;box-shadow:none;color:${t.num}`,
    paper: `background:${t.key};border:2px solid ${t.fg};box-shadow:none;color:${t.fg}`,
    solid: `background:${t.accent};border:none;box-shadow:none;color:#fff`,
  }[p.cards];
  const key = {
    glow: `em{font-family:'Instrument Serif',serif;font-style:italic;font-weight:400;color:var(--key);letter-spacing:-.01em;font-size:1.14em;line-height:.85;text-shadow:0 0 42px ${mix(t.key, 45)};padding-right:.04em}`,
    serif: `em{font-family:${p.head.includes('Playfair') ? "'Playfair Display'" : "'Instrument Serif'"},serif;font-style:italic;font-weight:${p.head.includes('Playfair') ? 600 : 400};color:var(--key);letter-spacing:-.01em;font-size:${p.head.includes('Playfair') ? '1em' : '1.14em'};line-height:.9;padding-right:.04em;${t.light ? '' : `text-shadow:0 0 40px ${mix(t.key, 40)}`}}`,
    marker: `em{font-family:'Permanent Marker',cursive;font-style:normal;font-weight:400;color:var(--accent);font-size:.94em;letter-spacing:0;padding:0 .1em;background:linear-gradient(176deg,transparent 52%,${mix(t.key, 85)} 52%,${mix(t.key, 85)} 90%,transparent 90%);-webkit-box-decoration-break:clone;box-decoration-break:clone}`,
    block: `em{font-style:normal;color:#fff;background:var(--key);padding:0 .14em;margin:0 .02em;-webkit-box-decoration-break:clone;box-decoration-break:clone}h1 em,h2 em{line-height:1.1}`,
  }[p.key];

  const extra: string[] = [];
  if (t.light) {
    extra.push(
      `.orb-core{background:#fff;color:var(--accent);box-shadow:0 0 0 1px ${mix(t.fg, 8)},0 30px 70px -20px ${mix(t.accent, 45)}}`,
      `.orb-core svg{filter:none}.orb-glow{opacity:.55}`,
      `.sat{background:#fff;color:var(--num)}`,
      `.brand{background:rgba(255,255,255,.7)}`,
      `.vs{background:#fff}`,
      `.track{background:${mix(t.fg, 8)}}`,
    );
  }
  if (p.cards === 'paper') {
    extra.push(
      `.statcard::after,.side::after{content:'';position:absolute;top:-16px;left:50%;width:150px;height:34px;transform:translateX(-50%) rotate(-3deg);background:${mix(t.key, 70)};border:1px solid ${mix(t.fg, 10)}}`,
      `.side{position:relative}`,
      `.orb-core{border:2px solid ${t.fg};box-shadow:7px 8px 0 ${mix(t.fg, 85)}}.orb-ring,.orb-glow{display:none}`,
      `.kicker{color:var(--fg);background:${mix(t.key, 70)};border:2px solid ${t.fg};border-radius:6px}`,
      `.swipe.first{background:var(--fg);color:#fff;box-shadow:none;border-radius:8px}`,
      `.ring{border:2px solid ${t.fg}!important;box-shadow:5px 6px 0 ${mix(t.fg, 85)}!important}.node.last .ring{background:${t.key};color:${t.fg}}`,
    );
  }
  if (p.cards === 'solid') {
    extra.push(
      `.kicker{color:#fff;background:var(--accent);border:none;border-radius:2px;letter-spacing:.18em}.kicker i{background:#fff;box-shadow:none;border-radius:0}`,
      `.brand{border-radius:2px;background:#fff;color:#000;border:none}.brand i{background:var(--accent);box-shadow:none;border-radius:0}`,
      `.orb-core{border-radius:6px;background:var(--accent);color:#fff;box-shadow:12px 12px 0 #fff}.orb-core svg{filter:none}.orb-ring,.orb-glow{display:none}`,
      `.sat{border-radius:4px;background:#fff;color:#000;border:none}`,
      `.ring{border-radius:6px!important}.node.last .ring{background:var(--accent);color:#fff;box-shadow:none}`,
      `.swipe.first{border-radius:2px;background:#fff;color:#000;box-shadow:none}`,
      `.vs{border-radius:4px;background:var(--accent);color:#fff;font-family:'Archivo Black';font-style:normal;font-size:calc(30px*var(--s));text-transform:uppercase;box-shadow:none;border:none}`,
      `.dot{border-radius:2px}.tl::before{background:var(--accent);width:6px}`,
      `.value{background:none;color:var(--num);-webkit-text-fill-color:var(--num);filter:none;letter-spacing:-.02em}`,
      `.qm{color:var(--accent);text-shadow:none;font-family:'Archivo Black'}`,
      `.pt h3,.sh b,.ev h3,.node b,.label{font-family:'Archivo Black';font-weight:400;text-transform:uppercase;letter-spacing:0}`,
    );
  }
  if (p.cards === 'soft') extra.push(`.orb-ring{border-color:${mix(t.accent, 30)}}`, `.swipe.first{box-shadow:0 14px 34px -10px ${mix(t.accent, 70)}}`);
  if (p.id === 'sunrise') extra.push(`blockquote{font-family:'Playfair Display',serif;font-style:italic}.qm{font-family:'Playfair Display',serif}`);
  if (p.id === 'ledger') extra.push(`.value{letter-spacing:-.06em}.count,.date,.bl b{color:var(--num)}`);

  return `
.glass{${card};border-radius:${p.radius}px}
.tile{${tile}}
.photo,.photo-chip{border-radius:${p.radius}px}
h1,h2{font-family:${p.head};font-weight:${p.headWeight};letter-spacing:${p.headTrack};line-height:${p.headLine};${p.headUpper ? 'text-transform:uppercase;' : ''}}
.value{font-family:${p.numFont}}
${key}
${extra.join('\n')}`;
}

/** Background motif for slide i of n. Motifs are drawn on one long canvas, so they continue from slide to slide. */
export function motif(p: Pack, i: number, n: number, W: number, H: number) {
  const t = p.theme;
  const blobs = (opacity: number, blur: number, colors: string[]) => {
    let out = '';
    for (let k = 0; k * 640 < n * W + 640; k++) {
      const x = k * 640 + 180 - i * W;
      const r = 560 - (k % 3) * 70;
      if (x < -r * 1.6 || x > W + r * 1.6) continue;
      out += `<div class="blob" style="left:${x - r}px;top:${(k % 2 ? 1120 : 220) - r}px;width:${r * 2}px;height:${r * 2}px;background:${colors[k % colors.length]};opacity:${opacity};filter:blur(${blur}px)"></div>`;
    }
    return out;
  };
  const svg = (inner: string) => `<svg class="wave" width="${W}" height="${H}" viewBox="${i * W} 0 ${W} ${H}">${inner}</svg>`;
  const grad = (id: string, stops: string[]) =>
    `<linearGradient id="${id}${i}" gradientUnits="userSpaceOnUse" x1="0" x2="${n * W}" y1="0" y2="0">${stops.map((c, k) => `<stop offset="${k / (stops.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  const wave = (base: number, amp: number, off: number) => {
    let d = '';
    for (let x = 0; x <= n * W; x += 30) d += `${x ? 'L' : 'M'}${x},${(base + amp * Math.sin(x / 260 + off) + amp * 0.45 * Math.sin(x / 93 + off * 2)).toFixed(1)}`;
    return d;
  };
  const grid = (size: number, op: number) =>
    `<div class="grid" style="background-size:${size}px ${size}px;opacity:${op}"></div>`;

  switch (p.motif) {
    case 'chart': {
      // A price line that climbs across the whole carousel, with a soft area under it.
      let y = 1180;
      let seed = 7;
      const pts: [number, number][] = [];
      for (let x = 0; x <= n * W; x += 45) {
        seed = (seed * 9301 + 49297) % 233280;
        y += (seed / 233280 - 0.58) * 34;
        y = Math.max(900, Math.min(1250, y));
        pts.push([x, y]);
      }
      const line = pts.map(([x, yy], k) => `${k ? 'L' : 'M'}${x},${yy.toFixed(1)}`).join('');
      const candles = pts
        .filter((_, k) => k % 3 === 0)
        .map(([x, yy], k) => `<rect x="${x - 7}" y="${(yy - 40 - (k % 4) * 12).toFixed(0)}" width="14" height="${60 + (k % 5) * 14}" rx="2" fill="${k % 4 === 1 ? t.danger : t.accent}" opacity=".16"/>`)
        .join('');
      return `${blobs(0.28, 160, [t.accent, t.accent2])}${grid(54, 0.7)}${svg(`<defs>${grad('cg', [t.accent, t.num, t.key])}<linearGradient id="ca${i}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${t.accent}" stop-opacity=".14"/><stop offset="1" stop-color="${t.accent}" stop-opacity="0"/></linearGradient></defs>${candles}<path d="${line}L${n * W},${H}L0,${H}Z" fill="url(#ca${i})"/><path d="${line}" stroke="url(#cg${i})" stroke-width="3" fill="none" opacity=".22"/>`)}`;
    }
    case 'soft':
      return `${blobs(0.45, 110, [t.accent2, t.accent, '#FDE68A'])}<div class="dots" style="background-image:radial-gradient(${mix(t.fg, 14)} 2px,transparent 2.5px);background-size:34px 34px"></div>${svg(`<defs>${grad('wg', [t.accent, t.accent2])}</defs><path d="${wave(1212, 20, 0)}" stroke="url(#wg${i})" stroke-width="4" fill="none" stroke-linecap="round" opacity=".45"/>`)}`;
    case 'ruled':
      return `<div class="ruled" style="background-image:repeating-linear-gradient(180deg,transparent 0 55px,${mix('#3B82F6', 22)} 55px 57px);background-position:0 30px"></div><div class="margin" style="position:absolute;top:0;bottom:0;left:56px;width:3px;background:${mix('#E11D48', 40)}"></div>${svg(`<path d="${wave(1222, 10, 0.4)}" stroke="${t.accent}" stroke-width="3" fill="none" stroke-dasharray="2 14" stroke-linecap="round" opacity=".5"/>`)}`;
    case 'halftone': {
      // A red band that cuts diagonally across the carousel, over newsprint dots.
      const band = `<path d="M0,${H * 0.78} L${n * W},${H * 0.18} L${n * W},${H * 0.18 + 110} L0,${H * 0.78 + 110}Z" fill="${t.accent}" opacity=".16"/>`;
      return `<div class="dots" style="background-image:radial-gradient(${mix(t.fg, 16)} 2.2px,transparent 2.6px);background-size:16px 16px;-webkit-mask-image:linear-gradient(200deg,#000,transparent 55%)"></div>${svg(band)}<div class="bignum">${String(i + 1).padStart(2, '0')}</div>`;
    }
    case 'rays': {
      // A sun that sets across the carousel: high on the cover, low on the last slide.
      const sx = n * W * 0.5;
      const sy = 260 + 900 * (i / Math.max(1, n - 1));
      const local = sx - i * W;
      return `${blobs(0.4, 150, [t.accent2, t.accent])}<div class="sun" style="left:${local - 330}px;top:${sy - 330}px"></div><div class="rays" style="background:repeating-conic-gradient(from 0deg at ${local}px ${sy}px,${mix(t.key, 7)} 0deg 4deg,transparent 4deg 14deg);-webkit-mask-image:radial-gradient(circle at ${local}px ${sy}px,#000,transparent 70%)"></div>${svg(`<defs>${grad('wg', [t.accent2, t.accent, t.num])}</defs><path d="${wave(1212, 18, 0)}" stroke="url(#wg${i})" stroke-width="2.5" fill="none" opacity=".5"/>`)}`;
    }
    default:
      return `${blobs(t.light ? 0.22 : 0.42, 150, [t.accent, t.accent2])}${grid(72, 1)}${svg(`<defs>${grad('wg', [t.accent, t.accent2, t.num])}</defs><path d="${wave(1212, 22, 0)}" stroke="url(#wg${i})" stroke-width="3" fill="none" opacity=".55"/><path d="${wave(1212, 14, 1.7)}" stroke="url(#wg${i})" stroke-width="1.5" fill="none" opacity=".3"/>`)}`;
  }
}

/** CSS for the motif layers. */
export const motifCss = (p: Pack) => `
.dots,.ruled,.rays{position:absolute;inset:0}
.sun{position:absolute;width:660px;height:660px;border-radius:50%;background:radial-gradient(circle,${p.theme.key} 0%,${p.theme.accent} 32%,${mix(p.theme.accent2, 40)} 55%,transparent 70%);opacity:.55;filter:blur(8px)}
.bignum{position:absolute;right:40px;bottom:150px;font-family:'Archivo Black';font-size:520px;line-height:.8;color:transparent;-webkit-text-stroke:2px ${mix(p.theme.fg, 9)}}
`;
