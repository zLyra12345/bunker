import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  NOVEL_LIMITS,
  QUERY_LIMITS,
  type ChapterItem,
  type CharacterSheet,
  type Novel,
  type NovelBundle,
  type WorldEntry,
} from '../types/novel';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  countWords,
  sanitizeChapterFields,
  sanitizeCharacterFields,
  sanitizeNovelFields,
  sanitizeWorldFields,
} from './novelUtils';

import {
  formatRealError,
  idbDeleteManuscripts,
  idbGetManuscripts,
  idbPutManuscripts,
  migrateLegacyManuscriptKey,
} from './indexedDb';

const GUEST_STORAGE_KEY = 'bunkotaller_guest_bundles_v1';
const CLOUD_BACKUP_PREFIX = 'bunkotaller_cloud_cache_v1_';

function toMillis(ts: unknown): number {
  if (typeof ts === 'number') return ts;
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return Date.now();
}

export async function loadGuestBundles(): Promise<NovelBundle[]> {
  try {
    const existing = await idbGetManuscripts(GUEST_STORAGE_KEY);
    if (existing) {
      // Safely clean legacy copy only if IndexedDB already has it readable
      try {
        if (window.localStorage.getItem(GUEST_STORAGE_KEY) !== null && existing.bundles.length > 0) {
          window.localStorage.removeItem(GUEST_STORAGE_KEY);
        }
      } catch {
        // Ignore cleanup error
      }
      return existing.bundles;
    }

    const migrated = await migrateLegacyManuscriptKey(GUEST_STORAGE_KEY, GUEST_STORAGE_KEY);
    return migrated ?? [];
  } catch (err) {
    console.error(`[BunkoTaller] Error al cargar manuscritos locales: ${formatRealError(err)}`);
    // Fallback read without deleting legacy data
    try {
      const raw = localStorage.getItem(GUEST_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
}

export async function saveGuestBundles(bundles: NovelBundle[]): Promise<void> {
  await idbPutManuscripts(GUEST_STORAGE_KEY, bundles);
}

export async function clearGuestBundles(): Promise<void> {
  try {
    await idbDeleteManuscripts(GUEST_STORAGE_KEY);
  } catch (err) {
    console.error(`[BunkoTaller] Error al limpiar manuscritos locales: ${formatRealError(err)}`);
  }
  try {
    localStorage.removeItem(GUEST_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export async function saveCloudBackup(uid: string, bundles: NovelBundle[]): Promise<void> {
  const key = `${CLOUD_BACKUP_PREFIX}${uid}`;
  await idbPutManuscripts(key, bundles);
}

export async function loadCloudBackup(uid: string): Promise<NovelBundle[]> {
  const key = `${CLOUD_BACKUP_PREFIX}${uid}`;
  try {
    const existing = await idbGetManuscripts(key);
    if (existing) {
      try {
        if (window.localStorage.getItem(key) !== null && existing.bundles.length > 0) {
          window.localStorage.removeItem(key);
        }
      } catch {
        // Ignore cleanup error
      }
      return existing.bundles;
    }

    const migrated = await migrateLegacyManuscriptKey(key, key);
    return migrated ?? [];
  } catch (err) {
    console.error(`[BunkoTaller] Error al cargar respaldo en IndexedDB: ${formatRealError(err)}`);
    // Fallback read without deleting legacy data
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
}

export async function fetchCloudNovels(uid: string): Promise<Novel[]> {
  const path = 'novels';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(QUERY_LIMITS.NOVELS),
    );
    const snap = await getDocs(q);
    const list: Novel[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? uid),
        title: String(data.title ?? ''),
        subtitle: String(data.subtitle ?? ''),
        genre: data.genre ?? 'Fantasía / Isekai',
        logline: String(data.logline ?? ''),
        openingHook: String(data.openingHook ?? ''),
        centralConflict: String(data.centralConflict ?? ''),
        theme: String(data.theme ?? ''),
        wordGoal: Number(data.wordGoal ?? 55000),
        coverPreset: data.coverPreset ?? 'fantasy_twilight',
        coverAccent: String(data.coverAccent ?? '#C81E3A'),
        totalWords: Number(data.totalWords ?? 0),
        chapterCount: Number(data.chapterCount ?? 0),
        createdAt: toMillis(data.createdAt),
        updatedAt: toMillis(data.updatedAt),
      };
    });
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchNovelSubcollections(
  uid: string,
  novelId: string,
): Promise<{ characters: CharacterSheet[]; world: WorldEntry[]; chapters: ChapterItem[] }> {
  const charPath = `novels/${novelId}/characters`;
  const worldPath = `novels/${novelId}/world`;
  const chapPath = `novels/${novelId}/chapters`;

  let characters: CharacterSheet[] = [];
  let world: WorldEntry[] = [];
  let chapters: ChapterItem[] = [];

  try {
    const charQ = query(
      collection(db, charPath),
      where('ownerId', '==', uid),
      limit(QUERY_LIMITS.CHARACTERS),
    );
    const charSnap = await getDocs(charQ);
    characters = charSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          novelId: String(data.novelId ?? novelId),
          name: String(data.name ?? ''),
          role: data.role ?? 'Secundario recurrente',
          ageAppearance: String(data.ageAppearance ?? ''),
          surfaceDesire: String(data.surfaceDesire ?? ''),
          internalNeed: String(data.internalNeed ?? ''),
          woundSecret: String(data.woundSecret ?? ''),
          quirkTrait: String(data.quirkTrait ?? ''),
          ability: String(data.ability ?? ''),
          protagonistBond: String(data.protagonistBond ?? ''),
          order: Number(data.order ?? 0),
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => a.order - b.order);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, charPath);
  }

  try {
    const worldQ = query(
      collection(db, worldPath),
      where('ownerId', '==', uid),
      limit(QUERY_LIMITS.WORLD),
    );
    const worldSnap = await getDocs(worldQ);
    world = worldSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          novelId: String(data.novelId ?? novelId),
          title: String(data.title ?? ''),
          category: data.category ?? 'Lugar Clave',
          sensoryDetails: String(data.sensoryDetails ?? ''),
          rulesLimits: String(data.rulesLimits ?? ''),
          plotImpact: String(data.plotImpact ?? ''),
          order: Number(data.order ?? 0),
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => a.order - b.order);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, worldPath);
  }

  try {
    const chapQ = query(
      collection(db, chapPath),
      where('ownerId', '==', uid),
      limit(QUERY_LIMITS.CHAPTERS),
    );
    const chapSnap = await getDocs(chapQ);
    chapters = chapSnap.docs
      .map((d) => {
        const data = d.data();
        const content = String(data.content ?? '');
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          novelId: String(data.novelId ?? novelId),
          actPhase: String(data.actPhase ?? ''),
          title: String(data.title ?? ''),
          povCharacterId: String(data.povCharacterId ?? ''),
          povCharacterName: String(data.povCharacterName ?? ''),
          sceneGoal: String(data.sceneGoal ?? ''),
          conflict: String(data.conflict ?? ''),
          cliffhanger: String(data.cliffhanger ?? ''),
          status: data.status ?? 'idea',
          wordGoal: Number(data.wordGoal ?? 3000),
          content,
          wordCount: Number(data.wordCount ?? countWords(content)),
          order: Number(data.order ?? 0),
          createdAt: toMillis(data.createdAt),
          updatedAt: toMillis(data.updatedAt),
        };
      })
      .sort((a, b) => a.order - b.order);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chapPath);
  }

  return { characters, world, chapters };
}

