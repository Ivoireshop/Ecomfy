import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
  ACADEMY_ACTION_ROUTES,
  ACADEMY_CATEGORIES,
  ACADEMY_LEVELS,
  type AcademyCategory,
  type TutorialVideo,
} from "@/lib/academyCatalog";
import { readPage, searchFilter, type PageResult } from "@/lib/pagination";
import { youTubeIdFromUrl } from "@/lib/videoEmbed";

// Colonnes ajoutées par 20261210110000, absentes des types générés.
const db = supabase as unknown as SupabaseClient;

export type AcademyStatus = "draft" | "coming_soon" | "published";

export const ACADEMY_STATUS_LABELS: Record<AcademyStatus, string> = {
  draft: "Brouillon",
  coming_soon: "Bientôt disponible",
  published: "Publié",
};

export const MAX_KEY_POINTS = 6;
export const MAX_TAGS = 10;
export const ACADEMY_ADMIN_PAGE_SIZE = 10;

/** Contenu d'Académie tel que l'édite le fondateur. */
export interface AcademyDraft {
  id: string | null;
  title: string;
  description: string;
  category: AcademyCategory;
  level: string;
  status: AcademyStatus;
  isFeatured: boolean;
  /** Lien YouTube de la leçon unique (tutoriel). Ignoré pour une formation à plusieurs leçons. */
  videoUrl: string;
  durationMinutes: string;
  imageUrl: string;
  tags: string;
  keyPoints: string[];
  actionRoute: string;
  actionLabel: string;
  price: string;
  includedInPremium: boolean;
  sortOrder: number;
  shortDescription: string;
  currency: string;
  whatsappLink: string;
}

/** Ligne de la liste fondateur. */
export interface AcademyAdminItem {
  id: string;
  title: string;
  description: string | null;
  academy_category: AcademyCategory;
  level: string | null;
  academy_status: AcademyStatus;
  is_featured: boolean;
  key_points: string[];
  tags: string[];
  action_label: string | null;
  action_route: string | null;
  sort_order: number;
  price: number;
  included_in_premium: boolean;
  image_url: string | null;
  duration: string | null;
  lessons: { id: string; module_id: string; content_url: string | null; duration_minutes: number | null }[];
  enrollment_count: number;
  /** Faux pour une formation créée avant l'Académie unifiée : absente de la vitrine tant qu'elle n'est pas enregistrée. */
  is_academy: boolean;
  is_published: boolean | null;
  short_description: string | null;
  currency: string | null;
  whatsapp_group_link: string | null;
}

/** `sortOrder` 0 : placé en fin de liste à l'enregistrement. */
export function emptyDraft(sortOrder = 0): AcademyDraft {
  return {
    id: null,
    title: "",
    description: "",
    category: "ecomfy",
    level: "Débutant",
    status: "draft",
    isFeatured: false,
    videoUrl: "",
    durationMinutes: "",
    imageUrl: "",
    tags: "",
    keyPoints: ["", ""],
    actionRoute: "",
    actionLabel: "",
    price: "0",
    includedInPremium: true,
    sortOrder,
    shortDescription: "",
    currency: "XOF",
    whatsappLink: "",
  };
}

/** Un tutoriel a au plus une leçon : il se règle entièrement dans le formulaire. */
export function isTutorial(item: Pick<AcademyAdminItem, "lessons">): boolean {
  return item.lessons.length <= 1;
}

export function draftFromItem(item: AcademyAdminItem): AcademyDraft {
  const lesson = item.lessons[0];
  const minutesFromText = item.duration?.match(/(\d+)\s*min/)?.[1] ?? "";
  // Les anciennes formations écrivent le niveau en minuscules.
  const level = ACADEMY_LEVELS.find((l) => l.toLowerCase() === item.level?.toLowerCase()) ?? "Tous niveaux";
  return {
    id: item.id,
    title: item.title,
    description: item.description ?? "",
    category: item.academy_category ?? "ecomfy",
    level,
    status: item.is_academy ? item.academy_status : item.is_published ? "published" : "draft",
    isFeatured: item.is_featured,
    videoUrl: isTutorial(item) ? lesson?.content_url ?? "" : "",
    durationMinutes: lesson?.duration_minutes ? String(lesson.duration_minutes) : minutesFromText,
    imageUrl: item.image_url ?? "",
    tags: item.tags.join(", "),
    keyPoints: item.key_points.length ? [...item.key_points] : ["", ""],
    actionRoute: item.action_route ?? "",
    actionLabel: item.action_label ?? "",
    price: String(item.price ?? 0),
    includedInPremium: item.included_in_premium,
    sortOrder: item.is_academy ? item.sort_order : 0,
    shortDescription: item.short_description ?? "",
    currency: item.currency ?? "XOF",
    whatsappLink: item.whatsapp_group_link ?? "",
  };
}

