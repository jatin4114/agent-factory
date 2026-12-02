import { Bot, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { AgentConfig, AgentDef } from '../../../shared/types';
import { DEFAULT_AGENT } from '../../../shared/types';
import { api, timeAgo } from '../api';
import { AgentForm } from '../components/AgentForm';
import { useStore } from '../store';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader } from '../ui';

export default function Agents() {
  const { agents, loadAgents, toast, templates } = useStore();
  const [editing, setEditing] = useState<(AgentConfig & { id?: string; description?: string }) | null>(null);

  async function save() {
    if (!editing) return;
    await api<AgentDef>('/agents', { body: editing });
    await loadAgents();
    toast('Agent saved', 'ok');
    setEditing(null);
  }
  async function remove(a: AgentDef) {
    if (!confirm(`Delete ${a.name} from your library? Teams keep their own copy.`)) return;
    await api(`/agents/${a.id}`, { method: 'DELETE' });
    await loadAgents();
  }
  const starters = templates.flatMap((t) => t.flow.nodes.filter((n) => n.data.agent).map((n) => n.data.agent!)).filter((a, i, arr) => arr.findIndex((b) => b.name === a.name) === i);

  return (
    <div>
      <PageHeader
        title="Agents"
        subtitle="Your reusable specialists. Drag them into any team from the editor's palette."
        actions={
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing({ ...DEFAULT_AGENT })}>
            New agent
          </Button>
        }
      />
      {agents.length === 0 ? (
        <Empty icon={<Bot />} title="Your library is empty">
          Create an agent here, or click "Save to library" on any agent in a team.
        </Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {agents.map((a) => (
            <Card key={a.id} className="group p-4" onClick={() => setEditing({ ...a })}>
              <div className="flex items-start gap-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl text-[20px]" style={{ background: `${a.color}26` }}>
                  {a.emoji}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{a.name}</div>
                  <div className="truncate text-[12.5px] text-ink-3">{a.role}</div>
                </div>
                <button
                  className="rounded-md p-1 text-ink-3 opacity-0 hover:bg-white/10 hover:text-rose-300 group-hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    void remove(a);
                  }}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              <div className="mt-3 line-clamp-3 text-[12px] leading-snug text-ink-3">{a.instructions}</div>
              <div className="mt-3 flex flex-wrap items-center gap-1">
                {a.tools.slice(0, 4).map((t) => (
                  <Badge key={t}>{t}</Badge>
                ))}
                {a.tools.length > 4 && <Badge>+{a.tools.length - 4}</Badge>}
                <span className="ml-auto text-[11px] text-ink-3">{timeAgo(a.updatedAt)}</span>
              </div>
            </Card>
          ))}
        </div>
      )}

      <h2 className="mb-3 mt-10 text-[15px] font-semibold">Starter agents</h2>
      <div className="grid gap-2 md:grid-cols-3 lg:grid-cols-4">
        {starters.map((a) => (
          <Card key={a.name} className="flex items-center gap-2.5 p-3" onClick={() => setEditing({ ...a })}>
            <span className="grid size-8 place-items-center rounded-lg text-[16px]" style={{ background: `${a.color}26` }}>
              {a.emoji}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[12.5px] font-medium">{a.name}</div>
              <div className="truncate text-[11px] text-ink-3">{a.role}</div>
            </div>
          </Card>
        ))}
      </div>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? `Edit ${editing.name}` : 'New agent'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save}>
              Save to library
            </Button>
          </>
        }
      >
        {editing && (
          <div className="space-y-4">
            <AgentForm value={editing} onChange={(v) => setEditing({ ...editing, ...v })} />
            <Field label="Library note (optional)">
              <Input value={editing.description ?? ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
    </div>
  );
}
