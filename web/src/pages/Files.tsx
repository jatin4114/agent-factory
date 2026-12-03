import { CaretRight, File, FileText, FilmStrip, Folder, Image as ImageIcon, MusicNotes, Trash, UploadSimple } from '@phosphor-icons/react';
import { useCallback, useEffect, useState, type DragEvent } from 'react';
import type { FileEntry } from '../../../shared/types';
import { api, bytes, fileUrl, timeAgo } from '../api';
import { Markdown } from '../components/Markdown';
import { useStore } from '../store';
import { Button, Card, CopyButton, PageHeader, cx } from '../ui';

const isVideo = (p: string) => /\.(mp4|webm|mov|mkv)$/i.test(p);
const isImage = (p: string) => /\.(png|jpe?g|webp|gif|svg)$/i.test(p);
const isAudio = (p: string) => /\.(mp3|wav|m4a|ogg)$/i.test(p);
const isText = (p: string) => /\.(md|txt|srt|json|csv|html|css|js|ts|tsx|log|yml|yaml)$/i.test(p);

export default function Files() {
  const toast = useStore((s) => s.toast);
  const [dir, setDir] = useState('.');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [sel, setSel] = useState<FileEntry | null>(null);
  const [text, setText] = useState('');
  const [drag, setDrag] = useState(false);
  const [uploading, setUploading] = useState('');

  const load = useCallback(() => api<FileEntry[]>(`/files?dir=${encodeURIComponent(dir)}`).then(setEntries), [dir]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (sel && isText(sel.path) && sel.size < 2_000_000) fetch(fileUrl(sel.path)).then((r) => r.text()).then(setText);
    else setText('');
  }, [sel]);

  async function upload(files: FileList | File[]) {
    const target = dir === '.' ? 'inbox' : dir;
    for (const f of Array.from(files)) {
      setUploading(f.name);
      try {
        await fetch(`/api/files/upload?dir=${encodeURIComponent(target)}&name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
      } catch (e) {
        toast(`Upload failed: ${(e as Error).message}`, 'err');
      }
    }
    setUploading('');
    toast(`Uploaded to workspace/${target}`, 'ok');
    if (dir === '.') setDir('inbox');
    else void load();
  }

  const crumbs = dir === '.' ? [] : dir.split('/');
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    if (e.dataTransfer.files.length) void upload(e.dataTransfer.files);
  };

  return (
    <div onDragOver={(e) => (e.preventDefault(), setDrag(true))} onDragLeave={() => setDrag(false)} onDrop={onDrop}>
      <PageHeader
        title="Files"
        subtitle={<>Your team's workspace. Drop videos into <b>inbox/</b>; finished work lands in <b>outputs/</b>.</>}
        actions={
          <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 font-medium grad-bg text-white">
            <UploadSimple className="size-4" /> {uploading ? `Uploading ${uploading}…` : 'Upload'}
            <input type="file" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />
          </label>
        }
      />
      <div className="mb-3 flex items-center gap-1 text-[13px]">
        <button className="rounded px-1.5 py-0.5 text-ink-2 hover:bg-white/5" onClick={() => setDir('.')}>
          workspace
        </button>
        {crumbs.map((c, i) => (
          <span key={i} className="flex items-center gap-1">
            <CaretRight className="size-3.5 text-ink-3" />
            <button className="rounded px-1.5 py-0.5 text-ink-2 hover:bg-white/5" onClick={() => setDir(crumbs.slice(0, i + 1).join('/'))}>
              {c}
            </button>
          </span>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Card className={cx('min-h-[300px] divide-y divide-line transition-colors', drag && 'border-accent bg-accent/5')}>
          {entries.length === 0 && <div className="p-10 text-center text-ink-3">Empty. Drag files here to upload.</div>}
          {entries.map((e) => (
            <div
              key={e.path}
              onClick={() => (e.dir ? setDir(e.path) : setSel(e))}
              className={cx('group flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-white/[0.03]', sel?.path === e.path && 'bg-white/[0.05]')}
            >
              <span className="text-ink-3 [&_svg]:size-4">{e.dir ? <Folder className="text-accent-2" /> : isVideo(e.name) ? <FilmStrip /> : isImage(e.name) ? <ImageIcon /> : isAudio(e.name) ? <MusicNotes /> : isText(e.name) ? <FileText /> : <File />}</span>
              <span className="min-w-0 flex-1 truncate">{e.name}</span>
              <span className="text-[11.5px] text-ink-3">{e.dir ? '' : bytes(e.size)}</span>
              <span className="w-16 text-right text-[11.5px] text-ink-3">{timeAgo(e.mtime)}</span>
              <button
                className="rounded p-1 text-ink-3 opacity-0 hover:text-rose-300 group-hover:opacity-100"
                onClick={async (ev) => {
                  ev.stopPropagation();
                  if (!confirm(`Delete ${e.path}?`)) return;
                  await api(`/files?path=${encodeURIComponent(e.path)}`, { method: 'DELETE' });
                  if (sel?.path === e.path) setSel(null);
                  void load();
                }}
              >
                <Trash className="size-3.5" />
              </button>
            </div>
          ))}
        </Card>
        <Card className="h-fit overflow-hidden">
          {!sel ? (
            <div className="p-10 text-center text-ink-3">Select a file to preview it.</div>
          ) : (
            <>
              <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
                <span className="min-w-0 flex-1 truncate font-medium">{sel.path}</span>
                <CopyButton text={sel.path} label="Copy path" />
                <Button size="sm" onClick={() => window.open(fileUrl(sel.path), '_blank')}>
                  Open
                </Button>
              </div>
              <div className="p-4">
                {isVideo(sel.path) && <video key={sel.path} src={fileUrl(sel.path)} controls className="max-h-[70vh] w-full rounded-lg bg-black" />}
                {isImage(sel.path) && <img src={fileUrl(sel.path)} className="max-h-[70vh] w-full rounded-lg object-contain" />}
                {isAudio(sel.path) && <audio src={fileUrl(sel.path)} controls className="w-full" />}
                {isText(sel.path) && (sel.path.endsWith('.md') ? <Markdown text={text} /> : <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap font-mono text-[12px] text-ink-2">{text}</pre>)}
                {!isVideo(sel.path) && !isImage(sel.path) && !isAudio(sel.path) && !isText(sel.path) && <div className="text-ink-3">No preview for this file type.</div>}
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
