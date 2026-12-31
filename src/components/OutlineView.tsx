import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Layers,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { build8ChapterTemplate, generateId } from '../lib/novelUtils';
import {
  CHAPTER_LIMITS,
  CHAPTER_STATUSES,
  CHAPTER_STATUS_LABELS,
  NOVEL_LIMITS,
  type ChapterItem,
  type ChapterStatus,
  type CharacterSheet,
} from '../types/novel';

interface OutlineViewProps {
  novelId: string;
  ownerId: string;
  chapters: ChapterItem[];
  characters: CharacterSheet[];
  onSaveChapter: (chapter: ChapterItem, isNew: boolean) => Promise<void> | void;
  onDeleteChapter: (chapterId: string) => Promise<void> | void;
  onReorderChapters: (reordered: ChapterItem[]) => Promise<void> | void;
  onApplyTemplate: (newChapters: ChapterItem[]) => Promise<void> | void;
  onImportChaptersMarkdown: (file: File) => void;
  onOpenInManuscript: (chapterId: string) => void;
}

export function OutlineView({
  novelId,
  ownerId,
  chapters,
  characters,
  onSaveChapter,
  onDeleteChapter,
  onReorderChapters,
  onApplyTemplate,
  onImportChaptersMarkdown,
  onOpenInManuscript,
}: OutlineViewProps) {
  const sorted = [...chapters].sort((a, b) => a.order - b.order);
  const sortedChars = [...characters].sort((a, b) => a.order - b.order);

  const [selectedId, setSelectedId] = useState<string | null>(sorted[0]?.id ?? null);
  const [draft, setDraft] = useState<ChapterItem | null>(sorted[0] ?? null);
  const [isNew, setIsNew] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onImportChaptersMarkdown(file);
    }
    event.target.value = '';
  };

  useEffect(() => {
    if (!isNew) {
      const found = sorted.find((c) => c.id === selectedId) ?? sorted[0] ?? null;
      setSelectedId(found?.id ?? null);
      setDraft(found);
      setConfirmDelete(false);
    }
  }, [chapters, selectedId, isNew]);

  const handleStartNew = () => {
    if (sorted.length >= NOVEL_LIMITS.MAX_CHAPTERS) {
      setLimitNotice(`Alcanzaste el máximo de ${NOVEL_LIMITS.MAX_CHAPTERS} capítulos por volumen.`);
      return;
    }
    setLimitNotice(null);
    const now = Date.now();
    const lead = sortedChars[0];
    const blank: ChapterItem = {
      id: generateId('chap'),
      ownerId,
      novelId,
      actPhase: `Acto · Capítulo ${sorted.length + 1}`,
      title: '',
      povCharacterId: lead?.id ?? '',
      povCharacterName: lead?.name ?? '',
      sceneGoal: '',
      conflict: '',
      cliffhanger: '',
      status: 'idea',
      wordGoal: 4000,
      content: '',
      wordCount: 0,
      order: sorted.length,
      createdAt: now,
      updatedAt: now,
    };
    setIsNew(true);
    setSelectedId(blank.id);
    setDraft(blank);
    setConfirmDelete(false);
    setSaveFeedback(null);
  };

  const handleApply8ChapterTemplate = async () => {
    if (sorted.length + 8 > NOVEL_LIMITS.MAX_CHAPTERS) {
      setLimitNotice(
        `Solo puedes añadir ${NOVEL_LIMITS.MAX_CHAPTERS - sorted.length} capítulos más (límite de ${NOVEL_LIMITS.MAX_CHAPTERS}).`,
      );
      return;
    }
    setLimitNotice(null);
    const generated = build8ChapterTemplate(
      novelId,
      ownerId,
      sortedChars,
      sorted.length,
    );
    await onApplyTemplate(generated);
    setIsNew(false);
    setSelectedId(generated[0]?.id ?? null);
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= sorted.length) return;
    const copy = [...sorted];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIndex, 0, moved);
    const normalized = copy.map((item, idx) => ({
      ...item,
      order: idx,
      updatedAt: Date.now(),
    }));
    await onReorderChapters(normalized);
  };

  const handleSave = async () => {
    if (!draft) return;
    const toSave: ChapterItem = {
      ...draft,
      title: draft.title.trim() || 'Capítulo sin título',
      wordGoal: Math.min(
        CHAPTER_LIMITS.WORD_GOAL_MAX,
        Math.max(CHAPTER_LIMITS.WORD_GOAL_MIN, Math.round(draft.wordGoal || 1000)),
      ),
      updatedAt: Date.now(),
    };
    await onSaveChapter(toSave, isNew);
    setIsNew(false);
    setSelectedId(toSave.id);
    setDraft(toSave);
    setSaveFeedback('Capítulo guardado');
    window.setTimeout(() => setSaveFeedback(null), 2200);
  };

  const handleDelete = async () => {
    if (!draft) return;
    if (isNew) {
      setIsNew(false);
      const fallback = sorted[0] ?? null;
      setSelectedId(fallback?.id ?? null);
      setDraft(fallback);
      return;
    }
    await onDeleteChapter(draft.id);
    setConfirmDelete(false);
    setSaveFeedback(null);
  };

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-zinc-200">
        <div>
          <p className="text-xs font-medium text-[#C81E3A]">
            Paso 4 de 5 · Escaleta estructural
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#141413] mt-1">
            Mapa de capítulos y ritmo narrativo
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={importInputRef}
            type="file"
            accept=".pdf,.md,.markdown,.txt"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-white border border-zinc-200 text-[#141413] rounded-lg hover:bg-zinc-50 transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4 text-[#C81E3A]" />
            <span>Importar (.pdf / .md)</span>
          </button>

          <button
            type="button"
            onClick={handleApply8ChapterTemplate}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-white border border-zinc-200 text-[#141413] rounded-lg hover:bg-zinc-50 transition-colors cursor-pointer"
          >
            <Layers className="w-4 h-4 text-[#C81E3A]" />
            <span>Aplicar plantilla de 8 capítulos</span>
          </button>

          <button
            type="button"
            onClick={handleStartNew}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#C81E3A] text-white rounded-lg hover:bg-[#AD1832] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo capítulo</span>
          </button>

          {draft && !isNew && (
            <button
              type="button"
              onClick={() => onOpenInManuscript(draft.id)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <span>Paso 5: Manuscrito</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {limitNotice && (
        <div className="bg-white border border-[#C81E3A] text-[#C81E3A] text-xs font-medium rounded-xl px-4 py-3">
          {limitNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Reorderable Chapter List */}
        <aside className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between text-xs text-zinc-500 px-1">
            <span>Orden de capítulos</span>
            <span className="font-mono-num">
              {sorted.length} / {NOVEL_LIMITS.MAX_CHAPTERS}
            </span>
          </div>

          {sorted.length === 0 && !isNew ? (
            <div className="bg-white border border-zinc-200 rounded-xl p-6 text-center space-y-3">
              <BookOpen className="w-7 h-7 text-zinc-400 mx-auto" />
              <p className="text-sm font-medium text-[#141413]">
                Tu escaleta está vacía
              </p>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Aplica la plantilla clásica de 8 capítulos (Prólogo, 6 capítulos de
                arco y Epílogo) o añade capítulos uno a uno hasta {NOVEL_LIMITS.MAX_CHAPTERS}.
              </p>
              <button
                type="button"
                onClick={handleApply8ChapterTemplate}
                className="px-4 py-2 text-xs font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                Aplicar plantilla de 8 capítulos
              </button>
            </div>
          ) : (
            <div className="space-y-2 max-h-[680px] overflow-y-auto pr-1">
              {sorted.map((chap, idx) => {
                const active = !isNew && draft?.id === chap.id;
                return (
                  <div
                    key={chap.id}
                    className={`flex items-stretch rounded-xl border bg-white transition-colors ${
                      active ? 'border-[#C81E3A]' : 'border-zinc-200 hover:border-zinc-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setIsNew(false);
                        setSelectedId(chap.id);
                        setDraft(chap);
                        setConfirmDelete(false);
                        setSaveFeedback(null);
                      }}
                      className="flex-1 min-w-0 text-left p-3.5 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
                        <span className="truncate">
                          <span className="font-mono-num font-medium text-[#141413]">
                            {String(idx + 1).padStart(2, '0')}
                          </span>{' '}
                          · {chap.actPhase || 'Sin acto'}
                        </span>
                        <span className="font-mono-num shrink-0">
                          {CHAPTER_STATUS_LABELS[chap.status]}
                        </span>
                      </div>
                      <p className="font-display text-base font-semibold text-[#141413] truncate mt-1">
                        {chap.title}
                      </p>
                      <p className="text-xs text-zinc-500 mt-1 truncate">
                        POV: {chap.povCharacterName || 'Sin asignar'} ·{' '}
                        <span className="font-mono-num">
                          {chap.wordCount.toLocaleString('es-ES')} /{' '}
                          {chap.wordGoal.toLocaleString('es-ES')} pal.
                        </span>
                      </p>
                    </button>

                    <div className="flex flex-col border-l border-zinc-200 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMove(idx, -1)}
                        aria-label={`Subir capítulo ${chap.title}`}
                        className="flex-1 px-2.5 flex items-center justify-center text-zinc-500 hover:text-[#141413] hover:bg-zinc-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sorted.length - 1}
                        onClick={() => handleMove(idx, 1)}
                        aria-label={`Bajar capítulo ${chap.title}`}
                        className="flex-1 px-2.5 border-t border-zinc-200 flex items-center justify-center text-zinc-500 hover:text-[#141413] hover:bg-zinc-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Right Chapter Editor */}
        <section className="lg:col-span-7">
          {draft ? (
            <div className="bg-white border border-zinc-200 rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-zinc-200">
                <div>
                  <p className="text-xs text-zinc-500">
                    {isNew ? 'Nuevo capítulo en escaleta' : 'Editando escena de capítulo'}
                  </p>
                  <h2 className="font-display text-2xl font-semibold text-[#141413] mt-0.5">
                    {draft.title || 'Capítulo sin título'}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {saveFeedback && (
                    <span className="text-xs font-medium text-[#2F5D50]">
                      {saveFeedback}
                    </span>
                  )}

                  {confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDelete}
                        className="px-3 py-1.5 text-xs font-medium bg-[#C81E3A] text-white rounded-md hover:bg-[#AD1832] cursor-pointer"
                      >
                        Confirmar eliminación
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="px-2.5 py-1.5 text-xs text-zinc-600 hover:text-[#141413] cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        isNew ? handleDelete() : setConfirmDelete(true)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-zinc-200 text-zinc-600 rounded-lg hover:text-[#C81E3A] hover:border-[#C81E3A] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isNew ? 'Descartar' : 'Eliminar'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleSave}
                    className="px-4 py-2 text-xs sm:text-sm font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    Guardar capítulo
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor="chap-act"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Fase o acto
                  </label>
                  <input
                    id="chap-act"
                    type="text"
                    maxLength={CHAPTER_LIMITS.ACT_MAX}
                    value={draft.actPhase}
                    onChange={(e) => setDraft({ ...draft, actPhase: e.target.value })}
                    placeholder="Ej. Acto I · Planteamiento"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="chap-title"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Título del capítulo
                  </label>
                  <input
                    id="chap-title"
                    type="text"
                    maxLength={CHAPTER_LIMITS.TITLE_MAX}
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    placeholder="Ej. La última campanada del andén siete"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                <div>
                  <label
                    htmlFor="chap-pov"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    POV (Personaje)
                  </label>
                  <select
                    id="chap-pov"
                    value={draft.povCharacterId}
                    onChange={(e) => {
                      const char = sortedChars.find((c) => c.id === e.target.value);
                      setDraft({
                        ...draft,
                        povCharacterId: e.target.value,
                        povCharacterName: char ? char.name : '',
                      });
                    }}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  >
                    <option value="">Sin asignar</option>
                    {sortedChars.map((char) => (
                      <option key={char.id} value={char.id}>
                        {char.name} ({char.role})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="chap-status"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Estado
                  </label>
                  <select
                    id="chap-status"
                    value={draft.status}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        status: e.target.value as ChapterStatus,
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  >
                    {CHAPTER_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {CHAPTER_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="chap-goal"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Meta de palabras (100–20.000)
                  </label>
                  <input
                    id="chap-goal"
                    type="number"
                    min={CHAPTER_LIMITS.WORD_GOAL_MIN}
                    max={CHAPTER_LIMITS.WORD_GOAL_MAX}
                    step={100}
                    value={draft.wordGoal}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        wordGoal: Number(e.target.value),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono-num bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="chap-scene-goal"
                  className="block text-sm font-medium text-[#141413] mb-1.5"
                >
                  Objetivo de escena
                </label>
                <textarea
                  id="chap-scene-goal"
                  rows={2}
                  maxLength={CHAPTER_LIMITS.SCENE_GOAL_MAX}
                  value={draft.sceneGoal}
                  onChange={(e) => setDraft({ ...draft, sceneGoal: e.target.value })}
                  placeholder="¿Qué busca conseguir el POV en este capítulo y cómo avanza la trama?"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="chap-conflict"
                  className="block text-sm font-medium text-[#141413] mb-1.5"
                >
                  Conflicto u obstáculo principal
                </label>
                <textarea
                  id="chap-conflict"
                  rows={2}
                  maxLength={CHAPTER_LIMITS.CONFLICT_MAX}
                  value={draft.conflict}
                  onChange={(e) => setDraft({ ...draft, conflict: e.target.value })}
                  placeholder="¿Quién o qué se interpone en su camino durante esta escena?"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="chap-cliffhanger"
                  className="block text-sm font-medium text-[#141413] mb-1.5"
                >
                  Gancho final (cliffhanger)
                </label>
                <textarea
                  id="chap-cliffhanger"
                  rows={2}
                  maxLength={CHAPTER_LIMITS.CLIFFHANGER_MAX}
                  value={draft.cliffhanger}
                  onChange={(e) =>
                    setDraft({ ...draft, cliffhanger: e.target.value })
                  }
                  placeholder="¿Con qué revelación, giro o pregunta cierra el capítulo?"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                />
              </div>

              {!isNew && (
                <div className="pt-2 border-t border-zinc-200 flex items-center justify-between">
                  <span className="text-xs text-zinc-500 font-mono-num">
                    Redactado: {draft.wordCount.toLocaleString('es-ES')} palabras
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await handleSave();
                      onOpenInManuscript(draft.id);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C81E3A] hover:underline cursor-pointer"
                  >
                    <span>Abrir este capítulo en Manuscrito</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white border border-zinc-200 rounded-xl p-10 text-center space-y-3">
              <p className="font-display text-xl text-[#141413]">
                Selecciona o crea un capítulo
              </p>
              <p className="text-sm text-zinc-500">
                Organiza la estructura completa de tu volumen antes o durante la redacción.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
