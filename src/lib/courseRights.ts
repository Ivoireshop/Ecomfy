import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

/** Droits du compte connecté sur les formations (règle tenue en base : my_course_rights). */
export interface CourseRights {
  /** Peut créer des formations (aujourd'hui : fondateurs et co-fondateurs). */
  canAuthor: boolean;
  /** Gère toutes les formations de la plateforme. */
  isAdmin: boolean;
}

export const NO_COURSE_RIGHTS: CourseRights = { canAuthor: false, isAdmin: false };

// Fonction ajoutée par 20261210100000, absente des types générés.
const db = supabase as unknown as SupabaseClient;

/** En cas d'erreur de lecture, aucun droit : le bouton de création reste masqué, la base refuse de toute façon. */
export async function fetchMyCourseRights(): Promise<CourseRights> {
  const { data, error } = await db.rpc("my_course_rights");
  if (error || !data) return NO_COURSE_RIGHTS;
  const rights = data as { can_author?: boolean; is_admin?: boolean };
  return { canAuthor: rights.can_author === true, isAdmin: rights.is_admin === true };
}
