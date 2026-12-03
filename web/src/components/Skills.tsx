import { Check, DownloadSimple, FolderOpen, PuzzlePiece, ArrowsClockwise, MagnifyingGlass, TerminalWindow } from '@phosphor-icons/react';
import { useCallback, useEffect, useState } from "react";
import type { SkillInfo } from "../../../shared/types";
import { api } from "../api";
import { useStore } from "../store";
import { Badge, Button, Card, Input, Toggle, cx } from "../ui";

export function useSkills() {
  const [skills, setSkills] = useState<SkillInfo[] | null>(null);
  const reload = useCallback(() => {
    void api<SkillInfo[]>("/skills").then(setSkills, () => setSkills([]));
  }, []);
  useEffect(reload, [reload]);
  return { skills, reload };
}

/** Agent form: pick Claude Code skills and allow shell access. */
export function SkillPicker({
  value,
  onChange,
  shell,
  onShell,
  onClaude,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  shell: boolean;
  onShell: (v: boolean) => void;
  onClaude: boolean;
}) {
  const { skills } = useSkills();
  const [q, setQ] = useState("");
  const toggle = (n: string) =>
    onChange(value.includes(n) ? value.filter((x) => x !== n) : [...value, n]);
  const ql = q.toLowerCase();
  const shown = (skills ?? [])
    .filter(
      (s) =>
        !ql ||
        s.name.toLowerCase().includes(ql) ||
        s.description.toLowerCase().includes(ql),
    )
    .sort(
      (a, b) => Number(value.includes(b.name)) - Number(value.includes(a.name)),
    );
  const missing = value.filter(
    (v) => skills && !skills.some((s) => s.name === v),
  );
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-3">
        <span className="flex items-center gap-1.5">
          <PuzzlePiece className="size-3.5" /> Claude Code skills
        </span>
        <a
          href="#/tools?tab=skills"
          className="font-normal normal-case tracking-normal text-accent-2 hover:underline"
        >
          Install skills
        </a>
      </div>
      {!onClaude && (value.length > 0 || shell) && (
        <div className="rounded-lg bg-amber-500/10 p-2 text-[12px] text-amber-200">
          Skills and shell access only work when this agent runs on the Claude
          plan (Model tab).
        </div>
      )}
      {skills === null ? (
        <div className="text-[12px] text-ink-3">Loading…</div>
      ) : skills.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line p-3 text-[12px] text-ink-3">
          No skills yet. Install one from GitHub in Tools → Skills, or put skill
          folders in <code>~/.claude/skills</code>.
        </div>
      ) : (
        <div className="space-y-1.5">
          {skills.length > 5 && (
            <div className="relative">
              <MagnifyingGlass className="absolute left-2.5 top-2.5 size-4 text-ink-3" />
              <Input
                className="pl-8"
                placeholder={`Search ${skills.length} skills…`}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          )}
          <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
            {shown.map((s) => {
              const on = value.includes(s.name);
              return (
                <button
                  key={s.name}
                  onClick={() => toggle(s.name)}
                  className={cx(
                    "flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors",
                    on
                      ? "border-accent/50 bg-accent/10"
                      : "border-line hover:border-line-2 hover:bg-white/[0.03]",
                  )}
                >
                  <span
                    className={cx(
                      "mt-0.5 grid size-4 shrink-0 place-items-center rounded border",
                      on
                        ? "border-accent bg-accent text-white"
                        : "border-line-2",
                    )}
                  >
                    {on && <Check className="size-3" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <code className="text-[12px] text-ink">{s.name}</code>
                      <span className="text-[10.5px] text-ink-3">
                        {s.source === "user" ? "yours" : "installed"}
                      </span>
                    </span>
                    <span className="line-clamp-2 text-[11.5px] leading-snug text-ink-3">
                      {s.description}
                    </span>
                  </span>
                </button>
              );
            })}
            {shown.length === 0 && (
              <div className="py-2 text-[12px] text-ink-3">No match.</div>
            )}
          </div>
        </div>
      )}
      {missing.length > 0 && (
        <div className="text-[12px] text-rose-300">
          Not found: {missing.join(", ")}{" "}
          <button
            className="underline"
            onClick={() => onChange(value.filter((v) => !missing.includes(v)))}
          >
            remove
          </button>
        </div>
      )}
      <div
        className={cx(
          "flex items-start gap-3 rounded-lg border p-2.5",
          shell ? "border-amber-500/40 bg-amber-500/[0.06]" : "border-line",
        )}
      >
        <TerminalWindow className="mt-0.5 size-4 shrink-0 text-amber-300" />
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-medium">Shell and file access</div>
          <div className="text-[11.5px] leading-snug text-ink-3">
            Lets the agent run commands (ffmpeg, python, npm…) and edit files in{" "}
            <code>workspace/</code>. Most skills need this. Asks you once per
            run unless approvals are off.
          </div>
        </div>
        <Toggle checked={shell} onChange={onShell} />
      </div>
    </div>
  );
}

/** Tools page: list installed skills and install more from GitHub. */
export function SkillsManager() {
  const { skills, reload } = useSkills();
  const toast = useStore((s) => s.toast);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);

  async function install() {
    if (!url.trim()) return;
    setBusy(true);
    try {
      const found = await api<SkillInfo[]>("/skills/install", {
        body: { url },
      });
      toast(`Installed ${found.map((s) => s.name).join(", ")}`, "ok");
      setUrl("");
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="text-ink-3">
        Claude Code skills are folders with a <code>SKILL.md</code>:
        instructions plus scripts for one job, like editing a reel. Give them to
        an agent in its Tools tab. They run on the Claude plan engine.
      </div>
      <Card className="p-4">
        <div className="mb-2 text-[13px] font-medium">Install from GitHub</div>
        <div className="flex gap-2">
          <Input
            placeholder="https://github.com/owner/repo"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && install()}
          />
          <Button
            variant="primary"
            loading={busy}
            icon={<DownloadSimple className="size-4" />}
            onClick={install}
          >
            Install
          </Button>
        </div>
        <div className="mt-2 text-[11.5px] text-ink-3">
          Clones the repo into <code>workspace/skills</code> (needs Git). Skills
          can run code on your PC, so only install ones you trust, and read the
          SKILL.md first.
        </div>
      </Card>
      <div className="flex items-center justify-between">
        <h3 className="text-[14px] font-semibold">Available skills</h3>
        <Button
          size="sm"
          variant="ghost"
          icon={<ArrowsClockwise className="size-3.5" />}
          onClick={reload}
        >
          Refresh
        </Button>
      </div>
      {skills?.length === 0 && (
        <div className="text-[12.5px] text-ink-3">None yet.</div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {skills?.map((s) => (
          <Card key={s.dir} className="p-4">
            <div className="flex items-center gap-2">
              <PuzzlePiece className="size-4 text-accent-2" />
              <span className="font-semibold">{s.name}</span>
              <Badge>
                {s.source === "user" ? "~/.claude/skills" : "installed"}
              </Badge>
            </div>
            <div className="mt-1.5 line-clamp-3 text-[12.5px] leading-snug text-ink-3">
              {s.description || "No description"}
            </div>
            <div
              className="mt-2 flex items-center gap-1 truncate text-[11px] text-ink-3"
              title={s.dir}
            >
              <FolderOpen className="size-3 shrink-0" /> {s.dir}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
