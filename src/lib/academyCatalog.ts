import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { youTubeIdFromUrl } from "@/lib/videoEmbed";
import { pageRange, type PageResult } from "@/lib/pagination";

/** Catégories de l'Académie (onglets de la vitrine). */
export const ACADEMY_CATEGORIES = {
  ecomfy: "Prise en main Ecomfy",
  facebook: "Publicités Facebook",
  sales: "Ventes & WhatsApp",
} as const;
export type AcademyCategory = keyof typeof ACADEMY_CATEGORIES;

export const ACADEMY_LEVELS = ["Débutant", "Intermédiaire", "Avancé", "Tous niveaux"] as const;
export type AcademyLevel = (typeof ACADEMY_LEVELS)[number];

/** Pages Ecomfy proposées comme cible du bouton d'action (liste fermée : pas de lien cassé ni externe). */
export const ACADEMY_ACTION_ROUTES: { route: string; label: string }[] = [
  { route: "/shop-manager", label: "Boutique" },
  { route: "/studio", label: "Studio IA" },
  { route: "/delivery-dashboard", label: "Livraisons" },
  { route: "/ecomfy-pay", label: "Ecomfy Pay" },
  { route: "/affiliate", label: "Affiliation" },
  { route: "/seo", label: "SEO Intelligence" },
  { route: "/library", label: "Bibliothèque" },
  { route: "/community", label: "Communauté" },
  { route: "/pricing", label: "Tarifs" },
  { route: "/student", label: "Espace Étudiant" },
];

/** Ligne renvoyée par la fonction SQL academy_catalog(). */
export interface AcademyCatalogRow {
  id: string;
  academy_key: string | null;
  title: string;
  description: string | null;
  academy_category: string | null;
  level: string | null;
  tags: string[] | null;
  key_points: string[] | null;
  action_label: string | null;
  action_route: string | null;
  is_featured: boolean;
  sort_order: number;
  status: "coming_soon" | "published";
  price: number | string | null;
  currency: string | null;
  included_in_premium: boolean;
  image_url: string | null;
  lesson_count: number;
  duration_label: string | null;
  has_access: boolean;
  completed: boolean;
  video_url: string | null;
  lesson_id: string | null;
  /** Lignes correspondant aux filtres, toutes pages confondues. */
  total_count?: number | string;
}

/** Contenu tel que l'affiche la vitrine (mêmes champs que l'ancienne liste écrite dans le code, plus l'accès). */
export interface TutorialVideo {
  id: string;
  title: string;
  description: string;
  youtubeId: string | null;
  youtubeUrl: string | null;
  duration: string;
  category: AcademyCategory;
  categoryLabel: string;
  level: string;
  featured?: boolean;
  /** Pas encore tourné : listé mais non lisible. */
  comingSoon?: boolean;
  tags: string[];
  keyPoints?: string[];
  actionLink?: { label: string; url: string };
  imageUrl: string | null;
  /** Leçon unique (tutoriel) : lue dans le lecteur de la vitrine et cochable. */
  lessonId: string | null;
  lessonCount: number;
  hasAccess: boolean;
  completed: boolean;
  price: number;
  currency: string;
  includedInPremium: boolean;
}

function asCategory(value: string | null): AcademyCategory {
  return value && value in ACADEMY_CATEGORIES ? (value as AcademyCategory) : "ecomfy";
}

export function toTutorialVideo(row: AcademyCatalogRow): TutorialVideo {
  const category = asCategory(row.academy_category);
  const youtubeId = youTubeIdFromUrl(row.video_url);
  const keyPoints = (row.key_points ?? []).filter((p) => p.trim() !== "");
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? "",
    youtubeId,
    youtubeUrl: youtubeId ? `https://youtu.be/${youtubeId}` : null,
    duration: row.duration_label ?? "",
    category,
    categoryLabel: ACADEMY_CATEGORIES[category],
    level: row.level ?? "Tous niveaux",
    featured: row.is_featured,
    comingSoon: row.status === "coming_soon",
    tags: row.tags ?? [],
    keyPoints: keyPoints.length ? keyPoints : undefined,
    actionLink: row.action_label && row.action_route ? { label: row.action_label, url: row.action_route } : undefined,
    imageUrl: row.image_url,
    lessonId: row.lesson_id,
    lessonCount: row.lesson_count ?? 0,
    hasAccess: row.has_access,
    completed: row.completed,
    price: Number(row.price ?? 0),
    currency: row.currency ?? "XOF",
    includedInPremium: row.included_in_premium,
  };
}

