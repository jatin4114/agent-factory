import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getSettings, wsPath, wsRel } from '../store.ts';
import { spawnClaude } from '../claude/cli.ts';
import { type Plugin, schema, str } from './types.ts';

function openai() {
  const p = getSettings().providers.find((x) => x.id === 'openai');
  if (!p?.apiKey) return null;
  return { base: (p.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, ''), key: p.apiKey };
}
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

function runPs(script: string, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { signal, windowsHide: true });
    let err = '';
    c.stderr.on('data', (d) => (err += d));
    c.on('error', reject);
    c.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.slice(-500) || `powershell exited ${code}`))));
  });
}

export const mediaPlugin: Plugin = {
  id: 'media',
  name: 'Images & voice',
  icon: 'image',
  description: 'Generate images and voiceovers. Uses your OpenAI key; voiceover falls back to free offline Windows voices.',
  credentials: [],
  tools: [
    {
      name: 'generate_image',
      description: 'Generate an image from a prompt and save it to the workspace (thumbnails, post images, covers).',
      parameters: schema({ prompt: ['string', 'Detailed image prompt'], size: ['string', '1024x1024, 1024x1536 (portrait) or 1536x1024'], output: ['string', 'Output .png path'], model: ['string', 'Image model (default gpt-image-1)'] }, ['prompt']),
      async run(a, ctx) {
        const o = openai();
        if (!o) throw new Error('Add an OpenAI API key in Settings → Models to generate images.');
        const r = await fetch(`${o.base}/images/generations`, {
          method: 'POST',
          headers: { authorization: `Bearer ${o.key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model: str(a.model, 'gpt-image-1'), prompt: str(a.prompt), size: str(a.size, '1024x1024'), n: 1 }),
          signal: ctx.signal,
        });
        const j = await r.json();
        if (!r.ok) throw new Error(`Image API ${r.status}: ${JSON.stringify(j).slice(0, 300)}`);
        const out = wsPath(str(a.output) || `media/image-${stamp()}.png`);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        const d = j.data?.[0];
        if (d?.b64_json) fs.writeFileSync(out, Buffer.from(d.b64_json, 'base64'));
        else if (d?.url) fs.writeFileSync(out, Buffer.from(await (await fetch(d.url)).arrayBuffer()));
        return `Saved ${wsRel(out)}`;
      },
    },
    {
      name: 'text_to_speech',
      description: 'Turn a script into a voiceover audio file (mp3 with OpenAI key, otherwise offline Windows voice as .wav).',
      parameters: schema({ text: ['string', 'Script to speak'], voice: ['string', 'OpenAI voice (alloy, ash, coral, nova, onyx, sage, shimmer)'], output: ['string', 'Output path'] }, ['text']),
      async run(a, ctx) {
        const o = openai();
        if (o) {
          const out = wsPath(str(a.output) || `media/voice-${stamp()}.mp3`);
          fs.mkdirSync(path.dirname(out), { recursive: true });
          const r = await fetch(`${o.base}/audio/speech`, {
            method: 'POST',
            headers: { authorization: `Bearer ${o.key}`, 'content-type': 'application/json' },
            body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: str(a.voice, 'alloy'), input: str(a.text) }),
            signal: ctx.signal,
          });
          if (!r.ok) throw new Error(`TTS ${r.status}: ${(await r.text()).slice(0, 300)}`);
          fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
          return `Saved ${wsRel(out)}`;
        }
        if (process.platform !== 'win32') throw new Error('Add an OpenAI key for voiceover.');
        const out = wsPath((str(a.output) || `media/voice-${stamp()}`).replace(/\.\w+$/, '') + '.wav');
        fs.mkdirSync(path.dirname(out), { recursive: true });
        const txt = out + '.txt';
        fs.writeFileSync(txt, str(a.text));
        const esc = (p: string) => p.replace(/'/g, "''");
        await runPs(
          `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate = 1; $s.SetOutputToWaveFile('${esc(out)}'); $s.Speak([IO.File]::ReadAllText('${esc(txt)}')); $s.Dispose()`,
          ctx.signal,
        );
        fs.rmSync(txt, { force: true });
        return `Saved ${wsRel(out)} (offline Windows voice)`;
      },
    },
  ],
};

export const builderPlugin: Plugin = {
  id: 'builder',
  name: 'App builder',
  icon: 'hammer',
  description: 'Delegates real coding to Claude Code CLI inside workspace/apps/<name>. Uses your Claude subscription.',
  docs: 'Uses Claude Code on your Claude plan. It is found automatically (Claude desktop app, VS Code/Cursor extension or installer); sign in once in Claude.',
  credentials: [],
  tools: [
    {
      name: 'build_app',
      description:
        'Build or modify an app with Claude Code in workspace/apps/<app_name>. Give a complete spec (stack, pages, features, style). Returns Claude Code\'s summary. Can take many minutes.',
      sideEffect: true,
      parameters: schema({ app_name: ['string', 'Folder name (kebab-case)'], task: ['string', 'Full build instructions / PRD'] }, ['app_name', 'task']),
      async run(a, ctx) {
        const slug = str(a.app_name).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'app';
        const dir = wsPath(`apps/${slug}`);
        fs.mkdirSync(dir, { recursive: true });
        const args = [
          '-p',
          '--output-format',
          'json',
          '--permission-mode',
          'acceptEdits',
          '--allowedTools',
          'Read,Write,Edit,Glob,Grep,Bash(npm:*),Bash(npx:*),Bash(node:*),Bash(git:*),Bash(mkdir:*),Bash(ls:*)',
        ];
        ctx.log(`Claude Code working in workspace/apps/${slug} …`);
        const result = await new Promise<string>((resolve, reject) => {
          const c = spawnClaude(args, { cwd: dir, signal: ctx.signal });
          let out = '';
          let err = '';
          c.stdout.on('data', (d) => (out += d));
          c.stderr.on('data', (d) => (err += d));
          c.on('error', (e) => reject(new Error(`Claude Code CLI not available: ${e.message}`)));
          c.on('close', (code) => {
            try {
              resolve(String(JSON.parse(out.trim().split('\n').pop() || '{}').result ?? out));
            } catch {
              reject(new Error(`claude exited ${code}: ${(err || out).slice(-800)}`));
            }
          });
          c.stdin.write(`${str(a.task)}\n\nWork only inside this folder. When done, write README.md with how to run it, and reply with a short summary.`);
          c.stdin.end();
        });
        return `App folder: workspace/apps/${slug}\n\n${result}`;
      },
    },
  ],
};
