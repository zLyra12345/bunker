import { useEffect, useState } from 'react';
import { ArrowRight, Plus, Trash2, UserRound } from 'lucide-react';
import { generateId } from '../lib/novelUtils';
import {
  CHARACTER_LIMITS,
  CHARACTER_ROLES,
  type CharacterRole,
  type CharacterSheet,
} from '../types/novel';

interface CharactersViewProps {
  novelId: string;
  ownerId: string;
  characters: CharacterSheet[];
  onSaveCharacter: (char: CharacterSheet, isNew: boolean) => Promise<void> | void;
  onDeleteCharacter: (characterId: string) => Promise<void> | void;
  onNextStep: () => void;
}

export function CharactersView({
  novelId,
  ownerId,
  characters,
  onSaveCharacter,
  onDeleteCharacter,
  onNextStep,
}: CharactersViewProps) {
  const sorted = [...characters].sort((a, b) => a.order - b.order);
  const [selectedId, setSelectedId] = useState<string | null>(sorted[0]?.id ?? null);
  const [draft, setDraft] = useState<CharacterSheet | null>(sorted[0] ?? null);
  const [isNew, setIsNew] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!isNew) {
      const found = sorted.find((c) => c.id === selectedId) ?? sorted[0] ?? null;
      setSelectedId(found?.id ?? null);
      setDraft(found);
      setConfirmDelete(false);
    }
  }, [characters, selectedId, isNew]);

  const handleStartNew = () => {
    const now = Date.now();
    const blank: CharacterSheet = {
      id: generateId('char'),
      ownerId,
      novelId,
      name: '',
      role: sorted.length === 0 ? 'Protagonista' : 'Aliado clave',
      ageAppearance: '',
      surfaceDesire: '',
      internalNeed: '',
      woundSecret: '',
      quirkTrait: '',
      ability: '',
      protagonistBond: '',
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

  const handleSelect = (char: CharacterSheet) => {
    setIsNew(false);
    setSelectedId(char.id);
    setDraft(char);
    setConfirmDelete(false);
    setSaveFeedback(null);
  };

  const handleSave = async () => {
    if (!draft) return;
    const toSave: CharacterSheet = {
      ...draft,
      name: draft.name.trim() || 'Personaje sin nombre',
      ability: draft.ability.slice(0, CHARACTER_LIMITS.ABILITY_MAX),
      updatedAt: Date.now(),
    };
    await onSaveCharacter(toSave, isNew);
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
    await onDeleteCharacter(draft.id);
    setConfirmDelete(false);
    setSaveFeedback(null);
  };

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-zinc-200">
        <div>
          <p className="text-xs font-medium text-[#C81E3A]">
            Paso 2 de 5 · Elenco de personajes
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#141413] mt-1">
            Arquitectura de personajes
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleStartNew}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#C81E3A] text-white rounded-lg hover:bg-[#AD1832] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo personaje</span>
          </button>
          <button
            type="button"
            onClick={onNextStep}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <span>Paso 3: Mundo</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Roster */}
        <aside className="lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between text-xs text-zinc-500 px-1">
            <span>Personajes registrados</span>
            <span className="font-mono-num">{sorted.length} / 100</span>
          </div>

          {sorted.length === 0 && !isNew ? (
            <div className="bg-white border border-zinc-200 rounded-xl p-6 text-center space-y-3">
              <UserRound className="w-7 h-7 text-zinc-400 mx-auto" />
              <p className="text-sm font-medium text-[#141413]">
                Sin fichas de personajes aún
              </p>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Crea al protagonista, deuteragonista o antagonista para enlazarlos después
                en la escaleta de capítulos.
              </p>
              <button
                type="button"
                onClick={handleStartNew}
                className="px-4 py-2 text-xs font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                Crear primer personaje
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {sorted.map((char, index) => {
                const active = !isNew && draft?.id === char.id;
                return (
                  <button
                    key={char.id}
                    type="button"
                    onClick={() => handleSelect(char)}
                    className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'bg-white border-[#C81E3A]'
                        : 'bg-white border-zinc-200 hover:border-zinc-300'
                    }`}
                  >
                    <p className="text-xs text-zinc-500">
                      <span className="font-mono-num">
                        {String(index + 1).padStart(2, '0')}
                      </span>{' '}
                      · {char.role}
                    </p>
                    <p className="font-display text-lg font-semibold text-[#141413] mt-0.5 truncate">
                      {char.name}
                    </p>
                    {char.ability && (
                      <p className="text-xs text-zinc-600 mt-1 line-clamp-1">
                        {char.ability}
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
                    {isNew ? 'Nueva ficha de personaje' : 'Editando ficha'}
                  </p>
                  <h2 className="font-display text-2xl font-semibold text-[#141413] mt-0.5">
                    {draft.name || 'Personaje sin nombre'}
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
                    htmlFor="char-name"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Nombre completo
                  </label>
                  <input
                    id="char-name"
                    type="text"
                    maxLength={CHARACTER_LIMITS.NAME_MAX}
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    placeholder="Ej. Aoi Mizuno"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="char-role"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Rol narrativo
                  </label>
                  <select
                    id="char-role"
                    value={draft.role}
                    onChange={(e) =>
                      setDraft({ ...draft, role: e.target.value as CharacterRole })
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  >
                    {CHARACTER_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="char-appearance"
                  className="block text-sm font-medium text-[#141413] mb-1.5"
                >
                  Edad y apariencia distintiva
                </label>
                <textarea
                  id="char-appearance"
                  rows={2}
                  maxLength={CHARACTER_LIMITS.AGE_APPEARANCE_MAX}
                  value={draft.ageAppearance}
                  onChange={(e) =>
                    setDraft({ ...draft, ageAppearance: e.target.value })
                  }
                  placeholder="Edad, silueta, vestimenta, detalles visuales memorables..."
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor="char-desire"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Deseo superficial (meta externa)
                  </label>
                  <textarea
                    id="char-desire"
                    rows={3}
                    maxLength={CHARACTER_LIMITS.DESIRE_MAX}
                    value={draft.surfaceDesire}
                    onChange={(e) =>
                      setDraft({ ...draft, surfaceDesire: e.target.value })
                    }
                    placeholder="Lo que cree querer al comenzar el volumen..."
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="char-need"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Necesidad interna (arco emocional)
                  </label>
                  <textarea
                    id="char-need"
                    rows={3}
                    maxLength={CHARACTER_LIMITS.NEED_MAX}
                    value={draft.internalNeed}
                    onChange={(e) =>
                      setDraft({ ...draft, internalNeed: e.target.value })
                    }
                    placeholder="La verdad que debe aprender o aceptar..."
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label
                    htmlFor="char-wound"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Herida o secreto
                  </label>
                  <textarea
                    id="char-wound"
                    rows={3}
                    maxLength={CHARACTER_LIMITS.WOUND_MAX}
                    value={draft.woundSecret}
                    onChange={(e) =>
                      setDraft({ ...draft, woundSecret: e.target.value })
                    }
                    placeholder="Qué oculta o qué cicatriz moldea sus decisiones..."
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="char-quirk"
                    className="block text-sm font-medium text-[#141413] mb-1.5"
                  >
                    Manía o rasgo de voz
                  </label>
                  <textarea
                    id="char-quirk"
                    rows={3}
                    maxLength={CHARACTER_LIMITS.QUIRK_MAX}
                    value={draft.quirkTrait}
                    onChange={(e) =>
                      setDraft({ ...draft, quirkTrait: e.target.value })
                    }
                    placeholder="Gestos repetitivos, muletillas, manías bajo presión..."
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="char-ability"
                    className="text-sm font-medium text-[#141413]"
                  >
                    Habilidad o talento clave (hasta 400 caracteres)
                  </label>
                  <span
                    className={`font-mono-num text-xs ${
                      draft.ability.length >= CHARACTER_LIMITS.ABILITY_MAX
                        ? 'text-[#C81E3A] font-medium'
                        : 'text-zinc-400'
                    }`}
                  >
                    {draft.ability.length}/{CHARACTER_LIMITS.ABILITY_MAX}
                  </span>
                </div>
                <textarea
                  id="char-ability"
                  rows={2}
                  maxLength={CHARACTER_LIMITS.ABILITY_MAX}
                  value={draft.ability}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      ability: e.target.value.slice(0, CHARACTER_LIMITS.ABILITY_MAX),
                    })
                  }
                  placeholder="Nombre de la técnica o destreza y su coste/límite principal..."
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="char-bond"
                  className="block text-sm font-medium text-[#141413] mb-1.5"
                >
                  Vínculo con el protagonista
                </label>
                <textarea
                  id="char-bond"
                  rows={2}
                  maxLength={CHARACTER_LIMITS.BOND_MAX}
                  value={draft.protagonistBond}
                  onChange={(e) =>
                    setDraft({ ...draft, protagonistBond: e.target.value })
                  }
                  placeholder="¿Cómo transforma o desafía al protagonista a lo largo del volumen?"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
                />
              </div>
            </div>
          ) : (
            <div className="bg-white border border-zinc-200 rounded-xl p-10 text-center space-y-3">
              <p className="font-display text-xl text-[#141413]">
                Selecciona o crea un personaje
              </p>
              <p className="text-sm text-zinc-500">
                Cada ficha sirve como referencia directa mientras redactas el manuscrito.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
