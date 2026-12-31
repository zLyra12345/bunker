import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowRight,
  Maximize2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { compressCoverImage, COVER_PRESET_META } from '../lib/covers';
import { formatRealError } from '../lib/indexedDb';
import {
  NOVEL_GENRES,
  NOVEL_LIMITS,
  type CoverPreset,
  type Novel,
  type NovelGenre,
} from '../types/novel';
import { CoverArtwork } from './CoverArtwork';

interface PremiseViewProps {
  novel: Novel;
  customCoverDataUrl: string | null;
  onUpdateNovel: (updated: Novel) => Promise<void> | void;
  onSaveCustomCover: (novelId: string, blob: Blob) => Promise<void>;
  onRemoveCustomCover: (novelId: string) => Promise<void> | void;
  onNextStep: () => void;
}

const ACCENT_PALETTE = [
  { label: 'Carmesí', value: '#C81E3A' },
  { label: 'Tinta', value: '#141413' },
  { label: 'Pino', value: '#2F5D50' },
  { label: 'Índigo', value: '#3B4D7B' },
  { label: 'Ámbar', value: '#8C4A27' },
];

export function PremiseView({
  novel,
  customCoverDataUrl,
  onUpdateNovel,
  onSaveCustomCover,
  onRemoveCustomCover,
  onNextStep,
}: PremiseViewProps) {
  const [draft, setDraft] = useState<Novel>(novel);
  const [saveLabel, setSaveLabel] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isFullscreenCover, setIsFullscreenCover] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(novel);
  }, [novel.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreenCover(false);
      }
    };
    if (isFullscreenCover) {
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
  }, [isFullscreenCover]);

  const scheduleSave = (next: Novel) => {
    setDraft(next);
    setSaveLabel('saving');
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(async () => {
      await onUpdateNovel(next);
      setSaveLabel('saved');
    }, 900);
  };

  const handleImmediateSave = async () => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    setSaveLabel('saving');
    await onUpdateNovel(draft);
    setSaveLabel('saved');
  };

  const handleCoverUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    try {
      const compressedBlob = await compressCoverImage(file);
      await onSaveCustomCover(draft.id, compressedBlob);
    } catch (err) {
      setUploadError(formatRealError(err, 'No se pudo procesar o guardar la portada.'));
    }
  };

  const handleRemoveCoverSafe = async () => {
    setUploadError(null);
    try {
      await onRemoveCustomCover(draft.id);
    } catch (err) {
      setUploadError(formatRealError(err, 'No se pudo quitar la portada personalizada.'));
    }
  };

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 space-y-8">
      {/* Step Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-zinc-200">
        <div>
          <p className="text-xs font-medium text-[#C81E3A]">
            Paso 1 de 5 · Premisa y portada
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#141413] mt-1">
            Fundamentos del Volumen 1
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-zinc-500 font-mono-num">
            {saveLabel === 'saving'
              ? 'Guardando cambios...'
              : saveLabel === 'saved'
                ? 'Guardado'
                : 'Listo'}
          </span>
          <button
            type="button"
            onClick={handleImmediateSave}
            className="px-4 py-2 text-xs sm:text-sm font-medium bg-white border border-zinc-200 text-[#141413] rounded-lg hover:bg-zinc-50 transition-colors cursor-pointer"
          >
            Guardar cambios
          </button>
          <button
            type="button"
            onClick={async () => {
              await handleImmediateSave();
              onNextStep();
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <span>Paso 2: Personajes</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Editorial Premise Form */}
        <section className="lg:col-span-7 bg-white border border-zinc-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="novel-title"
                  className="text-sm font-medium text-[#141413]"
                >
                  Título de la obra
                </label>
                <span className="font-mono-num text-xs text-zinc-400">
                  {draft.title.length}/{NOVEL_LIMITS.TITLE_MAX}
                </span>
              </div>
              <input
                id="novel-title"
                type="text"
                maxLength={NOVEL_LIMITS.TITLE_MAX}
                value={draft.title}
                onChange={(e) => scheduleSave({ ...draft, title: e.target.value })}
                placeholder="Ej. Crónica de los Relojes de Lluvia"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="novel-subtitle"
                className="block text-sm font-medium text-[#141413] mb-1.5"
              >
                Subtítulo o arco
              </label>
              <input
                id="novel-subtitle"
                type="text"
                maxLength={NOVEL_LIMITS.SUBTITLE_MAX}
                value={draft.subtitle}
                onChange={(e) => scheduleSave({ ...draft, subtitle: e.target.value })}
                placeholder="Ej. Volumen 1 · El archivo de la hora muerta"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="novel-genre"
                className="block text-sm font-medium text-[#141413] mb-1.5"
              >
                Género principal
              </label>
              <select
                id="novel-genre"
                value={draft.genre}
                onChange={(e) =>
                  scheduleSave({ ...draft, genre: e.target.value as NovelGenre })
                }
                className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
              >
                {NOVEL_GENRES.map((genre) => (
                  <option key={genre} value={genre}>
                    {genre}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="novel-logline"
                className="text-sm font-medium text-[#141413]"
              >
                Logline (resumen en una o dos frases)
              </label>
              <span className="font-mono-num text-xs text-zinc-400">
                {draft.logline.length}/{NOVEL_LIMITS.LOGLINE_MAX}
              </span>
            </div>
            <textarea
              id="novel-logline"
              rows={2}
              maxLength={NOVEL_LIMITS.LOGLINE_MAX}
              value={draft.logline}
              onChange={(e) => scheduleSave({ ...draft, logline: e.target.value })}
              placeholder="Cuando [incidente], un [protagonista] debe [objetivo] antes de que [riesgo]..."
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors resize-y"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="novel-hook"
                className="text-sm font-medium text-[#141413]"
              >
                Gancho inicial (primera página / prólogo)
              </label>
              <span className="font-mono-num text-xs text-zinc-400">
                {draft.openingHook.length}/{NOVEL_LIMITS.HOOK_MAX}
              </span>
            </div>
            <textarea
              id="novel-hook"
              rows={3}
              maxLength={NOVEL_LIMITS.HOOK_MAX}
              value={draft.openingHook}
              onChange={(e) => scheduleSave({ ...draft, openingHook: e.target.value })}
              placeholder="¿Qué imagen, pregunta o anomalía atrapa al lector en los primeros cinco minutos?"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors resize-y"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="novel-conflict"
                className="text-sm font-medium text-[#141413]"
              >
                Conflicto central del Volumen 1
              </label>
              <span className="font-mono-num text-xs text-zinc-400">
                {draft.centralConflict.length}/{NOVEL_LIMITS.CONFLICT_MAX}
              </span>
            </div>
            <textarea
              id="novel-conflict"
              rows={3}
              maxLength={NOVEL_LIMITS.CONFLICT_MAX}
              value={draft.centralConflict}
              onChange={(e) =>
                scheduleSave({ ...draft, centralConflict: e.target.value })
              }
              placeholder="¿Qué fuerza opuesta impide al protagonista alcanzar su meta en este volumen?"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors resize-y"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2 border-t border-zinc-200">
            <div>
              <label
                htmlFor="novel-theme"
                className="block text-sm font-medium text-[#141413] mb-1.5"
              >
                Tema central
              </label>
              <input
                id="novel-theme"
                type="text"
                maxLength={NOVEL_LIMITS.THEME_MAX}
                value={draft.theme}
                onChange={(e) => scheduleSave({ ...draft, theme: e.target.value })}
                placeholder="Ej. El costo de aferrarse al pasado"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="novel-goal"
                  className="text-sm font-medium text-[#141413]"
                >
                  Meta de palabras del volumen
                </label>
                <span className="font-mono-num text-xs text-[#C81E3A] font-medium">
                  {draft.wordGoal.toLocaleString('es-ES')}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  id="novel-goal"
                  type="range"
                  min={NOVEL_LIMITS.WORD_GOAL_MIN}
                  max={NOVEL_LIMITS.WORD_GOAL_MAX}
                  step={1000}
                  value={draft.wordGoal}
                  onChange={(e) =>
                    scheduleSave({
                      ...draft,
                      wordGoal: Number(e.target.value),
                    })
                  }
                  className="flex-1 accent-[#C81E3A]"
                />
                <input
                  type="number"
                  min={NOVEL_LIMITS.WORD_GOAL_MIN}
                  max={NOVEL_LIMITS.WORD_GOAL_MAX}
                  step={500}
                  value={draft.wordGoal}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    if (!Number.isNaN(num)) {
                      scheduleSave({
                        ...draft,
                        wordGoal: Math.min(
                          NOVEL_LIMITS.WORD_GOAL_MAX,
                          Math.max(NOVEL_LIMITS.WORD_GOAL_MIN, Math.round(num)),
                        ),
                      });
                    }
                  }}
                  aria-label="Meta numérica de palabras"
                  className="w-28 px-2.5 py-2 text-xs font-mono-num bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A]"
                />
              </div>
              <p className="text-[11px] text-zinc-500 mt-1">
                Rango permitido: 1.000 a 300.000 palabras (estándar bunko: 45.000–65.000).
              </p>
            </div>
          </div>
        </section>

        {/* Right: Cover Studio */}
        <section className="lg:col-span-5 bg-white border border-zinc-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#141413]">
                Portada del volumen
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Formato vertical 3:4 · 600 × 800 px
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsFullscreenCover(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-zinc-200 rounded-lg text-[#141413] hover:bg-zinc-50 transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Pantalla completa</span>
            </button>
          </div>

          <div className="max-w-[270px] mx-auto rounded-lg overflow-hidden border border-zinc-200">
            <CoverArtwork
              novel={draft}
              customCoverDataUrl={customCoverDataUrl}
            />
          </div>

          {/* Upload custom cover */}
          <div className="space-y-3 pt-2 border-t border-zinc-200">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleCoverUpload}
              className="hidden"
            />
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Subir mi portada</span>
              </button>

              {customCoverDataUrl && (
                <button
                  type="button"
                  onClick={() => void handleRemoveCoverSafe()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-zinc-200 text-zinc-700 rounded-lg hover:text-[#C81E3A] hover:border-[#C81E3A] transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Quitar personalizada</span>
                </button>
              )}
            </div>
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Acepta JPG, PNG o WebP. Se comprime automáticamente a 600×800 y se guarda
              como Blob en IndexedDB (sin límite de localStorage), limpia y sin texto
              encima.
            </p>
            {uploadError && (
              <p className="text-xs text-[#C81E3A] font-medium break-words">{uploadError}</p>
            )}
          </div>

          {/* Preset selector */}
          <div className="space-y-3 pt-2 border-t border-zinc-200">
            <p className="text-xs font-medium text-[#141413]">
              Estilos ilustrados y edición tipográfica
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                Object.entries(COVER_PRESET_META) as Array<
                  [
                    Exclude<CoverPreset, 'typographic'>,
                    { label: string; subtitle: string; imageUrl: string },
                  ]
                >
              ).map(([presetKey, meta]) => {
                const active = !customCoverDataUrl && draft.coverPreset === presetKey;
                return (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => {
                      if (customCoverDataUrl) void handleRemoveCoverSafe();
                      scheduleSave({ ...draft, coverPreset: presetKey });
                    }}
                    className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'border-[#C81E3A] bg-[#C81E3A]/5'
                        : 'border-zinc-200 hover:bg-zinc-50'
                    }`}
                  >
                    <p className="text-xs font-medium text-[#141413] truncate">
                      {meta.label}
                    </p>
                    <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                      {meta.subtitle}
                    </p>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  if (customCoverDataUrl) void handleRemoveCoverSafe();
                  scheduleSave({ ...draft, coverPreset: 'typographic' });
                }}
                className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                  !customCoverDataUrl && draft.coverPreset === 'typographic'
                    ? 'border-[#C81E3A] bg-[#C81E3A]/5'
                    : 'border-zinc-200 hover:bg-zinc-50'
                }`}
              >
                <p className="text-xs font-medium text-[#141413] truncate">
                  Edición tipográfica
                </p>
                <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                  Portada minimalista bunko
                </p>
              </button>
            </div>

            {!customCoverDataUrl && draft.coverPreset === 'typographic' && (
              <div className="flex items-center gap-2 pt-2">
                <span className="text-xs text-zinc-500">Acento tipográfico:</span>
                <div className="flex items-center gap-2">
                  {ACCENT_PALETTE.map((swatch) => (
                    <button
                      key={swatch.value}
                      type="button"
                      aria-label={swatch.label}
                      onClick={() =>
                        scheduleSave({ ...draft, coverAccent: swatch.value })
                      }
                      className={`w-6 h-6 rounded-full border cursor-pointer transition-transform ${
                        draft.coverAccent === swatch.value
                          ? 'scale-110 ring-2 ring-offset-2 ring-[#141413] border-white'
                          : 'border-zinc-300'
                      }`}
                      style={{ backgroundColor: swatch.value }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Fullscreen Cover Lightbox */}
      {isFullscreenCover && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Vista previa de portada a pantalla completa"
          className="fixed inset-0 z-50 bg-[#0D0D10]/95 flex items-center justify-center p-4 sm:p-8"
        >
          <button
            type="button"
            onClick={() => setIsFullscreenCover(false)}
            aria-label="Cerrar vista previa"
            className="fixed top-5 right-5 p-2.5 rounded-lg bg-white/10 text-white hover:bg-white/20 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {customCoverDataUrl ? (
            <img
              src={customCoverDataUrl}
              alt={`Portada de ${draft.title}`}
              referrerPolicy="no-referrer"
              className="max-h-[92vh] max-w-full w-auto object-contain block"
            />
          ) : (
            <div className="w-full max-w-[440px]">
              <CoverArtwork novel={draft} customCoverDataUrl={null} />
            </div>
          )}
        </div>
      )}
    </main>
  );
}
