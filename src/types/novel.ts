export type WorkspaceView =
  | 'library'
  | 'premise'
  | 'characters'
  | 'world'
  | 'outline'
  | 'generator'
  | 'manuscript';

export const NOVEL_GENRES = [
  'Fantasía / Isekai',
  'Sobrenatural Urbano',
  'Comedia Romántica',
  'Misterio y Suspenso',
  'Ciencia Ficción',
  'Fantasía Oscura',
  'Slice of Life',
  'Acción y Aventura',
] as const;

export type NovelGenre = (typeof NOVEL_GENRES)[number];

export const COVER_PRESETS = [
  'fantasy_twilight',
  'urban_rain',
  'celestial_garden',
  'typographic',
] as const;

export type CoverPreset = (typeof COVER_PRESETS)[number];

export const CHARACTER_ROLES = [
  'Protagonista',
  'Deuteragonista',
  'Antagonista',
  'Aliado clave',
  'Mentor',
  'Secundario recurrente',
] as const;

export type CharacterRole = (typeof CHARACTER_ROLES)[number];

export const WORLD_CATEGORIES = [
  'Sistema de Poder / Magia',
  'Lugar Clave',
  'Facción o Gremio',
  'Regla Social / Política',
  'Objeto o Reliquia',
  'Historia / Leyenda',
] as const;

export type WorldCategory = (typeof WORLD_CATEGORIES)[number];

export const CHAPTER_STATUSES = [
  'idea',
  'esquema',
  'borrador',
  'revisado',
] as const;

export type ChapterStatus = (typeof CHAPTER_STATUSES)[number];

export const CHAPTER_STATUS_LABELS: Record<ChapterStatus, string> = {
  idea: 'Idea',
  esquema: 'Esquema',
  borrador: 'Borrador',
  revisado: 'Revisado',
};

export const NOVEL_LIMITS = {
  TITLE_MAX: 200,
  SUBTITLE_MAX: 300,
  LOGLINE_MAX: 600,
  HOOK_MAX: 2000,
  CONFLICT_MAX: 2000,
  THEME_MAX: 600,
  WORD_GOAL_MIN: 1000,
  WORD_GOAL_MAX: 10000000,
  MAX_CHAPTERS: 1000,
} as const;

export const CHARACTER_LIMITS = {
  NAME_MAX: 120,
  AGE_APPEARANCE_MAX: 600,
  DESIRE_MAX: 800,
  NEED_MAX: 800,
  WOUND_MAX: 800,
  QUIRK_MAX: 600,
  ABILITY_MAX: 400,
  BOND_MAX: 800,
} as const;

export const WORLD_LIMITS = {
  TITLE_MAX: 160,
  SENSORY_MAX: 2000,
  RULES_MAX: 2000,
  IMPACT_MAX: 2000,
} as const;

export const CHAPTER_LIMITS = {
  ACT_MAX: 120,
  TITLE_MAX: 200,
  SCENE_GOAL_MAX: 1200,
  CONFLICT_MAX: 1200,
  CLIFFHANGER_MAX: 1200,
  WORD_GOAL_MIN: 100,
  WORD_GOAL_MAX: 20000,
  CONTENT_MAX: 150000,
} as const;

export const QUERY_LIMITS = {
  NOVELS: 50,
  CHARACTERS: 100,
  WORLD: 100,
  CHAPTERS: 1000,
} as const;

export interface Novel {
  id: string;
  ownerId: string;
  title: string;
  subtitle: string;
  genre: NovelGenre;
  logline: string;
  openingHook: string;
  centralConflict: string;
  theme: string;
  wordGoal: number;
  coverPreset: CoverPreset;
  coverAccent: string;
  totalWords: number;
  chapterCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface CharacterSheet {
  id: string;
  ownerId: string;
  novelId: string;
  name: string;
  role: CharacterRole;
  ageAppearance: string;
  surfaceDesire: string;
  internalNeed: string;
  woundSecret: string;
  quirkTrait: string;
  ability: string;
  protagonistBond: string;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface WorldEntry {
  id: string;
  ownerId: string;
  novelId: string;
  title: string;
  category: WorldCategory;
  sensoryDetails: string;
  rulesLimits: string;
  plotImpact: string;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface ChapterItem {
  id: string;
  ownerId: string;
  novelId: string;
  actPhase: string;
  title: string;
  povCharacterId: string;
  povCharacterName: string;
  sceneGoal: string;
  conflict: string;
  cliffhanger: string;
  status: ChapterStatus;
  wordGoal: number;
  content: string;
  wordCount: number;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface NovelBundle {
  novel: Novel;
  characters: CharacterSheet[];
  world: WorldEntry[];
  chapters: ChapterItem[];
}
