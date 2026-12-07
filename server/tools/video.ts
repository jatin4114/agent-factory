import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getSettings, wsPath, wsRel } from '../store.ts';
import { type Plugin, type ToolContext, schema, str, num } from './types.ts';
import { completeWithUsage } from '../llm/index.ts';
import type { TranscriptLanguage } from '../../shared/types.ts';

function run(cmd: string, args: string[], opts: { cwd?: string; signal?: AbortSignal } = {}): Promise<{ out: string; err: string }> {
  return new Promise((resolve, reject) => {
    // PYTHONUTF8: Whisper prints the transcript, and Windows' default cp1252 pipe encoding crashes on Hindi and other scripts.
    const child = spawn(cmd, args, { cwd: opts.cwd, signal: opts.signal, windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => {
      err += d;
      if (err.length > 400000) err = err.slice(-200000);
    });
    child.on('error', (e) => reject(new Error(`${cmd} not found or failed to start: ${e.message}`)));
    child.on('close', (code) => (code === 0 ? resolve({ out, err }) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-1500)}`))));
  });
}
export const ffmpeg = (args: string[], opts?: { cwd?: string; signal?: AbortSignal }) => run('ffmpeg', ['-y', '-hide_banner', ...args], opts);

export function toSec(t: unknown): number {
  if (typeof t === 'number') return t;
  const s = str(t).trim();
  if (!s.includes(':')) return Number(s) || 0;
  return s.split(':').reduce((acc, part) => acc * 60 + Number(part.replace(',', '.')), 0);
}
function srtTime(sec: number) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
}
interface Seg {
  start: number;
  end: number;
  text: string;
}
export function parseSrt(src: string): Seg[] {
  return src
    .replace(/\r/g, '')
    .split(/\n\n+/)
    .map((block) => {
      const lines = block.trim().split('\n');
      const ti = lines.findIndex((l) => l.includes('-->'));
      if (ti < 0) return null;
      const [a, b] = lines[ti].split('-->').map((x) => toSec(x.trim()));
      return { start: a, end: b, text: lines.slice(ti + 1).join(' ').trim() };
    })
    .filter((x): x is Seg => !!x && !!x.text);
}
export function buildSrt(segs: Seg[]) {
  return segs.map((s, i) => `${i + 1}\n${srtTime(s.start)} --> ${srtTime(s.end)}\n${s.text}\n`).join('\n');
}
/** Split segments into short, punchy caption chunks (shorts style). */
function chunkSegments(segs: Seg[], maxWords: number): Seg[] {
  const out: Seg[] = [];
  for (const s of segs) {
    const words = s.text.split(/\s+/).filter(Boolean);
    if (words.length <= maxWords) {
      out.push(s);
      continue;
    }
    const per = (s.end - s.start) / words.length;
    for (let i = 0; i < words.length; i += maxWords) {
      const w = words.slice(i, i + maxWords);
      out.push({ start: s.start + i * per, end: s.start + (i + w.length) * per, text: w.join(' ') });
    }
  }
  return out;
}

export async function probe(file: string) {
  const { out } = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  const j = JSON.parse(out);
  const v = j.streams?.find((s: { codec_type: string }) => s.codec_type === 'video');
  const a = j.streams?.find((s: { codec_type: string }) => s.codec_type === 'audio');
  return {
    duration: Number(j.format?.duration ?? 0),
    width: v?.width,
    height: v?.height,
    fps: v?.r_frame_rate,
    hasAudio: !!a,
    sizeMB: +(Number(j.format?.size ?? 0) / 1048576).toFixed(2),
  };
}

const outPath = (p: unknown, fallback: string) => {
  const abs = wsPath(str(p) || fallback);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  return abs;
};
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart'];

const CAPTION_STYLE: Record<string, string> = {
  shorts: "Fontname=Arial,Fontsize=16,Bold=1,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=3,Shadow=0,Alignment=2,MarginV=70",
  classic: "Fontname=Arial,Fontsize=12,PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=3,Outline=1,Shadow=0,Alignment=2,MarginV=30",
  yellow: "Fontname=Arial,Fontsize=17,Bold=1,PrimaryColour=&H0000FFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=3,Shadow=1,Alignment=2,MarginV=80",
};

async function burn(input: string, srtAbs: string, output: string, style: string, signal?: AbortSignal) {
  const dir = path.dirname(srtAbs);
  const name = path.basename(srtAbs).replace(/'/g, '');
  const force = CAPTION_STYLE[style] ?? CAPTION_STYLE.shorts;
  await ffmpeg(['-i', input, '-vf', `subtitles=${name}:force_style='${force}'`, ...ENC, output], { cwd: dir, signal });
}

function verticalFilter(mode: string) {
  if (mode === 'crop') return ['-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1'];
  return [
    '-filter_complex',
    '[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:4[bg];[0:v]scale=1080:1920:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[v]',
    '-map',
    '[v]',
    '-map',
    '0:a?',
  ];
}

// Fallback for Hinglish when no model is reachable: told the speech is English and shown a Roman-script example,
// Whisper writes Hinglish itself, though with sloppy spelling.
const HINGLISH_PROMPT = 'Haan dosto, aaj hum baat karenge ki Bitcoin kya hai aur yeh kaise kaam karta hai. Toh chaliye shuru karte hain.';
const LANGS: TranscriptLanguage[] = ['auto', 'hinglish', 'hi', 'en', 'translate'];

/** Whisper options for a caption language. */
function langOpts(lang: TranscriptLanguage): { language?: string; prompt?: string; translate?: boolean } {
  if (lang === 'hinglish') return { language: 'en', prompt: HINGLISH_PROMPT };
  if (lang === 'hi' || lang === 'en') return { language: lang };
  if (lang === 'translate') return { translate: true };
  return {};
}

/** The cheapest capable model on the provider the user already uses. */
function cheapModel() {
  const s = getSettings();
  const d = s.defaultModel;
  const kind = s.providers.find((p) => p.id === d.provider)?.kind;
  if (kind === 'claude-cli') return { provider: d.provider, model: 'haiku' };
  if (kind === 'anthropic') return { provider: d.provider, model: 'claude-haiku-5-5' };
  return d;
}

const ROMAN_SYSTEM = `You convert Hindi caption lines written in Devanagari into Hinglish: the same words in Roman letters, spelled the way Indians type on WhatsApp and in reel captions.
Rules:
- Transliterate, never translate. Keep every word, in the same order. Do not add, drop or fix content.
- Common spellings: hai, hain, kya, kyun, nahi, bahut, aur, toh, matlab, paisa, log, dekha, samjhte, chahiye, zyada, kaise, waala.
- English words said in Hindi go back to normal English spelling: टेक्निकल -> technical, गूगल -> Google, रीजन -> reason, बिटकॉइन -> Bitcoin.
- Keep numbers, names and punctuation.
- Reply with exactly the same numbered lines, one per input line, in the form "N| text". Nothing else.`;

/** Rewrite Devanagari caption lines as natural Hinglish with a cheap model. Timings are untouched. */
async function romanize(segs: Seg[], ctx: Pick<ToolContext, 'signal' | 'onUsage'>): Promise<Seg[]> {
  const model = cheapModel();
  const SIZE = 60;
  const chunks: Seg[][] = [];
  for (let i = 0; i < segs.length; i += SIZE) chunks.push(segs.slice(i, i + SIZE));
  const out = await Promise.all(
    chunks.map(async (chunk) => {
      const input = chunk.map((x, i) => `${i + 1}| ${x.text}`).join('\n');
      for (let attempt = 0; ; attempt++) {
        const r = await completeWithUsage(ROMAN_SYSTEM, input, { model, temperature: 0, signal: ctx.signal });
        ctx.onUsage?.(r.usage);
        const lines = new Map<number, string>();
        for (const m of r.text.matchAll(/^\s*(\d+)\s*\|\s?(.*)$/gm)) lines.set(Number(m[1]), m[2].trim());
        if (chunk.every((_, i) => lines.get(i + 1))) return chunk.map((x, i) => ({ ...x, text: lines.get(i + 1)! }));
        if (attempt >= 1) throw new Error('the model did not return every caption line');
      }
    }),
  );
  return out.flat();
}

export async function transcribe(file: string, ctx: Pick<ToolContext, 'cred' | 'signal' | 'onUsage' | 'log'>, language?: TranscriptLanguage) {
  const lang = language ?? getSettings().transcriptLanguage ?? 'auto';
  if (lang !== 'hinglish') return whisperPass(file, ctx, langOpts(lang));
  // Hinglish: Whisper is accurate in Devanagari, so transcribe in Hindi, then spell it out in Roman letters.
  const hi = await whisperPass(file, ctx, langOpts('hi'));
  try {
    const segs = await romanize(hi.segs, ctx);
    fs.writeFileSync(hi.srtFile, buildSrt(segs));
    return { segs, srtFile: hi.srtFile };
  } catch (e) {
    if (ctx.signal?.aborted) throw e;
    ctx.log(`Hinglish cleanup failed (${(e as Error).message}); letting Whisper write Hinglish directly`);
    return whisperPass(file, ctx, langOpts('hinglish'));
  }
}

async function whisperPass(file: string, ctx: Pick<ToolContext, 'cred' | 'signal'>, lo: ReturnType<typeof langOpts>) {
  const s = getSettings();
  const base = file.replace(/\.[^.]+$/, '');
  const srtFile = base + '.srt';
  if (s.transcription === 'api') {
    const p = s.providers.find((x) => x.id === 'openai');
    const key = ctx.cred('OPENAI_TRANSCRIBE_KEY') || p?.apiKey;
    if (!key) throw new Error('Set an OpenAI key (Settings → Models) or switch transcription to local Whisper.');
    const audio = base + '.transcribe.mp3';
    await ffmpeg(['-i', file, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', audio]);
    const fd = new FormData();
    fd.append('file', new Blob([fs.readFileSync(audio)]), 'audio.mp3');
    fd.append('model', 'whisper-1');
    if (lo.language && !lo.translate) fd.append('language', lo.language);
    if (lo.prompt) fd.append('prompt', lo.prompt);
    fd.append('response_format', 'verbose_json');
    fd.append('timestamp_granularities[]', 'segment');
    const r = await fetch(`${(p?.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '')}/audio/${lo.translate ? 'translations' : 'transcriptions'}`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: fd, signal: ctx.signal });
    fs.rmSync(audio, { force: true });
    if (!r.ok) throw new Error(`Transcription failed ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    const segs: Seg[] = (j.segments ?? []).map((x: { start: number; end: number; text: string }) => ({ start: x.start, end: x.end, text: x.text.trim() }));
    fs.writeFileSync(srtFile, buildSrt(segs));
    return { segs, srtFile };
  }
  // No --fp16 flag: Whisper uses fp16 on a GPU (much faster) and falls back to fp32 on the CPU by itself.
  const args = [file, '--model', s.whisperModel || 'turbo', '--output_format', 'srt', '--output_dir', path.dirname(file), '--verbose', 'False'];
  if (lo.language) args.push('--language', lo.language);
  if (lo.prompt) args.push('--initial_prompt', lo.prompt);
  if (lo.translate) args.push('--task', 'translate');
  await run('whisper', args, { signal: ctx.signal });
  const produced = path.join(path.dirname(file), path.basename(file).replace(/\.[^.]+$/, '') + '.srt');
  if (produced !== srtFile && fs.existsSync(produced)) fs.renameSync(produced, srtFile);
  return { segs: parseSrt(fs.readFileSync(srtFile, 'utf8')), srtFile };
}

export const videoPlugin: Plugin = {
  id: 'video',
  name: 'Video editor',
  icon: 'clapperboard',
  description: 'ffmpeg + Whisper: transcribe, find moments, cut, make vertical shorts, captions, silence removal, music.',
  credentials: [],
  docs: 'Needs ffmpeg on PATH. Transcription uses the local `whisper` CLI (pip install openai-whisper) or the OpenAI API (Settings).',
  tools: [
    {
      name: 'video_probe',
      description: 'Get duration, resolution, fps and audio info of a video.',
      parameters: schema({ path: ['string', 'Video path in workspace'] }, ['path']),
      run: async (a) => probe(wsPath(str(a.path))),
    },
    {
      name: 'transcribe',
      description:
        'Transcribe a video/audio file. Saves an .srt next to it and returns timestamped lines like "[12.3-15.8] text" so you can pick the best moments. The caption language comes from Settings unless you pass one.',
      parameters: schema(
        {
          path: ['string', 'Media path in workspace'],
          language: ['string', 'Optional: auto, hinglish (Hindi in Roman letters), hi (Devanagari), en, or translate (into English). Leave out to use Settings.'],
        },
        ['path'],
      ),
      async run(a, ctx) {
        const file = wsPath(str(a.path));
        const lang = LANGS.find((l) => l === str(a.language).toLowerCase());
        const { segs, srtFile } = await transcribe(file, ctx, lang);
        const lines = segs.map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`).join('\n');
        return `Captions saved: ${wsRel(srtFile)}\nDuration covered: ${segs.at(-1)?.end.toFixed(1) ?? 0}s\n\n${lines.slice(0, 40000)}`;
      },
    },
    {
      name: 'video_make_short',
      description:
        'One step: cut [start,end] from a video, convert to 1080x1920 vertical (blurred background or crop), level the voice to -14 LUFS and burn captions from the source .srt (auto-shifted). Best tool for clipping shorts/reels. Start and end on sentence boundaries so no word is clipped.',
      parameters: schema(
        {
          input: ['string', 'Source video path'],
          start: ['string', 'Start time (seconds or mm:ss)'],
          end: ['string', 'End time (seconds or mm:ss)'],
          output: ['string', 'Output path, e.g. outputs/short-1.mp4'],
          srt: ['string', 'Source .srt (from transcribe). Omit for no captions'],
          layout: ['string', '"blur" (default, keeps whole frame) or "crop" (fills screen)'],
          caption_style: ['string', '"shorts" (default), "yellow" or "classic"'],
          normalize: ['boolean', 'Level the voice to -14 LUFS with soft fades at the cut (default true)'],
        },
        ['input', 'start', 'end'],
      ),
      async run(a, ctx) {
        const input = wsPath(str(a.input));
        const start = toSec(a.start);
        const end = toSec(a.end);
        if (end <= start) throw new Error('end must be after start');
        const output = outPath(a.output, `outputs/short-${stamp()}.mp4`);
        const tmp = output.replace(/\.mp4$/, '') + '.tmp.mp4';
        const dur = end - start;
        // Soft edges (no click at the cut) and voice levelled to -14 LUFS, the loudness Reels/Shorts/TikTok play at.
        const level = a.normalize !== false && (await probe(input)).hasAudio;
        const af = level ? ['-af', `afade=t=in:d=0.04,afade=t=out:st=${Math.max(0, dur - 0.08).toFixed(3)}:d=0.08,loudnorm=I=-14:TP=-1.5:LRA=11`, '-ar', '48000'] : [];
        await ffmpeg(['-ss', String(start), '-i', input, '-t', String(dur), ...verticalFilter(str(a.layout, 'blur')), ...af, ...ENC, tmp], { signal: ctx.signal });
        if (a.srt) {
          // Chunk on the source timeline first so word timing stays true, then keep what falls inside the cut.
          const segs = chunkSegments(parseSrt(fs.readFileSync(wsPath(str(a.srt)), 'utf8')), 4)
            .filter((s) => (s.start + s.end) / 2 >= start && (s.start + s.end) / 2 < end)
            .map((s) => ({ start: Math.max(0, s.start - start), end: Math.min(end, s.end) - start, text: s.text }));
          const clipSrt = output.replace(/\.mp4$/, '') + '.srt';
          fs.writeFileSync(clipSrt, buildSrt(segs));
          await burn(tmp, clipSrt, output, str(a.caption_style, 'shorts'), ctx.signal);
          fs.rmSync(tmp, { force: true });
        } else fs.renameSync(tmp, output);
        return `Short saved: ${wsRel(output)} (${dur.toFixed(1)}s, 1080x1920${level ? ', voice at -14 LUFS' : ''})`;
      },
    },
    {
      name: 'video_cut',
      description: 'Cut a segment out of a video (re-encoded, frame accurate).',
      parameters: schema({ input: ['string', 'Video path'], start: ['string', 'Start (seconds or mm:ss)'], end: ['string', 'End (seconds or mm:ss)'], output: ['string', 'Output path'] }, ['input', 'start', 'end']),
      async run(a, ctx) {
        const start = toSec(a.start);
        const end = toSec(a.end);
        const output = outPath(a.output, `outputs/cut-${stamp()}.mp4`);
        await ffmpeg(['-ss', String(start), '-i', wsPath(str(a.input)), '-t', String(end - start), ...ENC, output], { signal: ctx.signal });
        return `Saved ${wsRel(output)}`;
      },
    },
    {
      name: 'video_vertical',
      description: 'Convert a video to 9:16 vertical 1080x1920.',
      parameters: schema({ input: ['string', 'Video path'], output: ['string', 'Output path'], layout: ['string', '"blur" or "crop"'] }, ['input']),
      async run(a, ctx) {
        const output = outPath(a.output, `outputs/vertical-${stamp()}.mp4`);
        await ffmpeg(['-i', wsPath(str(a.input)), ...verticalFilter(str(a.layout, 'blur')), ...ENC, output], { signal: ctx.signal });
        return `Saved ${wsRel(output)}`;
      },
    },
    {
      name: 'video_burn_captions',
      description: 'Burn an .srt file into a video as captions.',
      parameters: schema({ input: ['string', 'Video path'], srt: ['string', '.srt path'], output: ['string', 'Output path'], style: ['string', '"shorts", "yellow" or "classic"'] }, ['input', 'srt']),
      async run(a, ctx) {
        const output = outPath(a.output, `outputs/captioned-${stamp()}.mp4`);
        await burn(wsPath(str(a.input)), wsPath(str(a.srt)), output, str(a.style, 'shorts'), ctx.signal);
        return `Saved ${wsRel(output)}`;
      },
    },
    {
      name: 'video_remove_silence',
      description: 'Remove silent pauses (jump-cut style). Good first pass for talking-head videos.',
      parameters: schema(
        {
          input: ['string', 'Video path'],
          output: ['string', 'Output path'],
          threshold_db: ['number', 'Silence threshold dB (default -35)'],
          min_silence: ['number', 'Min pause length in s (default 0.6)'],
          srt: ['string', "Optional: the input's .srt. Its captions are moved onto the cut's timeline and saved next to the output, so there is no need to transcribe again"],
          caption_words: ['number', 'With srt: most words per caption (default 4, for burned-in shorts captions)'],
        },
        ['input'],
      ),
      async run(a, ctx) {
        const input = wsPath(str(a.input));
        const info = await probe(input);
        // Captions follow the cut: chunk on the source timeline, then shift each time by the pauses removed before it.
        const srtOut = (out: string, keep: [number, number][]) => {
          if (!a.srt) return '';
          const at = (t: number) => {
            let acc = 0;
            for (const [s, e] of keep) {
              if (t < s) return acc;
              if (t <= e) return acc + t - s;
              acc += e - s;
            }
            return acc;
          };
          const segs = chunkSegments(parseSrt(fs.readFileSync(wsPath(str(a.srt)), 'utf8')), num(a.caption_words, 4))
            .map((s) => ({ start: at(s.start), end: at(s.end), text: s.text }))
            .filter((s) => s.end - s.start >= 0.2);
          const file = out.replace(/\.mp4$/i, '') + '.srt';
          fs.writeFileSync(file, buildSrt(segs));
          return ` Captions moved to the new timeline: ${wsRel(file)}`;
        };
        const { err } = await ffmpeg(['-i', input, '-af', `silencedetect=noise=${num(a.threshold_db, -35)}dB:d=${num(a.min_silence, 0.6)}`, '-f', 'null', '-'], { signal: ctx.signal });
        const starts = [...err.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1]);
        const ends = [...err.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
        const keep: [number, number][] = [];
        let cursor = 0;
        const pad = 0.12;
        starts.forEach((s, i) => {
          const segEnd = Math.min(info.duration, s + pad);
          if (segEnd - cursor > 0.15) keep.push([cursor, segEnd]);
          cursor = Math.max(0, (ends[i] ?? info.duration) - pad);
        });
        if (info.duration - cursor > 0.15) keep.push([cursor, info.duration]);
        const output = outPath(a.output, `outputs/tight-${stamp()}.mp4`);
        if (!starts.length) {
          // Still write the output (streams copied, no re-encode), so the next step always finds it.
          await ffmpeg(['-i', input, '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', output], { signal: ctx.signal });
          return `No silences found; ${wsRel(output)} is the input unchanged (${info.duration.toFixed(1)}s).` + srtOut(output, [[0, info.duration]]);
        }
        const expr = keep.map(([s, e]) => `between(t,${s.toFixed(3)},${e.toFixed(3)})`).join('+');
        const fc = `[0:v]select='${expr}',setpts=N/FRAME_RATE/TB[v]` + (info.hasAudio ? `;[0:a]aselect='${expr}',asetpts=N/SR/TB[a]` : '');
        await ffmpeg(['-i', input, '-filter_complex', fc, '-map', '[v]', ...(info.hasAudio ? ['-map', '[a]'] : []), ...ENC, output], { signal: ctx.signal });
        const kept = keep.reduce((t, [s, e]) => t + e - s, 0);
        return `Saved ${wsRel(output)}: ${info.duration.toFixed(1)}s → ${kept.toFixed(1)}s (${keep.length} segments).` + srtOut(output, keep);
      },
    },
    {
      name: 'video_concat',
      description: 'Join several videos (same size) into one.',
      parameters: schema({ inputs: ['array', 'Video paths in order', { items: { type: 'string' } }], output: ['string', 'Output path'] }, ['inputs']),
      async run(a, ctx) {
        const inputs = (a.inputs as string[]).map((p) => wsPath(p));
        const output = outPath(a.output, `outputs/joined-${stamp()}.mp4`);
        const list = output + '.txt';
        fs.writeFileSync(list, inputs.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
        await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, ...ENC, output], { signal: ctx.signal });
        fs.rmSync(list, { force: true });
        return `Saved ${wsRel(output)}`;
      },
    },
    {
      name: 'video_add_music',
      description: 'Mix a background music track under a video.',
      parameters: schema({ input: ['string', 'Video path'], music: ['string', 'Audio file path'], volume: ['number', 'Music volume 0-1 (default 0.12)'], output: ['string', 'Output path'] }, ['input', 'music']),
      async run(a, ctx) {
        const input = wsPath(str(a.input));
        const info = await probe(input);
        const output = outPath(a.output, `outputs/music-${stamp()}.mp4`);
        const vol = num(a.volume, 0.12);
        const fc = info.hasAudio ? `[1:a]volume=${vol}[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=2[a]` : `[1:a]volume=${vol}[a]`;
        await ffmpeg(['-i', input, '-stream_loop', '-1', '-i', wsPath(str(a.music)), '-filter_complex', fc, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-shortest', output], { signal: ctx.signal });
        return `Saved ${wsRel(output)}`;
      },
    },
    {
      name: 'video_thumbnail',
      description: 'Grab a still frame (JPG) at a time, for thumbnails/covers.',
      parameters: schema({ input: ['string', 'Video path'], at: ['string', 'Time (seconds or mm:ss)'], output: ['string', 'Output .jpg path'] }, ['input']),
      async run(a, ctx) {
        const output = outPath(a.output, `outputs/thumb-${stamp()}.jpg`);
        await ffmpeg(['-ss', String(toSec(a.at ?? 1)), '-i', wsPath(str(a.input)), '-frames:v', '1', '-q:v', '2', output], { signal: ctx.signal });
        return `Saved ${wsRel(output)}`;
      },
    },
    {
      name: 'extract_audio',
      description: 'Extract the audio track to mp3.',
      parameters: schema({ input: ['string', 'Video path'], output: ['string', 'Output .mp3 path'] }, ['input']),
      async run(a, ctx) {
        const output = outPath(a.output, `outputs/audio-${stamp()}.mp3`);
        await ffmpeg(['-i', wsPath(str(a.input)), '-vn', '-c:a', 'libmp3lame', '-q:a', '2', output], { signal: ctx.signal });
        return `Saved ${wsRel(output)}`;
      },
    },
  ],
};
