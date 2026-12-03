import {
  Article, Binoculars, Brain, Briefcase, Broadcast, Broom, Bug, CalendarDots, Camera, ChartBar, ChartLineUp, ChatCircleDots,
  ClipboardText, Clock, Code, Compass, Crown, CurrencyDollar, Database, Detective, Ear, Envelope, Export, Eye, Factory, FilmSlate,
  FilmStrip, Flask, Folders, Funnel, Gauge, Globe, GraduationCap, Hammer, Heart, Image, InstagramLogo, Lightbulb, Lightning,
  LinkedinLogo, MagicWand, Magnet, MagnifyingGlass, Megaphone, Microphone, Microscope, MusicNotes, Newspaper, Notebook, Palette,
  PaperPlaneTilt, PenNib, PencilSimple, Quotes, RedditLogo, Robot, Rocket, Scales, Scissors, ShieldCheck, Sparkle, Star, Storefront,
  Strategy, Target, TerminalWindow, TextAa, ThreadsLogo, TiktokLogo, Translate, TrendUp, UsersThree, VideoCamera, Waveform, Wrench,
  XLogo, YoutubeLogo, MagnifyingGlass as Search, type Icon, type IconWeight,
} from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { ICON_KEYS, ICON_KEYWORDS, iconKey } from '../../../shared/icons';
import { cx } from '../ui';

const REGISTRY: Record<string, Icon> = {
  Article, Binoculars, Brain, Briefcase, Broadcast, Broom, Bug, CalendarDots, Camera, ChartBar, ChartLineUp, ChatCircleDots,
  ClipboardText, Clock, Code, Compass, Crown, CurrencyDollar, Database, Detective, Ear, Envelope, Export, Eye, Factory, FilmSlate,
  FilmStrip, Flask, Folders, Funnel, Gauge, Globe, GraduationCap, Hammer, Heart, Image, InstagramLogo, Lightbulb, Lightning,
  LinkedinLogo, MagicWand, Magnet, MagnifyingGlass, Megaphone, Microphone, Microscope, MusicNotes, Newspaper, Notebook, Palette,
  PaperPlaneTilt, PenNib, PencilSimple, Quotes, RedditLogo, Robot, Rocket, Scales, Scissors, ShieldCheck, Sparkle, Star, Storefront,
  Strategy, Target, TerminalWindow, TextAa, ThreadsLogo, TiktokLogo, Translate, TrendUp, UsersThree, VideoCamera, Waveform, Wrench,
  XLogo, YoutubeLogo,
};

/** An agent or team icon. `name` is an icon key or a legacy emoji. */
export function Glyph({ name, className, weight = 'duotone', fallback }: { name?: string | null; className?: string; weight?: IconWeight; fallback?: string }) {
  const C = REGISTRY[iconKey(name, fallback)] ?? Robot;
  return <C className={className} weight={weight} />;
}

/** A tinted square with the icon, used as an avatar for agents and teams. */
export function GlyphTile({ name, color, size = 'md', fallback, className }: { name?: string | null; color?: string; size?: 'sm' | 'md' | 'lg'; fallback?: string; className?: string }) {
  const c = color || '#a1a1aa';
  return (
    <span
      className={cx(
        'grid shrink-0 place-items-center rounded-lg ring-1 ring-inset',
        size === 'sm' && 'size-6 [&_svg]:size-3.5 rounded-md',
        size === 'md' && 'size-8 [&_svg]:size-[18px]',
        size === 'lg' && 'size-10 [&_svg]:size-[22px] rounded-xl',
        className,
      )}
      style={{ background: `${c}1f`, color: c, ['--tw-ring-color' as string]: `${c}33` }}
    >
      <Glyph name={name} fallback={fallback} />
    </span>
  );
}

/** Button that opens a searchable grid of icons. */
export function GlyphPicker({ value, color, onChange, fallback, size = 'md' }: { value?: string; color?: string; onChange: (key: string) => void; fallback?: string; size?: 'md' | 'lg' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const keys = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? ICON_KEYS.filter((k) => k.toLowerCase().includes(t) || ICON_KEYWORDS[k].includes(t)) : ICON_KEYS;
  }, [q]);
  const current = iconKey(value, fallback);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} title="Change icon" className="rounded-lg transition-transform hover:scale-105">
        <GlyphTile name={value} color={color} size={size} fallback={fallback} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="fade-up absolute left-0 top-12 z-30 w-[284px] rounded-xl border border-line-2 bg-panel-2 p-2 shadow-pop">
            <div className="relative mb-2">
              <Search className="absolute left-2 top-2 size-4 text-ink-3" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search icons…"
                className="h-8 w-full rounded-md border border-line bg-bg pl-7 pr-2 text-[12.5px] placeholder:text-ink-3 focus:border-accent/60 focus:outline-none"
              />
            </div>
            <div className="grid max-h-[216px] grid-cols-8 gap-0.5 overflow-y-auto">
              {keys.map((k) => {
                const C = REGISTRY[k];
                return (
                  <button
                    key={k}
                    type="button"
                    title={k.replace(/([a-z])([A-Z])/g, '$1 $2')}
                    onClick={() => {
                      onChange(k);
                      setOpen(false);
                      setQ('');
                    }}
                    className={cx('grid size-8 place-items-center rounded-md text-ink-2 hover:bg-white/[0.08] hover:text-ink', k === current && 'bg-accent/15 text-accent')}
                  >
                    {C && <C className="size-[18px]" weight="duotone" />}
                  </button>
                );
              })}
              {keys.length === 0 && <div className="col-span-8 py-3 text-center text-[12px] text-ink-3">No match</div>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