export async function createCloudNovelBundle(uid: string, bundle: NovelBundle): Promise<void> {
  const novelPath = `novels/${bundle.novel.id}`;
  const safeNovel = sanitizeNovelFields(bundle.novel, uid);
  const cappedChapters = bundle.chapters.slice(0, NOVEL_LIMITS.MAX_CHAPTERS);
  const cappedChars = bundle.characters.slice(0, QUERY_LIMITS.CHARACTERS);
  const cappedWorld = bundle.world.slice(0, QUERY_LIMITS.WORLD);

  safeNovel.chapterCount = cappedChapters.length;
  safeNovel.totalWords = cappedChapters.reduce((sum, ch) => sum + countWords(ch.content), 0);

  // Create parent novel first so subcollection Master Gate rules pass
  try {
    await setDoc(doc(db, 'novels', bundle.novel.id), {
      ...safeNovel,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, novelPath);
  }

  const allSubWrites: Array<{ path: string; ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];
  for (const ch of cappedChars) {
    allSubWrites.push({
      path: `novels/${bundle.novel.id}/characters/${ch.id}`,
      ref: doc(db, 'novels', bundle.novel.id, 'characters', ch.id),
      data: {
        ...sanitizeCharacterFields(ch, uid, bundle.novel.id),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }
  for (const w of cappedWorld) {
    allSubWrites.push({
      path: `novels/${bundle.novel.id}/world/${w.id}`,
      ref: doc(db, 'novels', bundle.novel.id, 'world', w.id),
      data: {
        ...sanitizeWorldFields(w, uid, bundle.novel.id),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }
  for (const chap of cappedChapters) {
    allSubWrites.push({
      path: `novels/${bundle.novel.id}/chapters/${chap.id}`,
      ref: doc(db, 'novels', bundle.novel.id, 'chapters', chap.id),
      data: {
        ...sanitizeChapterFields(chap, uid, bundle.novel.id),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  // Commit in chunks of 400 operations (Firestore batch max is 500)
  for (let i = 0; i < allSubWrites.length; i += 400) {
    const chunk = allSubWrites.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const item of chunk) {
      batch.set(item.ref, item.data);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, chunk[0]?.path ?? novelPath);
    }
  }
}

export async function updateCloudNovelMeta(uid: string, novel: Novel): Promise<void> {
  const path = `novels/${novel.id}`;
  const safe = sanitizeNovelFields(novel, uid);
  try {
    await updateDoc(doc(db, 'novels', novel.id), {
      title: safe.title,
      subtitle: safe.subtitle,
      genre: safe.genre,
      logline: safe.logline,
      openingHook: safe.openingHook,
      centralConflict: safe.centralConflict,
      theme: safe.theme,
      wordGoal: safe.wordGoal,
      coverPreset: safe.coverPreset,
      coverAccent: safe.coverAccent,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCloudNovelStats(
  novelId: string,
  totalWords: number,
  chapterCount: number,
): Promise<void> {
  const path = `novels/${novelId}`;
  try {
    await updateDoc(doc(db, 'novels', novelId), {
      totalWords: Math.max(0, Math.round(totalWords)),
      chapterCount: Math.max(0, Math.min(NOVEL_LIMITS.MAX_CHAPTERS, Math.round(chapterCount))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudNovelBundle(uid: string, novelId: string): Promise<void> {
  const sub = await fetchNovelSubcollections(uid, novelId);
  const refs = [
    ...sub.characters.map((c) => doc(db, 'novels', novelId, 'characters', c.id)),
    ...sub.world.map((w) => doc(db, 'novels', novelId, 'world', w.id)),
    ...sub.chapters.map((ch) => doc(db, 'novels', novelId, 'chapters', ch.id)),
  ];

  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(db);
    for (const ref of refs.slice(i, i + 400)) {
      batch.delete(ref);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `novels/${novelId}`);
    }
  }

  try {
    await deleteDoc(doc(db, 'novels', novelId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `novels/${novelId}`);
  }
}

export async function upsertCloudCharacter(
  uid: string,
  novelId: string,
  character: CharacterSheet,
  isNew: boolean,
): Promise<void> {
  const path = `novels/${novelId}/characters/${character.id}`;
  const safe = sanitizeCharacterFields(character, uid, novelId);
  try {
    if (isNew) {
      await setDoc(doc(db, 'novels', novelId, 'characters', character.id), {
        ...safe,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'novels', novelId, 'characters', character.id), {
        name: safe.name,
        role: safe.role,
        ageAppearance: safe.ageAppearance,
        surfaceDesire: safe.surfaceDesire,
        internalNeed: safe.internalNeed,
        woundSecret: safe.woundSecret,
        quirkTrait: safe.quirkTrait,
        ability: safe.ability,
        protagonistBond: safe.protagonistBond,
        order: safe.order,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      path,
    );
  }
}

export async function deleteCloudCharacter(novelId: string, characterId: string): Promise<void> {
  const path = `novels/${novelId}/characters/${characterId}`;
  try {
    await deleteDoc(doc(db, 'novels', novelId, 'characters', characterId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudWorldEntry(
  uid: string,
  novelId: string,
  entry: WorldEntry,
  isNew: boolean,
): Promise<void> {
  const path = `novels/${novelId}/world/${entry.id}`;
  const safe = sanitizeWorldFields(entry, uid, novelId);
  try {
    if (isNew) {
      await setDoc(doc(db, 'novels', novelId, 'world', entry.id), {
        ...safe,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'novels', novelId, 'world', entry.id), {
        title: safe.title,
        category: safe.category,
        sensoryDetails: safe.sensoryDetails,
        rulesLimits: safe.rulesLimits,
        plotImpact: safe.plotImpact,
        order: safe.order,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      path,
    );
  }
}

export async function deleteCloudWorldEntry(novelId: string, worldId: string): Promise<void> {
  const path = `novels/${novelId}/world/${worldId}`;
  try {
    await deleteDoc(doc(db, 'novels', novelId, 'world', worldId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudChapter(
  uid: string,
  novelId: string,
  chapter: ChapterItem,
  isNew: boolean,
): Promise<void> {
  const path = `novels/${novelId}/chapters/${chapter.id}`;
  const safe = sanitizeChapterFields(chapter, uid, novelId);
  try {
    if (isNew) {
      await setDoc(doc(db, 'novels', novelId, 'chapters', chapter.id), {
        ...safe,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'novels', novelId, 'chapters', chapter.id), {
        actPhase: safe.actPhase,
        title: safe.title,
        povCharacterId: safe.povCharacterId,
        povCharacterName: safe.povCharacterName,
        sceneGoal: safe.sceneGoal,
        conflict: safe.conflict,
        cliffhanger: safe.cliffhanger,
        status: safe.status,
        wordGoal: safe.wordGoal,
        content: safe.content,
        wordCount: safe.wordCount,
        order: safe.order,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      path,
    );
  }
}

export async function saveCloudChapterProse(
  uid: string,
  novelId: string,
  chapter: ChapterItem,
): Promise<void> {
  const path = `novels/${novelId}/chapters/${chapter.id}`;
  const safe = sanitizeChapterFields(chapter, uid, novelId);
  try {
    await updateDoc(doc(db, 'novels', novelId, 'chapters', chapter.id), {
      content: safe.content,
      wordCount: safe.wordCount,
      status: safe.status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function batchReorderCloudChapters(
  novelId: string,
  updates: Array<{ id: string; order: number }>,
): Promise<void> {
  if (updates.length === 0) return;
  for (let i = 0; i < updates.length; i += 400) {
    const batch = writeBatch(db);
    for (const item of updates.slice(i, i + 400)) {
      batch.update(doc(db, 'novels', novelId, 'chapters', item.id), {
        order: Math.round(item.order),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `novels/${novelId}/chapters`);
    }
  }
}

export async function batchCreateCloudChapters(
  uid: string,
  novelId: string,
  chapters: ChapterItem[],
): Promise<void> {
  if (chapters.length === 0) return;
  for (let i = 0; i < chapters.length; i += 400) {
    const batch = writeBatch(db);
    for (const chap of chapters.slice(i, i + 400)) {
      const safe = sanitizeChapterFields(chap, uid, novelId);
      batch.set(doc(db, 'novels', novelId, 'chapters', chap.id), {
        ...safe,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `novels/${novelId}/chapters`);
    }
  }
}

export async function deleteCloudChapter(novelId: string, chapterId: string): Promise<void> {
  const path = `novels/${novelId}/chapters/${chapterId}`;
  try {
    await deleteDoc(doc(db, 'novels', novelId, 'chapters', chapterId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function batchDeleteCloudChapters(
  novelId: string,
  chapterIds: string[],
): Promise<void> {
  if (chapterIds.length === 0) return;
  for (let i = 0; i < chapterIds.length; i += 400) {
    const batch = writeBatch(db);
    for (const id of chapterIds.slice(i, i + 400)) {
      batch.delete(doc(db, 'novels', novelId, 'chapters', id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `novels/${novelId}/chapters`);
    }
  }
}
