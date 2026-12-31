import { useRef, useState } from 'react';
import {
  CloudUpload,
  Download,
  FilePlus2,
  LogOut,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { HERO_LIBRARY_IMAGE } from '../lib/covers';
import type { NovelBundle } from '../types/novel';
import { CoverArtwork } from './CoverArtwork';

interface LibraryViewProps {
  bundles: NovelBundle[];
  activeNovelId: string | null;
  customCovers: Record<string, string | null>;
  user: User | null;
  guestDraftCount: number;
  isLoading: boolean;
  isSyncing: boolean;
  isImportingPdf: boolean;
  onOpenNovel: (novelId: string) => void;
  onCreateBlank: () => void;
  onCreateSample: () => void;
  onLoadWatashiPreset: () => void;
  onDeleteNovel: (novelId: string) => void;
  onExportNovel: (bundle: NovelBundle) => void;
  onImportMarkdown: (file: File) => void;
  onSyncGuestToCloud: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function LibraryView({
  bundles,
  activeNovelId,
  customCovers,
  user,
  guestDraftCount,
  isLoading,
  isSyncing,
  isImportingPdf,
  onOpenNovel,
  onCreateBlank,
  onCreateSample,
  onLoadWatashiPreset,
  onDeleteNovel,
  onExportNovel,
  onImportMarkdown,
  onSyncGuestToCloud,
  onSignIn,
  onSignOut,
}: LibraryViewProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [heroImgError, setHeroImgError] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onImportMarkdown(file);
    }
    event.target.value = '';
  };

  const totalWordsAll = bundles.reduce((acc, b) => acc + b.novel.totalWords, 0);
  const totalChaptersAll = bundles.reduce((acc, b) => acc + b.chapters.length, 0);
  const totalGoalAll = bundles.reduce((acc, b) => acc + b.novel.wordGoal, 0);

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-10">
      {/* Split Editorial Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white border border-zinc-200 rounded-xl overflow-hidden">
        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between gap-8">
          <div className="space-y-4">
            <p className="text-xs font-medium text-[#C81E3A]">
              Estudio editorial · Volumen 1
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-semibold text-[#141413] leading-[1.12] tracking-tight text-balance max-w-2xl">
              Organiza, estructura y escribe tu novela ligera paso a paso
            </h1>
            <p className="text-base text-zinc-600 leading-relaxed max-w-xl">
              Diseña tu premisa, construye un elenco memorable, define las reglas de tu
              mundo, importa tus archivos PDF (con portada y capítulos) o Markdown (.md),
              o planifica hasta 1.000 capítulos con redacción guiada en Estudio IA antes de
              pulir cada escena en el manuscrito.
            </p>
          </div>

          <div className="space-y-5">
            <input
              ref={importInputRef}
              type="file"
              accept=".pdf,.md,.markdown,.txt"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onCreateBlank}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#C81E3A] text-white rounded-lg hover:bg-[#AD1832] transition-colors cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>Crear novela en blanco</span>
              </button>
              <button
                type="button"
                disabled={isImportingPdf}
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-white border border-zinc-200 text-[#141413] rounded-lg hover:bg-zinc-50 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-[#C81E3A]" />
                <span>{isImportingPdf ? 'Importando...' : 'Importar (.pdf / .md)'}</span>
              </button>
              <button
                type="button"
                onClick={onCreateSample}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-white border border-zinc-200 text-[#141413] rounded-lg hover:bg-zinc-50 transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-[#C81E3A]" />
                <span>Crear con plantilla de ejemplo</span>
              </button>
            </div>

            <div className="p-4 rounded-xl bg-[#F8F8F6] border border-zinc-200 flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-xs font-medium text-[#C81E3A]">
                  Continuación lista · PDF con portada + nueva biblia
                </p>
                <p className="text-sm font-medium text-[#141413]">
                  Watashi wa Tenshi ni Tensei Shita (Caps. 1–22 → Cap. 23)
                </p>
                <p className="text-xs text-zinc-600">
                  Importa la portada, los 22 capítulos revisados, personajes, reglas y continuidad lista para seguir en el Cap. 23.
                </p>
              </div>
              <button
                type="button"
                disabled={isImportingPdf}
                onClick={onLoadWatashiPreset}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors disabled:opacity-60 cursor-pointer shrink-0"
              >
                <Sparkles className="w-4 h-4 text-[#F3D299]" />
                <span>
                  {isImportingPdf ? 'Cargando PDF y biblia...' : 'Cargar y continuar en Cap. 23'}
                </span>
              </button>
            </div>

            {/* Session & Local Backup Sync Strip */}
            <div className="pt-4 border-t border-zinc-200 flex flex-wrap items-center justify-between gap-4 text-xs text-zinc-600">
              {user ? (
                <div className="flex flex-wrap items-center gap-3">
                  <span>
                    Sesión en la nube: <strong className="font-medium text-[#141413]">{user.email}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center gap-1.5 text-zinc-600 hover:text-[#C81E3A] transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Cerrar sesión</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <span>Modo invitado con respaldo automático en este navegador</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="font-medium text-[#C81E3A] hover:underline cursor-pointer"
                  >
                    Sincronizar con Google
                  </button>
                </div>
              )}

              {user && guestDraftCount > 0 && (
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={onSyncGuestToCloud}
                  className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-[#141413] text-white rounded-md hover:bg-zinc-800 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  <span>
                    {isSyncing
                      ? 'Sincronizando...'
                      : `Sincronizar ${guestDraftCount} ${
                          guestDraftCount === 1 ? 'borrador local' : 'borradores locales'
                        } a la nube`}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[260px] bg-zinc-100">
          {!heroImgError ? (
            <img
              src={HERO_LIBRARY_IMAGE}
              alt="Escritorio editorial japonés con cuaderno abierto, pluma estilográfica y taza de té"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgError(true)}
              className="w-full h-full object-cover block"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-[#F3F2EE]">
              <p className="font-display text-xl text-[#141413]">BunkoTaller</p>
              <p className="text-xs text-zinc-500 mt-1">Mesa de edición</p>
            </div>
          )}
        </div>
      </section>

      {/* 4-column KPI strip below hero */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-zinc-200 rounded-xl p-5">
          <p className="text-xs text-zinc-500 mb-1">Proyectos en biblioteca</p>
          <p className="font-mono-num text-2xl font-semibold text-[#141413]">
            {bundles.length}
          </p>
        </div>
        <div className="bg-white border border-zinc-200 rounded-xl p-5">
          <p className="text-xs text-zinc-500 mb-1">Palabras escritas</p>
          <p className="font-mono-num text-2xl font-semibold text-[#141413]">
            {totalWordsAll.toLocaleString('es-ES')}
          </p>
        </div>
        <div className="bg-white border border-zinc-200 rounded-xl p-5">
          <p className="text-xs text-zinc-500 mb-1">Capítulos estructurados</p>
          <p className="font-mono-num text-2xl font-semibold text-[#141413]">
            {totalChaptersAll}
          </p>
        </div>
        <div className="bg-white border border-zinc-200 rounded-xl p-5">
          <p className="text-xs text-zinc-500 mb-1">Meta acumulada</p>
          <p className="font-mono-num text-2xl font-semibold text-[#141413]">
            {totalGoalAll.toLocaleString('es-ES')}
          </p>
        </div>
      </section>

      {/* Novels Catalog */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#141413]">
              Tus volúmenes en curso
            </h2>
            <p className="text-sm text-zinc-600 mt-1">
              Abre cualquier proyecto para continuar desde su premisa hasta el manuscrito final.
            </p>
          </div>
        </div>

        {isLoading ? (
          <div className="bg-white border border-zinc-200 rounded-xl p-12 text-center text-sm text-zinc-500">
            Cargando biblioteca editorial...
          </div>
        ) : bundles.length === 0 ? (
          <div className="bg-white border border-zinc-200 rounded-xl p-12 text-center space-y-4">
            <h3 className="font-display text-xl font-semibold text-[#141413]">
              Tu estantería aún está vacía
            </h3>
            <p className="text-sm text-zinc-600 max-w-md mx-auto">
              Comienza una novela desde cero o explora una novela de ejemplo ya poblada con personajes, mundo y capítulos.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={onCreateBlank}
                className="px-4 py-2 text-sm font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                Crear novela en blanco
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="px-4 py-2 text-sm font-medium border border-zinc-200 text-[#141413] rounded-lg hover:bg-zinc-50 transition-colors cursor-pointer"
              >
                Importar (.pdf / .md)
              </button>
              <button
                type="button"
                onClick={onCreateSample}
                className="px-4 py-2 text-sm font-medium border border-zinc-200 text-[#141413] rounded-lg hover:bg-zinc-50 transition-colors cursor-pointer"
              >
                Cargar plantilla de ejemplo
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {bundles.map((bundle) => {
              const { novel, chapters, characters } = bundle;
              const progressPct =
                novel.wordGoal > 0
                  ? Math.min(100, Math.round((novel.totalWords / novel.wordGoal) * 100))
                  : 0;
              const isSelected = novel.id === activeNovelId;
              const isConfirmingDelete = confirmDeleteId === novel.id;

              return (
                <article
                  key={novel.id}
                  className={`bg-white border rounded-xl overflow-hidden flex flex-col transition-colors ${
                    isSelected ? 'border-[#C81E3A]' : 'border-zinc-200'
                  }`}
                >
                  <div className="p-5 flex gap-5">
                    <div className="w-24 sm:w-28 shrink-0 rounded-lg overflow-hidden border border-zinc-200">
                      <CoverArtwork
                        novel={novel}
                        customCoverDataUrl={customCovers[novel.id] ?? null}
                        compact
                      />
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col justify-between">
                      <div>
                        <p className="text-xs text-zinc-500 truncate">
                          {novel.genre} · {chapters.length} cap. · {characters.length} pers.
                        </p>
                        <h3 className="font-display text-lg font-semibold text-[#141413] leading-snug mt-1 line-clamp-2">
                          {novel.title}
                        </h3>
                        {novel.subtitle && (
                          <p className="text-xs text-zinc-500 mt-1 line-clamp-2">
                            {novel.subtitle}
                          </p>
                        )}
                      </div>

                      <div className="mt-4 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono-num text-[#141413] font-medium">
                            {novel.totalWords.toLocaleString('es-ES')} /{' '}
                            {novel.wordGoal.toLocaleString('es-ES')} pal.
                          </span>
                          <span className="font-mono-num text-zinc-500">{progressPct}%</span>
                        </div>
                        <div className="h-1.5 w-full bg-zinc-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#C81E3A] transition-all duration-200"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {novel.logline && (
                    <p className="px-5 pb-4 text-xs text-zinc-600 line-clamp-2 leading-relaxed">
                      {novel.logline}
                    </p>
                  )}

                  <div className="mt-auto px-5 py-3.5 bg-[#F8F8F6] border-t border-zinc-200 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenNovel(novel.id)}
                      className="px-3.5 py-1.5 text-xs font-medium bg-[#141413] text-white rounded-md hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      {isSelected ? 'Continuar estudio' : 'Abrir estudio'}
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onExportNovel(bundle)}
                        title="Exportar novela completa a Markdown (.md)"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-zinc-200 bg-white text-[#141413] rounded-md hover:bg-zinc-50 transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>.md</span>
                      </button>

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteNovel(novel.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium bg-[#C81E3A] text-white rounded-md hover:bg-[#AD1832] transition-colors cursor-pointer"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 text-xs text-zinc-600 hover:text-[#141413] cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(novel.id)}
                          aria-label={`Eliminar ${novel.title}`}
                          className="p-1.5 text-zinc-500 hover:text-[#C81E3A] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