export type AcademyKind = "course" | "tutorial";

/** Rangé dans « Nos formations » : payant, ou plusieurs leçons. Même règle que academy_catalog(p_kind). */
export function isAcademyCourse(video: Pick<TutorialVideo, "price" | "lessonCount">): boolean {
  return video.price > 0 || video.lessonCount > 1;
}

/** Contenu payant ouvert à un fondateur ou co-fondateur par ses droits : un marchand, lui, le verrait fermé. */
export function isTeamAccess(video: Pick<TutorialVideo, "price" | "hasAccess">, isAdmin: boolean): boolean {
  return isAdmin && video.hasAccess && video.price > 0;
}

export function academyPriceLabel(video: Pick<TutorialVideo, "price" | "currency">): string {
  if (video.price <= 0) return "Gratuite";
  return `${video.price.toLocaleString("fr-FR")} ${video.currency === "XOF" ? "FCFA" : video.currency}`;
}

/** Lisible directement dans le lecteur de la vitrine (tutoriel d'une leçon YouTube accessible). */
export function isPlayableInViewer(video: TutorialVideo): boolean {
  return !video.comingSoon && video.hasAccess && !!video.youtubeId && !!video.lessonId;
}

/** Libellé du bouton de la carte : lire, suivre la formation, ou débloquer. */
export function academyPrimaryLabel(video: TutorialVideo): string {
  if (!video.hasAccess) return "Débloquer";
  return isPlayableInViewer(video) ? "Voir" : "Suivre";
}

/** Miniature : image choisie, sinon miniature YouTube (seulement si la vidéo est accessible), sinon aucune. */
export function thumbnailOf(video: TutorialVideo): string | null {
  if (video.imageUrl) return video.imageUrl;
  return video.youtubeId ? `https://img.youtube.com/vi/${video.youtubeId}/hqdefault.jpg` : null;
}

/** Synthèse de la vitrine (tout le catalogue, pas seulement la page affichée). */
export interface AcademyOverview {
  listed: number;
  published: number;
  open: number;
  completed: number;
  featured: TutorialVideo | null;
}

export const EMPTY_OVERVIEW: AcademyOverview = { listed: 0, published: 0, open: 0, completed: 0, featured: null };

/** Progression du bandeau : contenus terminés parmi les contenus publiés accessibles. */
export function overviewProgress(overview: Pick<AcademyOverview, "open" | "completed">): number {
  if (overview.open <= 0) return 0;
  return Math.min(100, Math.round((overview.completed / overview.open) * 100));
}

/** Grille de la vitrine : 3 colonnes sur ordinateur, donc 9 par page. */
export const ACADEMY_PAGE_SIZE = 9;

// Fonctions ajoutées par 20261210110000, absentes des types générés.
const db = supabase as unknown as SupabaseClient;

export async function fetchAcademyPage(args: {
  category: AcademyCategory | "all";
  kind?: AcademyKind;
  search: string;
  page: number;
  pageSize: number;
}): Promise<PageResult<TutorialVideo>> {
  const [from] = pageRange(args.page, args.pageSize);
  const { data, error } = await db.rpc("academy_catalog", {
    p_category: args.category === "all" ? null : args.category,
    p_search: args.search.trim() || null,
    p_limit: args.pageSize,
    p_offset: from,
    // Absent sans filtre : l'appel reste valable sur une base sans la migration 20261211100000.
    ...(args.kind ? { p_kind: args.kind } : {}),
  });
  if (error) throw error;
  const rows = (data ?? []) as AcademyCatalogRow[];
  return { rows: rows.map(toTutorialVideo), total: Number(rows[0]?.total_count ?? 0) };
}

export async function fetchAcademyOverview(): Promise<AcademyOverview> {
  const { data, error } = await db.rpc("academy_overview");
  if (error) throw error;
  const o = (data ?? {}) as Partial<Record<"listed" | "published" | "open" | "completed", number>> & {
    featured?: AcademyCatalogRow | null;
  };
  return {
    listed: Number(o.listed ?? 0),
    published: Number(o.published ?? 0),
    open: Number(o.open ?? 0),
    completed: Number(o.completed ?? 0),
    featured: o.featured ? toTutorialVideo(o.featured) : null,
  };
}

export async function markAcademyLesson(lessonId: string, done: boolean): Promise<void> {
  const { error } = await db.rpc("academy_mark_lesson", { p_content_id: lessonId, p_done: done });
  if (error) throw error;
}
