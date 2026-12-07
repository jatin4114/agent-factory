import { CheckCircle, Plus, ArrowsClockwise, Trash } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import type { Provider, Settings as S } from '../../../shared/types';
import { api } from '../api';
import { ModelPicker } from '../components/AgentForm';
import { ClaudePlanCard } from '../components/ClaudePlanCard';
import { useStore } from '../store';
import { Badge, Button, Card, Field, Input, PageHeader, Select, Textarea, Toggle } from '../ui';

const HELP: Record<string, string> = {
  anthropic: 'console.anthropic.com → API keys',
  openai: 'platform.openai.com → API keys. Also used for Whisper API, images and voice.',
  openrouter: 'openrouter.ai/keys — hundreds of models with one key',
  ollama: 'Free and local. Install from ollama.com, then `ollama pull qwen3:8b` (tool-capable models work best).',
  gateway: 'Your own OpenAI-compatible gateway (e.g. the llm-gateway project).',
  'claude-cli': 'Your Claude Pro/Max plan through Claude Code (found automatically). Agents get all factory tools via a local MCP bridge, plus Claude web search.',
};

export default function Settings() {
  const { settings, saveSettings, toast } = useStore();
  const [s, setS] = useState<S | null>(settings);
  const [busy, setBusy] = useState(false);
  useEffect(() => setS(settings), [settings]);
  if (!s) return null;
  const setProv = (id: string, patch: Partial<Provider>) => setS({ ...s, providers: s.providers.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

  async function save() {
    setBusy(true);
    try {
      await saveSettings({ ...s!, setupDone: true });
      toast('Settings saved locally', 'ok');
    } catch (e) {
      toast((e as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  }
  async function fetchModels(p: Provider) {
    try {
      await saveSettings(s!);
      const r = await api<{ models: string[] }>(`/providers/${p.id}/models`);
      setProv(p.id, { models: r.models });
      toast(`${p.name}: ${r.models.length} models found`, 'ok');
    } catch (e) {
      toast(`${p.name}: ${(e as Error).message}`, 'err');
    }
  }

  return (
    <div className="space-y-8 pb-20">
      <PageHeader
        title="Settings"
        subtitle="Everything is stored in agent-factory/data on this PC. Nothing is sent anywhere except the model and platform APIs you configure."
        actions={
          <Button variant="primary" loading={busy} onClick={save}>
            Save settings
          </Button>
        }
      />

      <ClaudePlanCard />

      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold">Default model</h2>
        <Card className="grid gap-4 p-4 md:grid-cols-2">
          <Field label="Used by every agent unless it picks its own" hint="Tip: a strong model for leads/architect, a cheap or local one for simple writers.">
            <ModelPicker allowDefault={false} value={s.defaultModel} onChange={(m) => m && setS({ ...s, defaultModel: m })} />
          </Field>
        </Card>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">Model providers</h2>
          <Button
            size="sm"
            variant="outline"
            icon={<Plus className="size-3.5" />}
            onClick={() => setS({ ...s, providers: [...s.providers, { id: `custom-${Math.random().toString(36).slice(2, 6)}`, name: 'Custom OpenAI-compatible', kind: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', apiKey: '', enabled: true, models: [] }] })}
          >
            Add provider
          </Button>
        </div>
        {s.providers.map((p) => (
          <Card key={p.id} className="p-4">
            <div className="mb-3 flex items-center gap-3">
              <Toggle checked={p.enabled} onChange={(v) => setProv(p.id, { enabled: v })} />
              <Input className="max-w-[260px] font-semibold" value={p.name} onChange={(e) => setProv(p.id, { name: e.target.value })} />
              <Badge>{p.kind === 'claude-cli' ? 'Claude Code CLI' : p.kind === 'anthropic' ? 'Anthropic API' : 'OpenAI-compatible'}</Badge>
              {(p.apiKey || p.kind === 'claude-cli' || p.id === 'ollama') && p.enabled && <CheckCircle className="size-4 text-emerald-400" />}
              {p.id.startsWith('custom-') && (
                <Button size="icon" variant="ghost" className="ml-auto" onClick={() => setS({ ...s, providers: s.providers.filter((x) => x.id !== p.id) })}>
                  <Trash className="size-4" />
                </Button>
              )}
            </div>
            {HELP[p.id] && <div className="mb-3 text-[12px] text-ink-3">{HELP[p.id]}</div>}
            {p.enabled && (
              <div className="grid gap-3 md:grid-cols-2">
                {p.kind !== 'claude-cli' && (
                  <>
                    <Field label="API key">
                      <Input type="password" autoComplete="off" value={p.apiKey ?? ''} placeholder={p.id === 'ollama' ? 'not needed' : 'sk-…'} onChange={(e) => setProv(p.id, { apiKey: e.target.value })} />
                    </Field>
                    <Field label="Base URL">
                      <Input className="font-mono text-[12px]" value={p.baseUrl ?? ''} onChange={(e) => setProv(p.id, { baseUrl: e.target.value })} />
                    </Field>
                  </>
                )}
                <div className="md:col-span-2">
                  <Field
                    label="Models"
                    hint="One per line. These appear in every model picker."
                    right={
                      <button className="flex items-center gap-1 text-[11.5px] text-accent-2 hover:underline" onClick={() => fetchModels(p)}>
                        <ArrowsClockwise className="size-3" /> Fetch from provider
                      </button>
                    }
                  >
                    <Textarea rows={3} className="font-mono text-[12px]" value={p.models.join('\n')} onChange={(e) => setProv(p.id, { models: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) })} />
                  </Field>
                </div>
              </div>
            )}
          </Card>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold">Claude Code location</h2>
        <Card className="grid gap-4 p-4 md:grid-cols-2">
          <Field label="Path to claude.exe (optional)" hint="Leave as 'claude' to find it automatically (Claude desktop app, VS Code/Cursor extension, installer).">
            <Input className="font-mono" value={s.claudePath} onChange={(e) => setS({ ...s, claudePath: e.target.value })} />
          </Field>

        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold">Video transcription</h2>
        <Card className="grid gap-4 p-4 md:grid-cols-2">
          <Field label="Engine">
            <Select value={s.transcription} onChange={(e) => setS({ ...s, transcription: e.target.value as S['transcription'] })}>
              <option value="local-whisper">Local Whisper (free, private — needs `whisper` CLI)</option>
              <option value="api">OpenAI Whisper API (fast, uses OpenAI key)</option>
            </Select>
          </Field>
          {s.transcription === 'local-whisper' && (
            <Field label="Whisper model" hint="turbo is best for Hindi and mixed speech, and fast on a GPU. Smaller models are faster but often get the language wrong">
              <Select value={s.whisperModel} onChange={(e) => setS({ ...s, whisperModel: e.target.value })}>
                {['tiny', 'base', 'small', 'medium', 'large-v3', 'turbo'].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Caption language" hint="Hinglish writes Hindi in English letters, the way reel captions usually look">
            <Select value={s.transcriptLanguage ?? 'auto'} onChange={(e) => setS({ ...s, transcriptLanguage: e.target.value as S['transcriptLanguage'] })}>
              <option value="auto">Detect automatically</option>
              <option value="hinglish">Hinglish (Hindi in English letters)</option>
              <option value="hi">Hindi (Devanagari)</option>
              <option value="en">English</option>
              <option value="translate">Translate the speech into English</option>
            </Select>
          </Field>
          <Field label="Carousel design" hint="Auto picks a design pack from the video's topic. Pick one to use it for every carousel">
            <Select value={s.carouselPack ?? 'auto'} onChange={(e) => setS({ ...s, carouselPack: e.target.value })}>
              <option value="auto">Auto: match the topic</option>
              <option value="midnight-glass">Midnight Glass: tech and AI (your brand)</option>
              <option value="ledger">Ledger: money, finance, crypto</option>
              <option value="calm">Calm: health, fitness, food</option>
              <option value="notebook">Notebook: study, science, how-to</option>
              <option value="headline">Headline: news, law, policy</option>
              <option value="sunrise">Sunrise: motivation, career, life</option>
            </Select>
          </Field>
        </Card>
      </section>
    </div>
  );
}
