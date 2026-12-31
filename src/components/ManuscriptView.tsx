import { useEffect, useRef, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  Plus,
  Save,
} from 'lucide-react';
import { MANUSCRIPT_ANIME_BG } from '../lib/covers';
import { countWords, generateId } from '../lib/novelUtils';
import { AudioPlayerBar } from './AudioPlayerBar';
import {
  CHAPTER_LIMITS,
  CHAPTER_STATUSES,
  CHAPTER_STATUS_LABELS,
  NOVEL_LIMITS,
  type ChapterItem,
  type ChapterStatus,
  type CharacterSheet,
  type Novel,
  type WorldEntry,
} from '../types/novel';

interface ManuscriptViewProps {
  novel: Novel;
  characters: CharacterSheet[];
  world: WorldEntry[];
  chapters: ChapterItem[];
  initialChapterId: string | null;
  onSaveChapterProse: (chapter: ChapterItem) => Promise<void> | void;
  onCreateQuickChapter: (chapter: ChapterItem) => Promise<void> | void;
  onExportMarkdown: () => void;
  onGoToOutline: () => void;
}

type SidebarTab = 'chapters' | 'scene' | 'cast' | 'world';

export function ManuscriptView({
  novel,
  characters,
  world,
  chapters,
  initialChapterId,
  onSaveChapterProse,
  onCreateQuickChapter,
  onExportMarkdown,
  onGoToOutline,
}: ManuscriptViewProps) {
  const sortedChapters = [...chapters].sort((a, b) => a.order - b.order);
  const sortedChars = [...characters].sort((a, b) => a.order - b.order);
  const sortedWorld = [...world].sort((a, b) => a.order - b.order);

  const [activeTab, setActiveTab] = useState<SidebarTab>('chapters');
  const [focusMode, setFocusMode] = useState(false);
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(
    initialChapterId ?? sortedChapters[0]?.id ?? null,
  );
  const [bgError, setBgError] = useState(false);

  const activeChapter =
    sortedChapters.find((c) => c.id === selectedChapterId) ??
    sortedChapters[0] ??
    null;

  const [content, setContent] = useState(activeChapter?.content ?? '');
  const [status, setStatus] = useState<ChapterStatus>(
    activeChapter?.status ?? 'borrador',
  );
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving'>('saved');
  const [autoPlayToken, setAutoPlayToken] = useState<number>(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const latestPayloadRef = useRef<{
    chapter: ChapterItem | null;
    content: string;
    status: ChapterStatus;
  }>({ chapter: activeChapter, content, status });

  // Keep latest ref synced
  useEffect(() => {
    latestPayloadRef.current = { chapter: activeChapter, content, status };
  }, [activeChapter, content, status]);

  // Switch chapter cleanly
  useEffect(() => {
    if (initialChapterId) {
      setSelectedChapterId(initialChapterId);
    }
  }, [initialChapterId]);

  useEffect(() => {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setContent(activeChapter?.content ?? '');
    setStatus(activeChapter?.status ?? 'borrador');
    setSaveState('saved');
  }, [activeChapter?.id]);

  // Clean up pending debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const persistNow = async (
    targetChapter: ChapterItem,
    nextContent: string,
    nextStatus: ChapterStatus,
  ) => {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setSaveState('saving');
    const safeText = nextContent.slice(0, CHAPTER_LIMITS.CONTENT_MAX);
    const updated: ChapterItem = {
      ...targetChapter,
      content: safeText,
      wordCount: countWords(safeText),
      status: nextStatus,
      updatedAt: Date.now(),
    };
    await onSaveChapterProse(updated);
    setSaveState('saved');
  };

  const handleContentChange = (nextContent: string) => {
    const trimmedToLimit = nextContent.slice(0, CHAPTER_LIMITS.CONTENT_MAX);
    setContent(trimmedToLimit);
    setSaveState('dirty');

    if (!activeChapter) return;
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    const targetChapter = activeChapter;
    const targetStatus = status;
    debounceTimerRef.current = window.setTimeout(() => {
      persistNow(targetChapter, trimmedToLimit, targetStatus);
    }, 1500);
  };

  const handleStatusChange = async (nextStatus: ChapterStatus) => {
    setStatus(nextStatus);
    if (!activeChapter) return;
    await persistNow(activeChapter, content, nextStatus);
  };

  const handleManualSave = async () => {
    if (!activeChapter) return;
    await persistNow(activeChapter, content, status);
  };

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      handleContentChange(content + snippet);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const next = content.slice(0, start) + snippet + content.slice(end);
    handleContentChange(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleAddChapter = async () => {
    if (sortedChapters.length >= NOVEL_LIMITS.MAX_CHAPTERS) return;
    if (activeChapter && saveState === 'dirty') {
      await persistNow(activeChapter, content, status);
    }
    const now = Date.now();
    const lead = sortedChars[0];
    const newChap: ChapterItem = {
      id: generateId('chap'),
      ownerId: novel.ownerId,
      novelId: novel.id,
      actPhase: `Capítulo ${sortedChapters.length + 1}`,
      title: `Capítulo ${sortedChapters.length + 1}`,
      povCharacterId: lead?.id ?? '',
      povCharacterName: lead?.name ?? '',
      sceneGoal: '',
      conflict: '',
      cliffhanger: '',
      status: 'borrador',
      wordGoal: 4000,
      content: '',
      wordCount: 0,
      order: sortedChapters.length,
      createdAt: now,
      updatedAt: now,
    };
    await onCreateQuickChapter(newChap);
    setSelectedChapterId(newChap.id);
  };

  const currentChapterWords = countWords(content);
  const liveVolumeWords = sortedChapters.reduce((sum, ch) => {
    if (activeChapter && ch.id === activeChapter.id) {
      return sum + currentChapterWords;
    }
    return sum + ch.wordCount;
  }, 0);

  const volumePct =
    novel.wordGoal > 0
      ? Math.min(100, Math.round((liveVolumeWords / novel.wordGoal) * 100))
      : 0;

  const activeIndex = activeChapter
    ? sortedChapters.findIndex((c) => c.id === activeChapter.id)
    : -1;
  const nextChapterWithText =
    activeIndex >= 0
      ? sortedChapters
          .slice(activeIndex + 1)
          .find((ch) => countWords(ch.content) > 0) ?? null
      : null;

  return (
    <div className="relative min-h-[calc(100vh-4rem)] bg-[#0E0F14] text-[#EDEAE2] overflow-hidden flex flex-col">
      {/* Pastel Anime Scenic Backdrop with Dark Atmospheric Scrim */}
      {!bgError && (
        <img
          src={MANUSCRIPT_ANIME_BG}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setBgError(true)}
          className="fixed inset-0 w-full h-full object-cover object-center pointer-events-none select-none opacity-45"
        />
      )}
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-gradient-to-b from-[#0E0F14]/82 via-[#12131B]/78 to-[#0B0C10]/90 backdrop-blur-[2px] pointer-events-none"
      />

      {/* Minimalist Studio Toolbar */}
      <div className="relative z-10 border-b border-white/10 bg-[#12131A]/75 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setFocusMode((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {focusMode ? (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Mostrar panel</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Modo enfoque</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!activeChapter}
              onClick={() => insertAtCursor('— ')}
              title="Insertar raya de diálogo"
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10 transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
            >
              — Raya
            </button>

            <button
              type="button"
              disabled={!activeChapter}
              onClick={() => insertAtCursor('\n\n* * *\n\n')}
              title="Insertar salto de escena"
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10 transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
            >
              * * * Salto
            </button>
          </div>

          {/* Live Word Counters & Progress */}
          <div className="flex items-center gap-5 text-xs">
            {activeChapter && (
              <div className="hidden sm:flex items-center gap-2 text-zinc-300">
                <span>Capítulo:</span>
                <span className="font-mono-num text-[#F6D5DF] font-medium">
                  {currentChapterWords.toLocaleString('es-ES')} /{' '}
                  {activeChapter.wordGoal.toLocaleString('es-ES')}
                </span>
              </div>
            )}

            <div className="flex items-center gap-2.5">
              <span className="text-zinc-400">Volumen:</span>
              <span className="font-mono-num text-zinc-100 font-medium">
                {liveVolumeWords.toLocaleString('es-ES')} /{' '}
                {novel.wordGoal.toLocaleString('es-ES')}
              </span>
              <div className="w-20 h-1.5 bg-white/10 rounded-full overflow-hidden hidden md:block">
                <div
                  className="h-full bg-[#E598AA] transition-all duration-200"
                  style={{ width: `${volumePct}%` }}
                />
              </div>
              <span className="font-mono-num text-zinc-400">{volumePct}%</span>
            </div>
          </div>

          {/* Save & Export Actions */}
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-mono-num text-zinc-400">
              {saveState === 'saving'
                ? 'Guardando...'
                : saveState === 'dirty'
                  ? 'Sin guardar'
                  : 'Guardado'}
            </span>

            <button
              type="button"
              disabled={!activeChapter || saveState === 'saving'}
              onClick={handleManualSave}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/10 border border-white/15 text-white hover:bg-white/20 transition-colors disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Guardar ahora</span>
            </button>

            <button
              type="button"
              onClick={onExportMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#C81E3A] text-white hover:bg-[#AD1832] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar (.md)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto flex min-h-0">
        {/* Left Reference Sidebar (4 tabs) */}
        {!focusMode && (
          <aside className="w-80 xl:w-96 shrink-0 border-r border-white/10 bg-[#12131B]/78 backdrop-blur-md flex flex-col max-h-[calc(100vh-7.5rem)]">
            <div className="grid grid-cols-4 border-b border-white/10 p-1.5 gap-1">
              {(
                [
                  { id: 'chapters', label: 'Capítulos' },
                  { id: 'scene', label: 'Escena' },
                  { id: 'cast', label: 'Elenco' },
                  { id: 'world', label: 'Mundo' },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white/15 text-white'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {activeTab === 'chapters' && (
                <>
                  <div className="flex items-center justify-between text-xs text-zinc-400 pb-1">
                    <span>Índice ({sortedChapters.length}/{NOVEL_LIMITS.MAX_CHAPTERS})</span>
                    {sortedChapters.length < NOVEL_LIMITS.MAX_CHAPTERS && (
                      <button
                        type="button"
                        onClick={handleAddChapter}
                        className="inline-flex items-center gap-1 text-[#F6D5DF] hover:text-white cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Añadir</span>
                      </button>
                    )}
                  </div>

                  {sortedChapters.length === 0 ? (
                    <div className="p-4 rounded-lg border border-white/10 bg-white/5 text-xs text-zinc-300 space-y-3">
                      <p>No hay capítulos en la escaleta todavía.</p>
                      <button
                        type="button"
                        onClick={handleAddChapter}
                        className="px-3 py-1.5 rounded-md bg-[#C81E3A] text-white font-medium cursor-pointer"
                      >
                        Crear Capítulo 1
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {sortedChapters.map((chap, idx) => {
                        const isSelected = activeChapter?.id === chap.id;
                        const wc = isSelected ? currentChapterWords : chap.wordCount;
                        return (
                          <button
                            key={chap.id}
                            type="button"
                            onClick={async () => {
                              if (
                                activeChapter &&
                                activeChapter.id !== chap.id &&
                                saveState === 'dirty'
                              ) {
                                await persistNow(activeChapter, content, status);
                              }
                              setSelectedChapterId(chap.id);
                            }}
                            className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                              isSelected
                                ? 'border-[#E598AA]/70 bg-white/10 text-white'
                                : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07]'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[11px] text-zinc-400">
                              <span className="truncate">
                                <span className="font-mono-num">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>{' '}
                                · {chap.actPhase || 'Capítulo'}
                              </span>
                              <span className="font-mono-num shrink-0">
                                {wc.toLocaleString('es-ES')} pal.
                              </span>
                            </div>
                            <p className="font-display text-sm font-medium mt-1 truncate">
                              {chap.title}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {activeTab === 'scene' && (
                <div className="space-y-4 text-xs">
                  {activeChapter ? (
                    <>
                      <div className="p-3.5 rounded-lg border border-white/10 bg-white/5 space-y-2">
                        <p className="text-zinc-400">Estado del capítulo</p>
                        <select
                          value={status}
                          onChange={(e) =>
                            handleStatusChange(e.target.value as ChapterStatus)
                          }
                          className="w-full px-3 py-2 rounded-md bg-[#191B24] border border-white/15 text-zinc-100 focus:outline-none focus:border-[#E598AA]"
                        >
                          {CHAPTER_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {CHAPTER_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="p-3.5 rounded-lg border border-white/10 bg-white/5 space-y-2.5">
                        <div>
                          <p className="text-zinc-400">Punto de vista (POV)</p>
                          <p className="text-zinc-100 font-medium mt-0.5">
                            {activeChapter.povCharacterName || 'Sin personaje asignado'}
                          </p>
                        </div>

                        <div>
                          <p className="text-zinc-400">Objetivo de escena</p>
                          <p className="text-zinc-200 leading-relaxed mt-0.5">
                            {activeChapter.sceneGoal || 'No definido aún.'}
                          </p>
                        </div>

                        <div>
                          <p className="text-zinc-400">Conflicto</p>
                          <p className="text-zinc-200 leading-relaxed mt-0.5">
                            {activeChapter.conflict || 'No definido aún.'}
                          </p>
                        </div>

                        <div>
                          <p className="text-zinc-400">Gancho final</p>
                          <p className="text-[#F6D5DF] leading-relaxed mt-0.5">
                            {activeChapter.cliffhanger || 'No definido aún.'}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={onGoToOutline}
                        className="w-full py-2 text-xs font-medium rounded-lg border border-white/15 text-zinc-300 hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        Editar escena en Escaleta
                      </button>
                    </>
                  ) : (
                    <p className="text-zinc-400">
                      Selecciona un capítulo para consultar su guía de escena.
                    </p>
                  )}
                </div>
              )}

              {activeTab === 'cast' && (
                <div className="space-y-3">
                  {sortedChars.length === 0 ? (
                    <p className="text-xs text-zinc-400">
                      No hay fichas de personajes en este proyecto.
                    </p>
                  ) : (
                    sortedChars.map((char) => (
                      <div
                        key={char.id}
                        className="p-3.5 rounded-lg border border-white/10 bg-white/5 space-y-1.5"
                      >
                        <p className="text-[11px] text-[#F6D5DF]">{char.role}</p>
                        <p className="font-display text-base font-medium text-white">
                          {char.name}
                        </p>
                        {char.quirkTrait && (
                          <p className="text-xs text-zinc-300 leading-relaxed">
                            <span className="text-zinc-400">Rasgo:</span>{' '}
                            {char.quirkTrait}
                          </p>
                        )}
                        {char.ability && (
                          <p className="text-xs text-zinc-300 leading-relaxed">
                            <span className="text-zinc-400">Habilidad:</span>{' '}
                            {char.ability}
                          </p>
                        )}
                        {char.surfaceDesire && (
                          <p className="text-xs text-zinc-300 leading-relaxed">
                            <span className="text-zinc-400">Deseo:</span>{' '}
                            {char.surfaceDesire}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'world' && (
                <div className="space-y-3">
                  {sortedWorld.length === 0 ? (
                    <p className="text-xs text-zinc-400">
                      No hay fichas de mundo registradas todavía.
                    </p>
                  ) : (
                    sortedWorld.map((entry) => (
                      <div
                        key={entry.id}
                        className="p-3.5 rounded-lg border border-white/10 bg-white/5 space-y-1.5"
                      >
                        <p className="text-[11px] text-[#D2E3DC]">
                          {entry.category}
                        </p>
                        <p className="font-display text-base font-medium text-white">
                          {entry.title}
                        </p>
                        {entry.sensoryDetails && (
                          <p className="text-xs text-zinc-300 leading-relaxed">
                            <span className="text-zinc-400">Atmósfera:</span>{' '}
                            {entry.sensoryDetails}
                          </p>
                        )}
                        {entry.rulesLimits && (
                          <p className="text-xs text-zinc-300 leading-relaxed">
                            <span className="text-zinc-400">Reglas:</span>{' '}
                            {entry.rulesLimits}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* Centered 68ch Serif Writing Canvas */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-10 py-10 sm:py-12">
          {activeChapter ? (
            <div className="w-full max-w-[68ch] mx-auto bg-[#15161E]/72 backdrop-blur-md border border-white/10 rounded-2xl px-6 sm:px-12 py-10 sm:py-12">
              <header className="pb-6 mb-8 border-b border-white/10 space-y-2">
                <p className="text-xs text-[#E598AA] tracking-wide">
                  {activeChapter.actPhase || 'Manuscrito'} · POV:{' '}
                  {activeChapter.povCharacterName || 'Sin asignar'}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#F7F4EC] leading-snug">
                  {activeChapter.title}
                </h1>
              </header>

              <div className="mb-8">
                <AudioPlayerBar
                  text={content}
                  chapterTitle={activeChapter.title}
                  chapterKey={activeChapter.id}
                  theme="dark"
                  hasNextChapter={Boolean(nextChapterWithText)}
                  autoPlayToken={autoPlayToken}
                  onNextChapter={() => {
                    if (!nextChapterWithText) return;
                    setSelectedChapterId(nextChapterWithText.id);
                    setAutoPlayToken((n) => n + 1);
                  }}
                />
              </div>

              <textarea
                ref={textareaRef}
                aria-label={`Texto del capítulo ${activeChapter.title}`}
                value={content}
                onChange={(e) => handleContentChange(e.target.value)}
                placeholder="Comienza a escribir la escena aquí. Usa — para diálogos y * * * para saltos de escena..."
                rows={22}
                className="w-full min-h-[58vh] bg-transparent border-0 text-[#EFECE4] placeholder:text-zinc-500 manuscript-prose text-[17px] sm:text-[18px] leading-[1.85] tracking-[0.005em] focus:outline-none resize-none"
              />
            </div>
          ) : (
            <div className="w-full max-w-[68ch] mx-auto bg-[#15161E]/80 backdrop-blur-md border border-white/10 rounded-2xl p-10 text-center space-y-4">
              <h1 className="font-display text-2xl font-semibold text-[#F7F4EC]">
                Crea tu primer capítulo para empezar a escribir
              </h1>
              <p className="text-sm text-zinc-300 leading-relaxed max-w-md mx-auto">
                Añade un capítulo aquí o configura tu arco completo de 8 capítulos en la
                escaleta.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleAddChapter}
                  className="px-4 py-2 text-xs sm:text-sm font-medium bg-[#C81E3A] text-white rounded-lg hover:bg-[#AD1832] transition-colors cursor-pointer"
                >
                  Crear Capítulo 1
                </button>
                <button
                  type="button"
                  onClick={onGoToOutline}
                  className="px-4 py-2 text-xs sm:text-sm font-medium border border-white/15 text-zinc-200 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Ir a Escaleta
                </button>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
