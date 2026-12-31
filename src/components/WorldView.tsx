import { useEffect, useState } from 'react';
import { ArrowRight, Globe2, Plus, Trash2 } from 'lucide-react';
import { generateId } from '../lib/novelUtils';
import {
  WORLD_CATEGORIES,
  WORLD_LIMITS,
  type WorldCategory,
  type WorldEntry,
} from '../types/novel';

interface WorldViewProps {
  novelId: string;
  ownerId: string;
  entries: WorldEntry[];
  onSaveEntry: (entry: WorldEntry, isNew: boolean) => Promise<void> | void;
  onDeleteEntry: (worldId: string) => Promise<void> | void;
  onNextStep: () => void;
}

export function WorldView({
  novelId,
  ownerId,
  entries,
  onSaveEntry,
  onDeleteEntry,
  onNextStep,
}: WorldViewProps) {
  const [filterCategory, setFilterCategory] = useState<'Todas' | WorldCategory>('Todas');
  const sorted = [...entries]
    .sort((a, b) => a.order - b.order)
    .filter((item) =>
      filterCategory === 'Todas' ? true : item.category === filterCategory,
    );

  const [selectedId, setSelectedId] = useState<string | null>(sorted[0]?.id ?? null);
  const [draft, setDraft] = useState<WorldEntry | null>(sorted[0] ?? null);
  const [isNew, setIsNew] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!isNew) {
      const found = sorted.find((e) => e.id === selectedId) ?? sorted[0] ?? null;
      setSelectedId(found?.id ?? null);
      setDraft(found);
      setConfirmDelete(false);
    }
  }, [entries, filterCategory, selectedId, isNew]);

  const handleStartNew = () => {
    const now = Date.now();
    const blank: WorldEntry = {
      id: generateId('wld'),
      ownerId,
      novelId,
      title: '',
      category:
        filterCategory === 'Todas' ? 'Sistema de Poder / Magia' : filterCategory,
      sensoryDetails: '',
      rulesLimits: '',
      plotImpact: '',
      order: entries.length,
      createdAt: now,
      updatedAt: now,
    };
    setIsNew(true);
    setSelectedId(blank.id);
    setDraft(blank);
    setConfirmDelete(false);
    setSaveFeedback(null);
  };

  const handleSelect = (entry: WorldEntry) => {
    setIsNew(false);
    setSelectedId(entry.id);
    setDraft(entry);
    setConfirmDelete(false);
    setSaveFeedback(null);
  };

  const handleSave = async () => {
    if (!draft) return;
    const toSave: WorldEntry = {
      ...draft,
      title: draft.title.trim() || 'Ficha de mundo sin título',
      updatedAt: Date.now(),
    };
    await onSaveEntry(toSave, isNew);
    setIsNew(false);
    setSelectedId(toSave.id);
    setDraft(toSave);
    setSaveFeedback('Ficha guardada');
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
    await onDeleteEntry(draft.id);
    setConfirmDelete(false);
    setSaveFeedback(null);
  };

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-zinc-200">
        <div>
          <p className="text-xs font-medium text-[#C81E3A]">
            Paso 3 de 5 · Biblia de mundo
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#141413] mt-1">
            Reglas, escenarios y atmósfera
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleStartNew}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#C81E3A] text-white rounded-lg hover:bg-[#AD1832] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva ficha</span>
          </button>
          <button
            type="button"
            onClick={onNextStep}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <span>Paso 4: Escaleta</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-white border border-zinc-200 rounded-xl w-fit">
        {(['Todas', ...WORLD_CATEGORIES] as const).map((cat) => {
          const active = filterCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#141413] text-white'
                  : 'text-zinc-600 hover:text-[#141413] hover:bg-zinc-50'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left List */}
        <aside className="lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between text-xs text-zinc-500 px-1">
            <span>Fichas de mundo</span>
            <span className="font-mono-num">{entries.length} / 100</span>
          </div>

          {sorted.length === 0 && !isNew ? (
            <div className="bg-white border border-zinc-200 rounded-xl p-6 text-center space-y-3">
              <Globe2 className="w-7 h-7 text-zinc-400 mx-auto" />
              <p className="text-sm font-medium text-[#141413]">
                Sin fichas en esta vista
              </p>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Documenta sistemas de magia, lugares clave, facciones o leyes sociales
                que condicionen las decisiones de los personajes.
              </p>
              <button
                type="button"
                onClick={handleStartNew}
                className="px-4 py-2 text-xs font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                Crear ficha de mundo
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {sorted.map((entry, idx) => {
                const active = !isNew && draft?.id === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => handleSelect(entry)}
                    className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'bg-white border-[#C81E3A]'
                        : 'bg-white border-zinc-200 hover:border-zinc-300'
                    }`}
                  >
                    <p className="text-xs text-zinc-500 truncate">
                      <span className="font-mono-num">
                        {String(idx + 1).padStart(2, '0')}
                      </span>{' '}
                      · {entry.category}
                    </p>
                    <p className="font-display text-lg font-semibold text-[#141413] mt-0.5 truncate">
                      {entry.title}
                    </p>
                    {entry.rulesLimits && (
                      <p className="text-xs text-zinc-600 mt-1 line-clamp-1">
                        {entry.rulesLimits}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Right Detail Editor */}
        <section className="lg:col-span-8">
          {draft ? (
            <div className="bg-white border border-zinc-200 rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-zinc-200">
                <div>
                  <p className="text-xs text-zinc-500">
                    {isNew ? 'Nueva ficha de mundo' : 'Editando ficha'}
                  </p>
                  <h2 className="font-display text-2xl font-semibold text-[#141413] mt-0.5">
                    {draft.title || 'Ficha sin título'}
                  </h2>
                </div>

                <div className="flex items-center gap-3">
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
                    Guardar ficha
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor="world-title"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Título del elemento
                  </label>
                  <input
                    id="world-title"
                    type="text"
                    maxLength={WORLD_LIMITS.TITLE_MAX}
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    placeholder="Ej. La Hora Muerta (23:59)"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="world-category"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Categoría
                  </label>
                  <select
                    id="world-category"
                    value={draft.category}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        category: e.target.value as WorldCategory,
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  >
                    {WORLD_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="world-sensory"
                    className="text-sm font-medium text-[#141413]"
                  >
                    Detalles sensoriales (luz, sonido, olor, textura)
                  </label>
                  <span className="font-mono-num text-xs text-zinc-400">
                    {draft.sensoryDetails.length}/{WORLD_LIMITS.SENSORY_MAX}
                  </span>
                </div>
                <textarea
                  id="world-sensory"
                  rows={3}
                  maxLength={WORLD_LIMITS.SENSORY_MAX}
                  value={draft.sensoryDetails}
                  onChange={(e) =>
                    setDraft({ ...draft, sensoryDetails: e.target.value })
                  }
                  placeholder="Cómo se percibe en escena: sonidos ambientales, colores dominantes, temperatura..."
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="world-rules"
                    className="text-sm font-medium text-[#141413]"
                  >
                    Reglas, costes y límites estrictos
                  </label>
                  <span className="font-mono-num text-xs text-zinc-400">
                    {draft.rulesLimits.length}/{WORLD_LIMITS.RULES_MAX}
                  </span>
                </div>
                <textarea
                  id="world-rules"
                  rows={3}
                  maxLength={WORLD_LIMITS.RULES_MAX}
                  value={draft.rulesLimits}
                  onChange={(e) =>
                    setDraft({ ...draft, rulesLimits: e.target.value })
                  }
                  placeholder="Qué está prohibido, cuál es el precio de uso, qué excepciones existen..."
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="world-impact"
                    className="text-sm font-medium text-[#141413]"
                  >
                    Impacto directo en la trama
                  </label>
                  <span className="font-mono-num text-xs text-zinc-400">
                    {draft.plotImpact.length}/{WORLD_LIMITS.IMPACT_MAX}
                  </span>
                </div>
                <textarea
                  id="world-impact"
                  rows={3}
                  maxLength={WORLD_LIMITS.IMPACT_MAX}
                  value={draft.plotImpact}
                  onChange={(e) =>
                    setDraft({ ...draft, plotImpact: e.target.value })
                  }
                  placeholder="¿Cómo complica las decisiones de los capítulos o eleva la tensión del Volumen 1?"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                />
              </div>
            </div>
          ) : (
            <div className="bg-white border border-zinc-200 rounded-xl p-10 text-center space-y-3">
              <p className="font-display text-xl text-[#141413]">
                Selecciona o crea una ficha de mundo
              </p>
              <p className="text-sm text-zinc-500">
                Mantén tus reglas coherentes y consúltalas directamente desde el editor de manuscrito.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
