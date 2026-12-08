import fs from 'node:fs';
import path from 'node:path';
import { WORKSPACE, wsPath, wsRel } from '../store.ts';
import { type Plugin, schema, str } from './types.ts';
import { ffmpeg, probe, transcribe } from './video.ts';

/**
 * Content team helpers. `content_prepare` is the team's first step and uses no AI:
 * it makes the job folder, reads the video's facts and transcribes it once, so every agent after it
 * works from small text files instead of the video.
 */

const VIDEO = '(?:mp4|mov|mkv|webm|m4v|avi)';
const JOBS = 'projects'; // workspace/projects -> G:\Video\projects

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'video';

/** Find the video path in free text: a quoted path, a Windows path, or a workspace path. */
export function findVideoPath(text: string): string | null {
  const quoted = new RegExp(`["']([^"'\\n]+\\.${VIDEO})["']`, 'i').exec(text);
  if (quoted) return quoted[1].trim();
  const win = new RegExp(`([A-Za-z]:[\\\\/][^\\n"<>|?*]*?\\.${VIDEO})(?![A-Za-z0-9])`, 'i').exec(text);
  if (win) return win[1].trim();
  const rel = new RegExp(`((?:workspace[\\\\/])?(?:inbox|projects|media|outputs)[\\\\/][^\\n"<>|?*]*?\\.${VIDEO})(?![A-Za-z0-9])`, 'i').exec(text);
  return rel ? rel[1].trim() : null;
}

const field = (text: string, name: string) => new RegExp(`^\\s*${name}\\s*[:=]\\s*(.+)$`, 'im').exec(text)?.[1].trim();
const unquote = (s: string) => s.replace(/^["']|["']$/g, '').trim();
const real = (p: string) => (fs.existsSync(p) ? fs.realpathSync(p) : path.resolve(p));

/** The project folder (G:\Video\projects\<name>) a file lives in, if any. */
function projectOf(abs: string): string | null {
  const r = path.relative(real(wsPath(JOBS)), real(abs));
  if (r.startsWith('..') || path.isAbsolute(r) || !r.includes(path.sep)) return null;
  return r.split(path.sep)[0];
}

/** Newest storyboard and notes files of a crafted edit, so the writers know what the reel says and why. */
function editNotes(project: string): string[] {
  const base = wsPath(`${JOBS}/${project}`);
  const found: { rel: string; kind: string; t: number }[] = [];
  for (const sub of ['', 'exports']) {
    const dir = path.join(base, sub);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      const kind = /storyboard.*\.md$/i.test(f) ? 'storyboard' : /(notes|script).*\.md$/i.test(f) ? 'notes' : '';
      if (kind) found.push({ rel: `${JOBS}/${project}/${sub ? sub + '/' : ''}${f}`, kind, t: fs.statSync(path.join(dir, f)).mtimeMs });
    }
  }
  return ['storyboard', 'notes'].flatMap((k) => found.filter((f) => f.kind === k).sort((a, b) => b.t - a.t).slice(0, 1).map((f) => f.rel));
}

/** Put the owner's finished edit at <job>/edit/main.mp4: a hard link when on the same drive (no extra space), else a copy. */
function placeEdit(editAbs: string, jobAbs: string): string {
  const dest = path.join(jobAbs, 'edit', 'main.mp4');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.rmSync(dest, { force: true });
  try {
    fs.linkSync(real(editAbs), dest);
  } catch {
    fs.copyFileSync(editAbs, dest);
  }
  return wsRel(dest);
}

/** Make the video readable from inside the workspace without copying it: link its folder into the job. */
function linkSource(abs: string, jobAbs: string): string {
  const rel = path.relative(WORKSPACE, abs);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) return rel.split(path.sep).join('/');
  const dir = path.dirname(abs);
  for (let i = 1; i < 20; i++) {
    const link = path.join(jobAbs, i === 1 ? 'source' : `source-${i}`);
    if (fs.existsSync(link)) {
      if (fs.realpathSync(link).toLowerCase() === fs.realpathSync(dir).toLowerCase()) return wsRel(path.join(link, path.basename(abs)));
      continue;
    }
    fs.symlinkSync(dir, link, 'junction'); // a folder junction needs no admin rights on Windows
    return wsRel(path.join(link, path.basename(abs)));
  }
  throw new Error('Too many source folders in this job');
}

