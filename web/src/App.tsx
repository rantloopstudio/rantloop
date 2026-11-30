import { useState } from 'react';
import {
  LayoutDashboard,
  Sparkles,
  Video,
  FileText,
  Film,
  Music,
  History,
  Settings,
  type LucideIcon,
} from 'lucide-react';

type Page = { id: string; label: string; icon: LucideIcon; phase: number };

const pages: Page[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, phase: 2 },
  { id: 'generate', label: 'Generate', icon: Sparkles, phase: 3 },
  { id: 'library', label: 'Video Library', icon: Video, phase: 2 },
  { id: 'scripts', label: 'Scripts', icon: FileText, phase: 3 },
  { id: 'footage', label: 'Footage Library', icon: Film, phase: 2 },
  { id: 'music', label: 'Music Library', icon: Music, phase: 2 },
  { id: 'publishing', label: 'Publishing History', icon: History, phase: 5 },
  { id: 'settings', label: 'Settings', icon: Settings, phase: 2 },
];

export default function App() {
  const [activeId, setActiveId] = useState('overview');
  const active = pages.find((p) => p.id === activeId) ?? pages[0];
  const Icon = active.icon;

  return (
    <div className="flex min-h-screen bg-neutral-950 text-neutral-100">
      <aside className="w-60 shrink-0 border-r border-neutral-800 bg-neutral-950 p-4">
        <div className="px-2 pb-6 pt-2 text-lg font-semibold tracking-tight text-white">RantLoop</div>
        <nav className="space-y-1">
          {pages.map(({ id, label, icon: NavIcon }) => (
            <button
              key={id}
              onClick={() => setActiveId(id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                id === activeId
                  ? 'bg-neutral-800 text-white'
                  : 'text-neutral-400 hover:bg-neutral-900 hover:text-white'
              }`}
            >
              <NavIcon size={16} />
              {label}
            </button>
          ))}
        </nav>
      </aside>

      <main className="flex-1 p-8">
        <div className="flex items-center gap-3">
          <Icon size={22} className="text-neutral-400" />
          <h1 className="text-2xl font-semibold text-white">{active.label}</h1>
        </div>
        <div className="mt-6 max-w-2xl rounded-2xl border border-neutral-800 bg-neutral-900 p-6">
          <p className="text-neutral-300">This page is not built yet.</p>
          <p className="mt-2 text-sm text-neutral-500">Planned for Phase {active.phase}. See PROJECT_STATUS.md.</p>
        </div>
      </main>
    </div>
  );
}
