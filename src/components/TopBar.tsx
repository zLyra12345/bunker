import type { User } from 'firebase/auth';
import type { WorkspaceView } from '../types/novel';

interface TopBarProps {
  activeView: WorkspaceView;
  onNavigate: (view: WorkspaceView) => void;
  user: User | null;
  hasActiveNovel: boolean;
  onSignIn: () => void;
  onCreateNovel: () => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceView; label: string }> = [
  { id: 'library', label: 'Biblioteca' },
  { id: 'premise', label: 'Premisa' },
  { id: 'characters', label: 'Personajes' },
  { id: 'world', label: 'Mundo' },
  { id: 'outline', label: 'Escaleta' },
  { id: 'generator', label: 'Estudio IA' },
  { id: 'manuscript', label: 'Manuscrito' },
];

export function TopBar({
  activeView,
  onNavigate,
  user,
  hasActiveNovel,
  onSignIn,
  onCreateNovel,
}: TopBarProps) {
  const isDarkStudio = activeView === 'manuscript';

  return (
    <header
      className={`sticky top-0 z-40 border-b backdrop-blur-md transition-colors duration-200 ${
        isDarkStudio
          ? 'bg-[#101116]/90 border-white/10 text-zinc-100'
          : 'bg-[#F8F8F6]/95 border-zinc-200 text-[#141413]'
      }`}
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Brand wordmark (single text element) */}
        <button
          type="button"
          onClick={() => onNavigate('library')}
          className={`font-display text-xl font-semibold tracking-tight whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#C81E3A] ${
            isDarkStudio ? 'text-zinc-100' : 'text-[#141413]'
          }`}
        >
          BunkoTaller
        </button>

        {/* Zone 2: Navigation links */}
        <nav
          aria-label="Navegación principal"
          className="flex items-center gap-4 lg:gap-6 overflow-x-auto no-scrollbar"
        >
          {NAV_ITEMS.map((item) => {
            const isCurrent = activeView === item.id;
            const disabled = item.id !== 'library' && !hasActiveNovel;
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => onNavigate(item.id)}
                className={`relative py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#C81E3A] ${
                  isCurrent
                    ? isDarkStudio
                      ? 'text-white'
                      : 'text-[#141413]'
                    : isDarkStudio
                      ? 'text-zinc-400 hover:text-zinc-100'
                      : 'text-zinc-500 hover:text-[#141413]'
                }`}
              >
                {item.label}
                {isCurrent && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 -bottom-[2px] h-[2px] bg-[#C81E3A]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onCreateNovel}
              className="px-4 py-2 text-xs sm:text-sm font-medium rounded-lg bg-[#C81E3A] text-white hover:bg-[#AD1832] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C81E3A]"
            >
              Nueva Novela
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C81E3A] ${
                isDarkStudio
                  ? 'bg-zinc-100 text-[#141413] hover:bg-white'
                  : 'bg-[#141413] text-white hover:bg-zinc-800'
              }`}
            >
              Entrar con Google
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
