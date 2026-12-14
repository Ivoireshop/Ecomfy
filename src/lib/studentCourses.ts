import type { TutorialVideo } from "@/lib/academyCatalog";

/** D'où vient l'accès à une formation de l'Espace Étudiant. */
export type AccessKind = "owned" | "free" | "premium" | "team";

export const ACCESS_LABELS: Record<AccessKind, string> = {
  owned: "Acquise",
  free: "Gratuite",
  premium: "Pass Premium",
  team: "Accès équipe",
};

/**
 * Formations de l'Académie commencées et toujours ouvertes, sans accès attribué (celles-là sont déjà listées).
 * Une formation payante ouverte sans achat l'est par le Pass Premium, sinon par les droits d'administration.
 */
export function startedOpenCourses(
  videos: TutorialVideo[],
  startedIds: ReadonlySet<string>,
  ownedIds: ReadonlySet<string>,
  hasPremium: boolean,
): { video: TutorialVideo; kind: AccessKind }[] {
  return videos
    .filter((v) => !v.comingSoon && v.hasAccess && startedIds.has(v.id) && !ownedIds.has(v.id))
    .map((video) => ({ video, kind: video.price <= 0 ? "free" : hasPremium ? "premium" : "team" }));
}
