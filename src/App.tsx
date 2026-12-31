import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { CharactersView } from './components/CharactersView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GeneratorView } from './components/GeneratorView';
import { LibraryView } from './components/LibraryView';
import { ManuscriptView } from './components/ManuscriptView';
import { OutlineView } from './components/OutlineView';
import { PremiseView } from './components/PremiseView';
import { TopBar } from './components/TopBar';
import { WorldView } from './components/WorldView';
import {
  getCustomCover,
  migrateAllCustomCovers,
  removeCustomCover,
  saveCustomCover,
} from './lib/covers';
import { formatRealError } from './lib/indexedDb';
import {
  auth,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './lib/firebase';
import { saveCanonLedger } from './lib/continuity';
import {
  createBlankNovel,
  createSampleNovel,
  exportNovelToMarkdown,
  generateId,
  parseMarkdownToNovelBundle,
} from './lib/novelUtils';
import { parsePdfFileToNovelBundle, parsePdfBufferToNovelBundle } from './lib/pdfImport';
import {
  WATASHI_META,
  applyWatashiStudioSettings,
  buildWatashiCharacters,
  buildWatashiSeedLedger,
  buildWatashiWorld,
  fetchWatashiAttachments,
} from './lib/watashiSeed';
import {
  batchCreateCloudChapters,
  batchDeleteCloudChapters,
  batchReorderCloudChapters,
  clearGuestBundles,
  createCloudNovelBundle,
  deleteCloudChapter,
  deleteCloudCharacter,
  deleteCloudNovelBundle,
  deleteCloudWorldEntry,
  fetchCloudNovels,
  fetchNovelSubcollections,
  loadCloudBackup,
  loadGuestBundles,
  saveCloudBackup,
  saveCloudChapterProse,
  saveGuestBundles,
  updateCloudNovelMeta,
  updateCloudNovelStats,
  upsertCloudChapter,
  upsertCloudCharacter,
  upsertCloudWorldEntry,
} from './lib/storage';
import {
  NOVEL_LIMITS,
  type ChapterItem,
  type CharacterSheet,
  type Novel,
  type NovelBundle,
  type WorldEntry,
  type WorkspaceView,
} from './types/novel';

const GUEST_OWNER = 'guest_local';
const GUEST_SEEDED_KEY = 'bunkotaller_guest_seeded_v1';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [activeView, setActiveView] = useState<WorkspaceView>('library');
  const [bundles, setBundles] = useState<NovelBundle[]>([]);
  const [loadedCloudIds, setLoadedCloudIds] = useState<Record<string, boolean>>({});
  const [activeNovelId, setActiveNovelId] = useState<string | null>(null);
  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(null);
  const [customCovers, setCustomCovers] = useState<Record<string, string | null>>({});
  const [guestDraftCount, setGuestDraftCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isImportingPdf, setIsImportingPdf] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);
  const bundlesRef = useRef<NovelBundle[]>([]);
  const coverObjectUrlsRef = useRef<Record<string, string>>({});

  useEffect(() => {
    bundlesRef.current = bundles;
  }, [bundles]);

  // Revoke any created Blob object URLs on unmount to avoid memory leaks
  useEffect(() => {
    return () => {
      for (const url of Object.values(coverObjectUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      coverObjectUrlsRef.current = {};
    };
  }, []);

  const refreshCustomCovers = useCallback(async (list: NovelBundle[]) => {
    try {
      await migrateAllCustomCovers();
    } catch {
      // Non-fatal: individual getCustomCover calls will also retry and report errors
    }

    const nextMap: Record<string, string | null> = {};
    const nextUrls: Record<string, string> = {};
    const prevUrls = coverObjectUrlsRef.current;

    for (const item of list) {
      const novelId = item.novel.id;
      try {
        const blob = await getCustomCover(novelId);
        if (blob) {
          const url = URL.createObjectURL(blob);
          nextMap[novelId] = url;
          nextUrls[novelId] = url;
        } else {
          nextMap[novelId] = null;
        }
      } catch (err) {
        nextMap[novelId] = null;
        setNotice(
          `No se pudo cargar la portada de «${item.novel.title}»: ${formatRealError(err)}`,
        );
      }
    }

    // Revoke previous URLs after building replacement map
    for (const oldUrl of Object.values(prevUrls)) {
      URL.revokeObjectURL(oldUrl);
    }
    coverObjectUrlsRef.current = nextUrls;
    setCustomCovers(nextMap);
  }, []);

  // Boot Firestore connection check & auth listener
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load workspace data whenever auth state settles
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;

    async function loadWorkspace() {
      setIsLoading(true);
      setNotice(null);

      if (!user) {
        let local = await loadGuestBundles();
        const alreadySeeded = localStorage.getItem(GUEST_SEEDED_KEY) === '1';
        if (local.length === 0 && !alreadySeeded) {
          local = [createSampleNovel(GUEST_OWNER)];
          try {
            await saveGuestBundles(local);
            localStorage.setItem(GUEST_SEEDED_KEY, '1');
          } catch (err) {
            setNotice(
              `No se pudo guardar el borrador inicial en IndexedDB: ${formatRealError(err)}`,
            );
          }
        }
        if (cancelled) return;
        setBundles(local);
        setLoadedCloudIds({});
        setActiveNovelId((prev) =>
          prev && local.some((b) => b.novel.id === prev)
            ? prev
            : local[0]?.novel.id ?? null,
        );
        await refreshCustomCovers(local);
        setGuestDraftCount(local.length);
        setIsLoading(false);
        return;
      }

      // Signed-in mode
      const guestDrafts = await loadGuestBundles();
      if (cancelled) return;
      setGuestDraftCount(guestDrafts.length);

      try {
        const cloudNovels = await fetchCloudNovels(user.uid);
        if (cancelled) return;

        const backupList = await loadCloudBackup(user.uid);
        if (cancelled) return;

        const backupMap = new Map(backupList.map((b) => [b.novel.id, b]));

        const nextBundles: NovelBundle[] = cloudNovels.map((novel) => {
          const cached = backupMap.get(novel.id);
          return {
            novel,
            characters: cached?.characters ?? [],
            world: cached?.world ?? [],
            chapters: cached?.chapters ?? [],
          };
        });

        setBundles(nextBundles);
        setLoadedCloudIds({});
        await refreshCustomCovers(nextBundles);

        const targetId =
          activeNovelId && nextBundles.some((b) => b.novel.id === activeNovelId)
            ? activeNovelId
            : nextBundles[0]?.novel.id ?? null;
        setActiveNovelId(targetId);

        if (targetId) {
          const sub = await fetchNovelSubcollections(user.uid, targetId);
          if (!cancelled) {
            setBundles((prev) => {
              const updated = prev.map((b) =>
                b.novel.id === targetId ? { ...b, ...sub } : b,
              );
              void saveCloudBackup(user.uid, updated).catch((err) => {
                console.error(
                  `[BunkoTaller] Error al respaldar manuscrito en IndexedDB: ${formatRealError(err)}`,
                );
              });
              return updated;
            });
            setLoadedCloudIds((prev) => ({ ...prev, [targetId]: true }));
          }
        }
      } catch (err) {
        if (!cancelled) {
          setNotice(
            `No se pudieron cargar tus novelas de la nube: ${formatRealError(err)}`,
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    loadWorkspace();
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid, refreshCustomCovers]);

  // Persist guest edits automatically to IndexedDB, or backup cloud state to IndexedDB
  const commitBundlesUpdate = useCallback(
    (updater: (prev: NovelBundle[]) => NovelBundle[]) => {
      const next = updater(bundlesRef.current);
      bundlesRef.current = next;
      setBundles(next);
      if (!user) {
        void saveGuestBundles(next).catch((err) => {
          setNotice(
            `No se pudo guardar el manuscrito en IndexedDB: ${formatRealError(err)}`,
          );
        });
        setGuestDraftCount(next.length);
      } else {
        void saveCloudBackup(user.uid, next).catch((err) => {
          console.error(
            `[BunkoTaller] Error al respaldar manuscrito en IndexedDB: ${formatRealError(err)}`,
          );
        });
      }
    },
    [user],
  );

  // Ensure subcollections are fetched when opening a cloud novel
  const ensureNovelLoaded = useCallback(
    async (novelId: string): Promise<NovelBundle | null> => {
      const existing = bundles.find((b) => b.novel.id === novelId) ?? null;
      if (!user || loadedCloudIds[novelId]) {
        return existing;
      }
      const sub = await fetchNovelSubcollections(user.uid, novelId);
      let resolved: NovelBundle | null = null;
      commitBundlesUpdate((prev) =>
        prev.map((b) => {
          if (b.novel.id !== novelId) return b;
          resolved = { ...b, ...sub };
          return resolved;
        }),
      );
      setLoadedCloudIds((prev) => ({ ...prev, [novelId]: true }));
      return resolved;
    },
    [bundles, loadedCloudIds, user, commitBundlesUpdate],
  );

  const activeBundle = useMemo(
    () => bundles.find((b) => b.novel.id === activeNovelId) ?? null,
    [bundles, activeNovelId],
  );

  const handleSignIn = async () => {
    setNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setNotice(
        err instanceof Error
          ? `No se pudo iniciar sesión con Google: ${err.message}`
          : 'No se pudo iniciar sesión con Google.',
      );
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setActiveView('library');
    setSelectedChapterId(null);
  };

  const handleSyncGuestToCloud = async () => {
    if (!user || isSyncing) return;
    const guestList = await loadGuestBundles();
    if (guestList.length === 0) return;

    setIsSyncing(true);
    setNotice(null);
    try {
      const existingIds = new Set(bundles.map((b) => b.novel.id));
      const syncedBundles: NovelBundle[] = [];
      for (const item of guestList) {
        if (existingIds.has(item.novel.id)) continue;
        const normalized: NovelBundle = {
          novel: { ...item.novel, ownerId: user.uid },
          characters: item.characters.map((c) => ({ ...c, ownerId: user.uid })),
          world: item.world.map((w) => ({ ...w, ownerId: user.uid })),
          chapters: item.chapters.map((ch) => ({ ...ch, ownerId: user.uid })),
        };
        await createCloudNovelBundle(user.uid, normalized);
        syncedBundles.push(normalized);
      }

      await clearGuestBundles();
      setGuestDraftCount(0);

      if (syncedBundles.length > 0) {
        commitBundlesUpdate((prev) => [...syncedBundles, ...prev]);
        setLoadedCloudIds((prev) => {
          const next = { ...prev };
          for (const b of syncedBundles) next[b.novel.id] = true;
          return next;
        });
        await refreshCustomCovers([...syncedBundles, ...bundles]);
      }
      setNotice('Borradores locales sincronizados con tu cuenta de Google.');
    } catch (err) {
      setNotice(
        err instanceof Error
          ? `No se pudieron sincronizar algunos borradores: ${err.message}`
          : 'Error al sincronizar borradores locales.',
      );
    } finally {
      setIsSyncing(false);
    }
  };

  const handleCreateNovel = async (kind: 'blank' | 'sample') => {
    const ownerId = user?.uid ?? GUEST_OWNER;
    const created =
      kind === 'blank' ? createBlankNovel(ownerId) : createSampleNovel(ownerId);

    commitBundlesUpdate((prev) => [created, ...prev]);
    setLoadedCloudIds((prev) => ({ ...prev, [created.novel.id]: true }));
    setCustomCovers((prev) => ({ ...prev, [created.novel.id]: null }));
    setActiveNovelId(created.novel.id);
    setSelectedChapterId(created.chapters[0]?.id ?? null);
    setActiveView('premise');

    if (user) {
      await createCloudNovelBundle(user.uid, created);
    }
  };

  const handleOpenNovel = async (novelId: string) => {
    setActiveNovelId(novelId);
    setSelectedChapterId(null);
    await ensureNovelLoaded(novelId);
    setActiveView('premise');
  };

  const handleNavigate = async (view: WorkspaceView) => {
    if (view !== 'library' && activeNovelId) {
      await ensureNovelLoaded(activeNovelId);
    }
    setActiveView(view);
  };

  const handleDeleteNovel = async (novelId: string) => {
    try {
      await removeCustomCover(novelId);
    } catch (err) {
      console.error(`[BunkoTaller] Error al eliminar portada (${novelId}): ${formatRealError(err)}`);
    }
    if (coverObjectUrlsRef.current[novelId]) {
      URL.revokeObjectURL(coverObjectUrlsRef.current[novelId]);
      delete coverObjectUrlsRef.current[novelId];
    }
    setCustomCovers((prev) => {
      const next = { ...prev };
      delete next[novelId];
      return next;
    });
    commitBundlesUpdate((prev) => prev.filter((b) => b.novel.id !== novelId));
    if (activeNovelId === novelId) {
      const remaining = bundles.filter((b) => b.novel.id !== novelId);
      setActiveNovelId(remaining[0]?.novel.id ?? null);
      setActiveView('library');
    }
    if (user) {
      await deleteCloudNovelBundle(user.uid, novelId);
    }
  };

  const handleExportBundle = async (bundle: NovelBundle) => {
    const loaded = (await ensureNovelLoaded(bundle.novel.id)) ?? bundle;
    exportNovelToMarkdown(loaded);
  };

  const handleImportNovelFile = async (file: File) => {
    const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    if (isPdf) {
      setIsImportingPdf(true);
      setNotice('Extrayendo capítulos y portada desde el PDF...');
      try {
        const ownerId = user?.uid ?? GUEST_OWNER;
        const { bundle: imported, coverBlob, pageCount, hasImageCover } =
          await parsePdfFileToNovelBundle(file, ownerId, {
            wordGoalPerChapter: 2500,
            maxWordsPerChapter: 3000,
          });
        if (imported.chapters.length === 0) {
          setNotice('No se encontraron capítulos en el PDF seleccionado.');
          return;
        }
        commitBundlesUpdate((prev) => [imported, ...prev]);
        setLoadedCloudIds((prev) => ({ ...prev, [imported.novel.id]: true }));
        setCustomCovers((prev) => ({ ...prev, [imported.novel.id]: null }));

        if (coverBlob) {
          try {
            await handleSaveCustomCover(imported.novel.id, coverBlob);
          } catch (coverErr) {
            console.warn('[BunkoTaller] No se pudo guardar portada del PDF:', coverErr);
          }
        }

        setActiveNovelId(imported.novel.id);
        setSelectedChapterId(imported.chapters[imported.chapters.length - 1]?.id ?? null);
        setActiveView('generator');

        if (user) {
          await createCloudNovelBundle(user.uid, imported);
        }

        setNotice(
          `PDF «${imported.novel.title}» importado (${pageCount} págs.): ${imported.chapters.length} capítulos (${imported.novel.totalWords.toLocaleString('es-ES')} palabras)${
            hasImageCover && coverBlob ? ' y portada extraída.' : '.'
          }`,
        );
      } catch (err) {
        setNotice(
          err instanceof Error
            ? `No se pudo importar el PDF: ${err.message}`
            : 'No se pudo importar el archivo PDF.',
        );
      } finally {
        setIsImportingPdf(false);
      }
      return;
    }

    try {
      const text = await file.text();
      if (!text.trim()) {
        setNotice('El archivo seleccionado está vacío.');
        return;
      }
      const ownerId = user?.uid ?? GUEST_OWNER;
      const imported = parseMarkdownToNovelBundle(text, ownerId, file.name);
      commitBundlesUpdate((prev) => [imported, ...prev]);
      setLoadedCloudIds((prev) => ({ ...prev, [imported.novel.id]: true }));
      setCustomCovers((prev) => ({ ...prev, [imported.novel.id]: null }));
      setActiveNovelId(imported.novel.id);
      setSelectedChapterId(imported.chapters[0]?.id ?? null);
      setActiveView('generator');

      if (user) {
        await createCloudNovelBundle(user.uid, imported);
      }

      setNotice(
        `Novela «${imported.novel.title}» importada: ${imported.chapters.length} capítulos (${imported.novel.totalWords.toLocaleString('es-ES')} palabras).`,
      );
    } catch (err) {
      setNotice(
        err instanceof Error
          ? `No se pudo importar el archivo Markdown: ${err.message}`
          : 'No se pudo importar el archivo Markdown.',
      );
    }
  };

  const handleLoadWatashiPreset = async () => {
    if (isImportingPdf) return;
    setIsImportingPdf(true);
    setNotice('Cargando tu biblia revisada, portada y capítulos 1–22 desde el PDF...');
    try {
      const ownerId = user?.uid ?? GUEST_OWNER;
      const { pdfBuffer, bibleText } = await fetchWatashiAttachments();
      const { bundle: parsed, coverBlob } = await parsePdfBufferToNovelBundle(
        pdfBuffer,
        ownerId,
        'Watashi_wa_Tenshi_1_a_22_revisado.pdf',
        {
          storyPromptForArcs: bibleText,
          wordGoalPerChapter: 2500,
          maxWordsPerChapter: 3000,
          defaultTitle: WATASHI_META.title,
          defaultSubtitle: WATASHI_META.subtitle,
        },
      );

      const novelId = parsed.novel.id;
      const characters = buildWatashiCharacters(novelId, ownerId);
      const world = buildWatashiWorld(novelId, ownerId);
      const leadChar = characters[0];
      const chapters = parsed.chapters.map((ch) => ({
        ...ch,
        povCharacterId: leadChar?.id ?? '',
        povCharacterName: leadChar?.name ?? 'Zeken',
      }));
      const totalWords = chapters.reduce((acc, ch) => acc + ch.wordCount, 0);

      const fullBundle: NovelBundle = {
        novel: {
          ...parsed.novel,
          ...WATASHI_META,
          totalWords,
          chapterCount: chapters.length,
        },
        characters,
        world,
        chapters,
      };

      // Seed Studio config (new Bible, 800 caps, 2,500–3,000 pal.) & Cap. 1–22 continuity ledger BEFORE switching view
      applyWatashiStudioSettings(novelId, bibleText);
      saveCanonLedger(novelId, buildWatashiSeedLedger());

      commitBundlesUpdate((prev) => [fullBundle, ...prev]);
      setLoadedCloudIds((prev) => ({ ...prev, [novelId]: true }));
      setCustomCovers((prev) => ({ ...prev, [novelId]: null }));

      if (coverBlob) {
        try {
          await handleSaveCustomCover(novelId, coverBlob);
        } catch (coverErr) {
          console.warn('[BunkoTaller] No se pudo guardar la portada del volumen:', coverErr);
        }
      }

      setActiveNovelId(novelId);
      setSelectedChapterId(chapters[chapters.length - 1]?.id ?? null);
      setActiveView('generator');

      if (user) {
        await createCloudNovelBundle(user.uid, fullBundle);
      }

      setNotice(
        `«${WATASHI_META.title}» listo con tu nueva biblia, portada y ${chapters.length} capítulos (${totalWords.toLocaleString('es-ES')} palabras). Continuidad sincronizada para arrancar en el Capítulo 23.`,
      );
    } catch (err) {
      setNotice(
        err instanceof Error
          ? `No se pudo cargar tu proyecto Watashi wa Tenshi: ${err.message}`
          : 'No se pudo cargar el proyecto Watashi wa Tenshi.',
      );
    } finally {
      setIsImportingPdf(false);
    }
  };

  const handleImportChaptersFromFile = async (file: File) => {
    if (!activeBundle) return;
    const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    try {
      const ownerId = user?.uid ?? GUEST_OWNER;
      let parsedChapters: ChapterItem[] = [];
      let coverBlob: Blob | null = null;

      if (isPdf) {
        setIsImportingPdf(true);
        const result = await parsePdfFileToNovelBundle(file, ownerId, {
          wordGoalPerChapter: 2500,
          maxWordsPerChapter: 3000,
        });
        parsedChapters = result.bundle.chapters;
        coverBlob = result.coverBlob;
      } else {
        const text = await file.text();
        if (!text.trim()) {
          setNotice('El archivo seleccionado está vacío.');
          return;
        }
        parsedChapters = parseMarkdownToNovelBundle(text, ownerId, file.name).chapters;
      }

      const currentCount = activeBundle.chapters.length;
      const remaining = NOVEL_LIMITS.MAX_CHAPTERS - currentCount;
      if (remaining <= 0) {
        setNotice(`Esta novela ya alcanzó el máximo de ${NOVEL_LIMITS.MAX_CHAPTERS} capítulos.`);
        return;
      }

      const toAppend: ChapterItem[] = parsedChapters.slice(0, remaining).map((ch, idx) => ({
        ...ch,
        id: generateId('chap'),
        ownerId,
        novelId: activeBundle.novel.id,
        order: currentCount + idx,
        updatedAt: Date.now() + idx,
      }));

      if (toAppend.length === 0) {
        setNotice('No se encontraron capítulos válidos en el archivo.');
        return;
      }

      await handleApplyTemplate(toAppend);
      if (coverBlob && !customCovers[activeBundle.novel.id]) {
        try {
          await handleSaveCustomCover(activeBundle.novel.id, coverBlob);
        } catch {
          // Ignore optional cover save failure during append
        }
      }
      const totalImportedWords = toAppend.reduce((sum, ch) => sum + ch.wordCount, 0);
      setNotice(
        `Se importaron ${toAppend.length} capítulos (${totalImportedWords.toLocaleString('es-ES')} palabras) desde ${file.name}.`,
      );
    } catch (err) {
      setNotice(
        err instanceof Error
          ? `Error al importar capítulos: ${err.message}`
          : 'No se pudieron importar los capítulos del archivo.',
      );
    } finally {
      setIsImportingPdf(false);
    }
  };

  // Premise & Cover handlers
  const handleUpdateNovel = async (updatedNovel: Novel) => {
    commitBundlesUpdate((prev) =>
      prev.map((b) =>
        b.novel.id === updatedNovel.id
          ? { ...b, novel: { ...updatedNovel, updatedAt: Date.now() } }
          : b,
      ),
    );
    if (user) {
      await updateCloudNovelMeta(user.uid, updatedNovel);
    }
  };

  const handleSaveCustomCover = async (novelId: string, blob: Blob) => {
    const storedBlob = await saveCustomCover(novelId, blob);
    const oldUrl = coverObjectUrlsRef.current[novelId];
    const nextUrl = URL.createObjectURL(storedBlob);
    coverObjectUrlsRef.current[novelId] = nextUrl;
    setCustomCovers((prev) => ({ ...prev, [novelId]: nextUrl }));
    if (oldUrl) {
      URL.revokeObjectURL(oldUrl);
    }
  };

  const handleRemoveCustomCover = async (novelId: string) => {
    await removeCustomCover(novelId);
    const oldUrl = coverObjectUrlsRef.current[novelId];
    if (oldUrl) {
      URL.revokeObjectURL(oldUrl);
      delete coverObjectUrlsRef.current[novelId];
    }
    setCustomCovers((prev) => ({ ...prev, [novelId]: null }));
  };

  // Character CRUD
  const handleSaveCharacter = async (char: CharacterSheet, isNew: boolean) => {
    if (!activeBundle) return;
    const novelId = activeBundle.novel.id;
    commitBundlesUpdate((prev) =>
      prev.map((b) => {
        if (b.novel.id !== novelId) return b;
        const exists = b.characters.some((c) => c.id === char.id);
        const nextChars = exists
          ? b.characters.map((c) => (c.id === char.id ? char : c))
          : [...b.characters, char];
        return { ...b, characters: nextChars };
      }),
    );
    if (user) {
      await upsertCloudCharacter(user.uid, novelId, char, isNew);
    }
  };

  const handleDeleteCharacter = async (characterId: string) => {
    if (!activeBundle) return;
    const novelId = activeBundle.novel.id;
    commitBundlesUpdate((prev) =>
      prev.map((b) =>
        b.novel.id === novelId
          ? {
              ...b,
              characters: b.characters.filter((c) => c.id !== characterId),
            }
          : b,
      ),
    );
    if (user) {
      await deleteCloudCharacter(novelId, characterId);
    }
  };

  // World CRUD
  const handleSaveWorldEntry = async (entry: WorldEntry, isNew: boolean) => {
    if (!activeBundle) return;
    const novelId = activeBundle.novel.id;
    commitBundlesUpdate((prev) =>
      prev.map((b) => {
        if (b.novel.id !== novelId) return b;
        const exists = b.world.some((w) => w.id === entry.id);
        const nextWorld = exists
          ? b.world.map((w) => (w.id === entry.id ? entry : w))
          : [...b.world, entry];
        return { ...b, world: nextWorld };
      }),
    );
    if (user) {
      await upsertCloudWorldEntry(user.uid, novelId, entry, isNew);
    }
  };

  const handleDeleteWorldEntry = async (worldId: string) => {
    if (!activeBundle) return;
    const novelId = activeBundle.novel.id;
    commitBundlesUpdate((prev) =>
      prev.map((b) =>
        b.novel.id === novelId
          ? { ...b, world: b.world.filter((w) => w.id !== worldId) }
          : b,
      ),
    );
    if (user) {
      await deleteCloudWorldEntry(novelId, worldId);
    }
  };

  // Chapter CRUD & stats sync
  const recalcStats = (chapters: ChapterItem[]) => ({
    totalWords: chapters.reduce((acc, ch) => acc + ch.wordCount, 0),
    chapterCount: chapters.length,
  });

  const handleSaveChapter = async (chapter: ChapterItem, isNew: boolean) => {
    if (!activeBundle) return;
    const novelId = activeBundle.novel.id;
    let stats = { totalWords: 0, chapterCount: 0 };

    commitBundlesUpdate((prev) =>
      prev.map((b) => {
        if (b.novel.id !== novelId) return b;
        const exists = b.chapters.some((c) => c.id === chapter.id);
        const nextChapters = exists
          ? b.chapters.map((c) => (c.id === chapter.id ? chapter : c))
          : [...b.chapters, chapter];
        stats = recalcStats(nextChapters);
        return {
          ...b,
          chapters: nextChapters,
          novel: { ...b.novel, ...stats, updatedAt: Date.now() },
        };
      }),
    );

    if (user) {
      await upsertCloudChapter(user.uid, novelId, chapter, isNew);
      await updateCloudNovelStats(novelId, stats.totalWords, stats.chapterCount);
    }
  };

  const handleDeleteChapter = async (chapterId: string) => {
    if (!activeBundle) return;
    const novelId = activeBundle.novel.id;
    let stats = { totalWords: 0, chapterCount: 0 };

    commitBundlesUpdate((prev) =>
      prev.map((b) => {
        if (b.novel.id !== novelId) return b;
        const nextChapters = b.chapters
          .filter((c) => c.id !== chapterId)
          .map((c, idx) => ({ ...c, order: idx }));
        stats = recalcStats(nextChapters);
        return {
          ...b,
          chapters: nextChapters,
          novel: { ...b.novel, ...stats, updatedAt: Date.now() },
        };
      }),
    );

    if (user) {
      await deleteCloudChapter(novelId, chapterId);
      await updateCloudNovelStats(novelId, stats.totalWords, stats.chapterCount);
    }
  };

  const handleReorderChapters = async (reordered: ChapterItem[]) => {
    if (!activeBundle) return;
    const novelId = activeBundle.novel.id;
    commitBundlesUpdate((prev) =>
      prev.map((b) => (b.novel.id === novelId ? { ...b, chapters: reordered } : b)),
    );
    if (user) {
      await batchReorderCloudChapters(
        novelId,
        reordered.map((ch) => ({ id: ch.id, order: ch.order })),
      );
    }
  };

  const handleApplyTemplate = async (newChapters: ChapterItem[]) => {
    if (!activeBundle) return;
    const novelId = activeBundle.novel.id;
    let stats = { totalWords: 0, chapterCount: 0 };

    commitBundlesUpdate((prev) =>
      prev.map((b) => {
        if (b.novel.id !== novelId) return b;
        const nextChapters = [...b.chapters, ...newChapters];
        stats = recalcStats(nextChapters);
        return {
          ...b,
          chapters: nextChapters,
          novel: { ...b.novel, ...stats, updatedAt: Date.now() },
        };
      }),
    );

    if (user) {
      await batchCreateCloudChapters(user.uid, novelId, newChapters);
      await updateCloudNovelStats(novelId, stats.totalWords, stats.chapterCount);
    }
  };

  const handleDeleteChaptersBatch = async (chapterIds: string[]) => {
    if (!activeBundle || chapterIds.length === 0) return;
    const novelId = activeBundle.novel.id;
    const idSet = new Set(chapterIds);
    let stats = { totalWords: 0, chapterCount: 0 };

    commitBundlesUpdate((prev) =>
      prev.map((b) => {
        if (b.novel.id !== novelId) return b;
        const nextChapters = b.chapters
          .filter((c) => !idSet.has(c.id))
          .sort((a, c) => a.order - c.order)
          .map((c, idx) => ({ ...c, order: idx }));
        stats = recalcStats(nextChapters);
        return {
          ...b,
          chapters: nextChapters,
          novel: { ...b.novel, ...stats, updatedAt: Date.now() },
        };
      }),
    );

    if (user) {
      await batchDeleteCloudChapters(novelId, chapterIds);
      await updateCloudNovelStats(novelId, stats.totalWords, stats.chapterCount);
    }
  };

  const handleSaveChapterProse = async (updatedChapter: ChapterItem) => {
    if (!activeBundle) return;
    const novelId = activeBundle.novel.id;
    let stats = { totalWords: 0, chapterCount: 0 };

    commitBundlesUpdate((prev) =>
      prev.map((b) => {
        if (b.novel.id !== novelId) return b;
        const nextChapters = b.chapters.map((c) =>
          c.id === updatedChapter.id ? updatedChapter : c,
        );
        stats = recalcStats(nextChapters);
        return {
          ...b,
          chapters: nextChapters,
          novel: { ...b.novel, ...stats, updatedAt: Date.now() },
        };
      }),
    );

    if (user) {
      await saveCloudChapterProse(user.uid, novelId, updatedChapter);
      await updateCloudNovelStats(novelId, stats.totalWords, stats.chapterCount);
    }
  };

  return (
    <ErrorBoundary>
      <div
        className={`min-h-screen flex flex-col ${
          activeView === 'manuscript'
            ? 'bg-[#0E0F14] text-[#EDEAE2]'
            : 'bg-[#F8F8F6] text-[#141413]'
        }`}
      >
        <TopBar
          activeView={activeView}
          onNavigate={handleNavigate}
          user={user}
          hasActiveNovel={Boolean(activeBundle)}
          onSignIn={handleSignIn}
          onCreateNovel={() => handleCreateNovel('blank')}
        />

        {notice && (
          <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-8 pt-4">
            <div className="bg-white border border-zinc-200 text-[#141413] text-xs px-4 py-2.5 rounded-lg flex items-center justify-between gap-4">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-zinc-500 hover:text-[#141413] cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}

        {activeView === 'library' && (
          <LibraryView
            bundles={bundles}
            activeNovelId={activeNovelId}
            customCovers={customCovers}
            user={user}
            guestDraftCount={guestDraftCount}
            isLoading={isLoading}
            isSyncing={isSyncing}
            isImportingPdf={isImportingPdf}
            onOpenNovel={handleOpenNovel}
            onCreateBlank={() => handleCreateNovel('blank')}
            onCreateSample={() => handleCreateNovel('sample')}
            onLoadWatashiPreset={handleLoadWatashiPreset}
            onDeleteNovel={handleDeleteNovel}
            onExportNovel={handleExportBundle}
            onImportMarkdown={handleImportNovelFile}
            onSyncGuestToCloud={handleSyncGuestToCloud}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
          />
        )}

        {activeView === 'premise' && activeBundle && (
          <PremiseView
            novel={activeBundle.novel}
            customCoverDataUrl={customCovers[activeBundle.novel.id] ?? null}
            onUpdateNovel={handleUpdateNovel}
            onSaveCustomCover={handleSaveCustomCover}
            onRemoveCustomCover={handleRemoveCustomCover}
            onNextStep={() => handleNavigate('characters')}
          />
        )}

        {activeView === 'characters' && activeBundle && (
          <CharactersView
            novelId={activeBundle.novel.id}
            ownerId={user?.uid ?? GUEST_OWNER}
            characters={activeBundle.characters}
            onSaveCharacter={handleSaveCharacter}
            onDeleteCharacter={handleDeleteCharacter}
            onNextStep={() => handleNavigate('world')}
          />
        )}

        {activeView === 'world' && activeBundle && (
          <WorldView
            novelId={activeBundle.novel.id}
            ownerId={user?.uid ?? GUEST_OWNER}
            entries={activeBundle.world}
            onSaveEntry={handleSaveWorldEntry}
            onDeleteEntry={handleDeleteWorldEntry}
            onNextStep={() => handleNavigate('outline')}
          />
        )}

        {activeView === 'outline' && activeBundle && (
          <OutlineView
            novelId={activeBundle.novel.id}
            ownerId={user?.uid ?? GUEST_OWNER}
            chapters={activeBundle.chapters}
            characters={activeBundle.characters}
            onSaveChapter={handleSaveChapter}
            onDeleteChapter={handleDeleteChapter}
            onReorderChapters={handleReorderChapters}
            onApplyTemplate={handleApplyTemplate}
            onImportChaptersMarkdown={handleImportChaptersFromFile}
            onOpenInManuscript={(chapterId) => {
              setSelectedChapterId(chapterId);
              handleNavigate('manuscript');
            }}
          />
        )}

        {activeView === 'generator' && activeBundle && (
          <GeneratorView
            bundle={activeBundle}
            ownerId={user?.uid ?? GUEST_OWNER}
            onAddGeneratedChapters={handleApplyTemplate}
            onSaveChapterProse={handleSaveChapterProse}
            onDeleteChaptersBatch={handleDeleteChaptersBatch}
            onOpenInManuscript={(chapterId) => {
              setSelectedChapterId(chapterId);
              handleNavigate('manuscript');
            }}
            onExportMarkdown={() => exportNovelToMarkdown(activeBundle)}
          />
        )}

        {activeView === 'manuscript' && activeBundle && (
          <ManuscriptView
            novel={activeBundle.novel}
            characters={activeBundle.characters}
            world={activeBundle.world}
            chapters={activeBundle.chapters}
            initialChapterId={selectedChapterId}
            onSaveChapterProse={handleSaveChapterProse}
            onCreateQuickChapter={(chap) => handleSaveChapter(chap, true)}
            onExportMarkdown={() => exportNovelToMarkdown(activeBundle)}
            onGoToOutline={() => handleNavigate('outline')}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}