export function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  return raw
    .split(",")
    .map((t) => t.trim().replace(/^#/, ""))
    .filter((t) => t !== "" && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
}

/**
 * Erreurs bloquantes, champ par champ. `lessonCount` : leçons existantes (formation à plusieurs leçons gérée à part).
 * Un brouillon s'enregistre avec un titre seul ; « bientôt » et « publié » exigent la carte complète.
 */
export function validateDraft(draft: AcademyDraft, lessonCount: number): Partial<Record<keyof AcademyDraft, string>> {
  const errors: Partial<Record<keyof AcademyDraft, string>> = {};
  const visible = draft.status !== "draft";
  const tutorial = lessonCount <= 1;

  if (draft.title.trim().length < 3) errors.title = "Titre obligatoire (3 caractères au moins).";
  if (draft.title.trim().length > 140) errors.title = "Titre trop long (140 caractères au plus).";
  if (visible && draft.description.trim().length < 20) errors.description = "Description obligatoire (20 caractères au moins).";
  if (!(draft.category in ACADEMY_CATEGORIES)) errors.category = "Catégorie inconnue.";
  if (!(ACADEMY_LEVELS as readonly string[]).includes(draft.level)) errors.level = "Niveau inconnu.";

  const minutes = Number(draft.durationMinutes);
  if (draft.durationMinutes.trim() !== "" && (!Number.isInteger(minutes) || minutes < 1 || minutes > 600)) {
    errors.durationMinutes = "Durée en minutes, entre 1 et 600.";
  } else if (visible && tutorial && draft.durationMinutes.trim() === "") {
    errors.durationMinutes = "Durée obligatoire.";
  }

  if (draft.videoUrl.trim() !== "" && !youTubeIdFromUrl(draft.videoUrl)) {
    errors.videoUrl = "Lien YouTube non reconnu (youtu.be/… ou youtube.com/watch?v=…).";
  } else if (draft.status === "published" && tutorial && draft.videoUrl.trim() === "") {
    errors.videoUrl = "Un contenu publié a besoin de sa vidéo.";
  }

  if (draft.imageUrl.trim() !== "" && !/^https:\/\/\S+$/.test(draft.imageUrl.trim())) {
    errors.imageUrl = "Adresse d'image en https:// uniquement.";
  }

  const points = draft.keyPoints.map((p) => p.trim()).filter(Boolean);
  if (points.length > MAX_KEY_POINTS) errors.keyPoints = `${MAX_KEY_POINTS} points au plus.`;
  else if (visible && points.length < 2) errors.keyPoints = "Au moins 2 points « Ce que vous allez apprendre ».";
  else if (points.some((p) => p.length > 120)) errors.keyPoints = "Chaque point fait 120 caractères au plus.";

  if (parseTags(draft.tags).length > MAX_TAGS) errors.tags = `${MAX_TAGS} mots-clés au plus.`;

  const hasRoute = draft.actionRoute !== "";
  const hasLabel = draft.actionLabel.trim() !== "";
  if (hasRoute !== hasLabel) errors.actionLabel = "Choisissez la page ET le libellé du bouton, ou aucun des deux.";
  if (hasRoute && !ACADEMY_ACTION_ROUTES.some((r) => r.route === draft.actionRoute)) errors.actionRoute = "Page inconnue.";
  if (draft.actionLabel.trim().length > 40) errors.actionLabel = "Libellé trop long (40 caractères au plus).";

  const price = Number(draft.price);
  if (!Number.isInteger(price) || price < 0) errors.price = "Prix : nombre entier positif ou 0.";
  else if (draft.currency === "XOF" && price > 0 && price < 200) errors.price = "Prix minimum 200 FCFA (ou 0 pour gratuit).";

  if (draft.whatsappLink.trim() !== "" && !/^https:\/\/\S+$/.test(draft.whatsappLink.trim())) {
    errors.whatsappLink = "Lien en https:// uniquement.";
  }

  if (draft.isFeatured && draft.status !== "published") errors.isFeatured = "Seul un contenu publié peut être mis en avant.";

  return errors;
}

/** Aperçu : le contenu tel que la vitrine l'affichera (accès ouvert, comme pour un élève qui y a droit). */
export function previewOf(draft: AcademyDraft, lessonCount: number): TutorialVideo {
  const youtubeId = youTubeIdFromUrl(draft.videoUrl);
  const tutorial = lessonCount <= 1;
  const points = draft.keyPoints.map((p) => p.trim()).filter(Boolean);
  const minutes = draft.durationMinutes.trim();
  return {
    id: draft.id ?? "apercu",
    title: draft.title.trim() || "Titre du contenu",
    description: draft.description.trim() || "Description du contenu.",
    youtubeId: tutorial ? youtubeId : null,
    youtubeUrl: tutorial && youtubeId ? `https://youtu.be/${youtubeId}` : null,
    duration: minutes ? `${minutes} min` : "",
    category: draft.category,
    categoryLabel: ACADEMY_CATEGORIES[draft.category],
    level: draft.level,
    featured: draft.isFeatured,
    comingSoon: draft.status === "coming_soon",
    tags: parseTags(draft.tags),
    keyPoints: points.length ? points : undefined,
    actionLink: draft.actionRoute && draft.actionLabel.trim() ? { label: draft.actionLabel.trim(), url: draft.actionRoute } : undefined,
    imageUrl: draft.imageUrl.trim() || null,
    lessonId: tutorial && youtubeId ? "apercu" : null,
    lessonCount: tutorial ? (youtubeId ? 1 : 0) : lessonCount,
    hasAccess: true,
    completed: false,
    price: Number(draft.price) || 0,
    currency: draft.currency,
    includedInPremium: draft.includedInPremium,
  };
}

const ADMIN_COLUMNS =
  "id, title, description, academy_category, level, academy_status, is_featured, key_points, tags, action_label, " +
  "action_route, sort_order, price, included_in_premium, image_url, duration, " +
  "is_academy, is_published, short_description, currency, whatsapp_group_link, " +
  "course_modules(id, module_order, module_contents(id, module_id, content_url, duration_minutes, content_order)), " +
  "enrollments(count)";

interface RawAdminRow extends Omit<AcademyAdminItem, "lessons" | "enrollment_count"> {
  course_modules: { id: string; module_order: number; module_contents: (AcademyAdminItem["lessons"][number] & { content_order: number })[] }[] | null;
  enrollments: { count: number }[] | null;
}

function toAdminItem({ course_modules, enrollments, ...row }: RawAdminRow): AcademyAdminItem {
  return {
    ...row,
    price: Number(row.price ?? 0),
    key_points: row.key_points ?? [],
    tags: row.tags ?? [],
    lessons: (course_modules ?? [])
      .slice()
      .sort((a, b) => a.module_order - b.module_order)
      .flatMap((m) => (m.module_contents ?? []).slice().sort((a, b) => a.content_order - b.content_order))
      .map(({ id, module_id, content_url, duration_minutes }) => ({ id, module_id, content_url, duration_minutes })),
    enrollment_count: enrollments?.[0]?.count ?? 0,
  };
}

/** Une page de toutes les formations : la vitrine dans son ordre, puis les autres. Recherche sur le titre. */
export async function fetchAcademyAdminPage(args: { page: number; pageSize?: number; search?: string }): Promise<PageResult<AcademyAdminItem>> {
  const pageSize = args.pageSize ?? ACADEMY_ADMIN_PAGE_SIZE;
  const filter = searchFilter(["title"], args.search ?? "");
  const result = await readPage<RawAdminRow>(args.page, pageSize, (from, to) => {
    let query = db.from("courses").select(ADMIN_COLUMNS, { count: "exact" });
    if (filter) query = query.or(filter);
    return query
      .order("is_academy", { ascending: false })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);
  });
  return { rows: result.rows.map(toAdminItem), total: result.total };
}

/** Rang d'un nouveau contenu : après le dernier. */
async function nextSortOrder(): Promise<number> {
  const { data, error } = await db
    .from("courses")
    .select("sort_order")
    .eq("is_academy", true)
    .order("sort_order", { ascending: false })
    .limit(1);
  if (error) throw error;
  const last = (data as { sort_order: number }[] | null)?.[0]?.sort_order ?? 0;
  return last + 10;
}

/**
 * Enregistre le contenu. Pour un tutoriel, crée ou met à jour sa leçon vidéo unique.
 * Renvoie l'identifiant de la formation.
 */
export async function saveAcademyDraft(draft: AcademyDraft, existing: AcademyAdminItem | null): Promise<string> {
  const { data: auth } = await supabase.auth.getUser();
  const uid = auth.user?.id;
  if (!uid) throw new Error("Session expirée : reconnectez-vous.");

  const points = draft.keyPoints.map((p) => p.trim()).filter(Boolean);
  const minutes = draft.durationMinutes.trim() ? Number(draft.durationMinutes) : null;
  const fields = {
    title: draft.title.trim(),
    description: draft.description.trim() || null,
    academy_category: draft.category,
    level: draft.level,
    academy_status: draft.status,
    key_points: points,
    tags: parseTags(draft.tags),
    action_route: draft.actionRoute || null,
    action_label: draft.actionRoute ? draft.actionLabel.trim() : null,
    price: Number(draft.price),
    currency: draft.currency,
    short_description: draft.shortDescription.trim() || null,
    whatsapp_group_link: draft.whatsappLink.trim() || null,
    included_in_premium: draft.includedInPremium,
    image_url: draft.imageUrl.trim() || null,
    // Une durée libre d'une ancienne formation (« 4 semaines ») est conservée.
    duration: minutes ? `${minutes} min` : existing?.duration && !/min/.test(existing.duration) ? existing.duration : null,
    sort_order: draft.id || draft.sortOrder > 0 ? draft.sortOrder : await nextSortOrder(),
  };

  // Un seul contenu mis en avant : on retire d'abord l'ancien (index unique en base).
  if (draft.isFeatured) {
    let unset = db.from("courses").update({ is_featured: false }).eq("is_academy", true).eq("is_featured", true);
    if (draft.id) unset = unset.neq("id", draft.id);
    const { error } = await unset;
    if (error) throw error;
  }

  let courseId = draft.id;
  if (courseId) {
    const { error } = await db.from("courses").update({ ...fields, is_featured: draft.isFeatured, is_academy: true }).eq("id", courseId);
    if (error) throw error;
  } else {
    const { data, error } = await db
      .from("courses")
      .insert({ ...fields, is_featured: draft.isFeatured, is_academy: true, category: "academie", user_id: uid })
      .select("id")
      .single();
    if (error) throw error;
    courseId = (data as { id: string }).id;
  }

  const lessons = existing?.lessons ?? [];
  if (lessons.length <= 1 && draft.videoUrl.trim() !== "") {
    const lesson = lessons[0];
    if (lesson) {
      const { error } = await db
        .from("module_contents")
        .update({ title: fields.title, content_type: "video", content_url: draft.videoUrl.trim(), duration_minutes: minutes })
        .eq("id", lesson.id);
      if (error) throw error;
      await db.from("course_modules").update({ is_published: true }).eq("id", lesson.module_id);
    } else {
      const { data: mod, error: modError } = await db
        .from("course_modules")
        .insert({ course_id: courseId, title: "Tutoriel", module_order: 1, is_published: true })
        .select("id")
        .single();
      if (modError) throw modError;
      const { error } = await db.from("module_contents").insert({
        module_id: (mod as { id: string }).id,
        title: fields.title,
        content_type: "video",
        content_url: draft.videoUrl.trim(),
        duration_minutes: minutes,
        content_order: 1,
        is_mandatory: true,
      });
      if (error) throw error;
    }
  }

  return courseId as string;
}

/** Monte (-1) ou descend (+1) un contenu d'un rang, sur toute la liste (pas seulement la page affichée). */
export async function moveAcademyItem(courseId: string, delta: -1 | 1): Promise<void> {
  const { error } = await db.rpc("academy_move", { p_course_id: courseId, p_delta: delta });
  if (error) throw error;
}

export async function setAcademyFeatured(item: AcademyAdminItem): Promise<void> {
  const { error: unsetError } = await db
    .from("courses")
    .update({ is_featured: false })
    .eq("is_academy", true)
    .eq("is_featured", true)
    .neq("id", item.id);
  if (unsetError) throw unsetError;
  const { error } = await db.from("courses").update({ is_featured: true }).eq("id", item.id);
  if (error) throw error;
}

export const DELETE_BLOCKED_MESSAGE = "Des élèves sont inscrits : repassez ce contenu en brouillon au lieu de le supprimer.";

/** Supprime un contenu sans élève inscrit (la base refuse sinon, pour ne pas effacer des achats). */
export async function deleteAcademyItem(item: AcademyAdminItem): Promise<void> {
  if (item.enrollment_count > 0) throw new Error(DELETE_BLOCKED_MESSAGE);
  const { error } = await db.from("courses").delete().eq("id", item.id);
  if (error) throw new Error(error.message.includes("élèves inscrits") ? DELETE_BLOCKED_MESSAGE : error.message);
}