export const contentPlugin: Plugin = {
  id: 'content',
  name: 'Content team',
  icon: 'clapperboard',
  description: 'Job folders for the content team: prepare a video once (facts + transcript) so agents work from text.',
  credentials: [],
  tools: [
    {
      name: 'content_prepare',
      description:
        'Start a content job from a request that contains a video path (any drive, or a workspace path). Makes projects/YYYY-MM-<name>/, links the video folder in (no copy), reads its length and size, decides long or short (vertical and 3 min or less = short; "kind: long|short" in the request wins), and transcribes it once (reused on re-runs). Returns the job facts, including a "Kind:" line.',
      parameters: schema(
        { request: ['string', 'The request text: a video path, plus optional lines "title: …", "kind: long|short", "notes: …", and "edit: <finished video>" when the owner already edited it (then the raw path is optional)'] },
        ['request'],
      ),
      async run(a, ctx) {
        const req = str(a.request);
        const toAbs = (p: string) => (path.isAbsolute(p) ? p : wsPath(p));
        // "edit: <file>" = the owner's finished (crafted) edit. It becomes the job's video; the team does not re-edit it.
        const editGiven = field(req, 'edit') ? unquote(field(req, 'edit')!) : '';
        const editAbs = editGiven ? toAbs(editGiven) : '';
        if (editAbs && !fs.existsSync(editAbs)) throw new Error(`Finished edit not found: ${editGiven}`);
        const given = findVideoPath(req.replace(/^\s*edit\s*[:=].*$/im, '')) ?? (editAbs ? null : undefined);
        if (given === undefined) throw new Error('No video path found in the request. Give the full path of an .mp4/.mov file.');
        const abs = given ? toAbs(given) : editAbs;
        if (!fs.existsSync(abs)) throw new Error(`Video not found: ${given}`);

        const project = editAbs ? projectOf(editAbs) : null;
        const title = field(req, 'title') ?? (project ? project.replace(/^\d{4}-\d{2}-/, '').replace(/-/g, ' ') : path.basename(abs).replace(/\.[^.]+$/, ''));
        const month = new Date().toISOString().slice(0, 7);
        // A crafted edit's posts live with it: G:\Video\projects\<its project>\content\.
        const jobRel = field(req, 'job') ? `${JOBS}/${month}-${slug(field(req, 'job')!)}` : project ? `${JOBS}/${project}/content` : `${JOBS}/${month}-${slug(title)}`;
        const jobAbs = wsPath(jobRel);
        fs.mkdirSync(jobAbs, { recursive: true });
        const video = editAbs ? placeEdit(editAbs, jobAbs) : linkSource(abs, jobAbs);
        const notesFiles = project ? editNotes(project) : [];

        const info = await probe(wsPath(video));
        const vertical = (info.height ?? 0) > (info.width ?? 0);
        const forced = field(req, 'kind')?.toLowerCase();
        const kind = forced === 'long' || forced === 'short' ? forced : vertical && info.duration <= 180 ? 'short' : 'long';

        // Transcribe a small audio copy inside the job, so nothing is written next to the raw footage.
        const srtRel = `${jobRel}/transcript.srt`;
        const txtRel = `${jobRel}/transcript.txt`;
        let lines: string;
        const fresh = (p: string) => fs.existsSync(p) && fs.statSync(p).mtimeMs >= fs.statSync(wsPath(video)).mtimeMs;
        if (fresh(wsPath(txtRel)) && fresh(wsPath(srtRel))) {
          lines = fs.readFileSync(wsPath(txtRel), 'utf8');
          ctx.log('Transcript already in the job folder; reused it');
        } else if (!info.hasAudio) {
          lines = '(no audio track)';
          fs.writeFileSync(wsPath(srtRel), '');
          fs.writeFileSync(wsPath(txtRel), lines);
        } else {
          const audio = path.join(jobAbs, 'audio.mp3');
          await ffmpeg(['-i', wsPath(video), '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k', audio], { signal: ctx.signal });
          const { segs, srtFile } = await transcribe(audio, ctx);
          fs.renameSync(srtFile, wsPath(srtRel));
          fs.rmSync(audio, { force: true });
          lines = segs.map((s) => `[${s.start.toFixed(1)}-${s.end.toFixed(1)}] ${s.text}`).join('\n');
          fs.writeFileSync(wsPath(txtRel), lines);
        }

        const job = {
          id: path.basename(jobAbs),
          title,
          kind,
          source: abs,
          video,
          ownEdit: editAbs || undefined, // the finished edit this job posts, unchanged
          editNotes: notesFiles,
          duration: +info.duration.toFixed(1),
          width: info.width,
          height: info.height,
          fps: info.fps,
          transcript: txtRel,
          captions: srtRel,
          notes: field(req, 'notes') ?? '',
          prepared: new Date().toISOString(),
        };
        fs.writeFileSync(path.join(jobAbs, 'job.json'), JSON.stringify(job, null, 2));
        const count = lines.split('\n').filter(Boolean).length;

        return [
          '## Job',
          `- Job folder: ${jobRel}/`,
          `- Title: ${title}`,
          `Kind: ${kind}`,
          `- Video: ${video}`,
          ...(editAbs ? [`Main video: ready (the owner's own edit, from ${editAbs}). Post it as it is; never re-edit it.`] : []),
          ...(notesFiles.length ? [`- Edit notes (what the reel says, scene by scene; read them with the transcript): ${notesFiles.join(', ')}`] : []),
          `- Length: ${job.duration} s, ${info.width}x${info.height}${vertical ? ' (vertical)' : ''}, ${info.sizeMB} MB`,
          `- Transcript: ${txtRel} (${count} lines)`,
          `- Captions (.srt, same timeline as the video): ${srtRel}`,
          job.notes ? `- Notes from the owner: ${job.notes}` : '',
          '',
          '## Transcript start',
          lines.split('\n').slice(0, 8).join('\n'),
        ]
          .filter((l, i, all) => l || all[i - 1])
          .join('\n');
      },
    },
  ],
};
