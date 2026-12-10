import { describe, expect, it } from "vitest";
import {
  draftFromItem,
  emptyDraft,
  parseTags,
  previewOf,
  validateDraft,
  type AcademyAdminItem,
  type AcademyDraft,
} from "./academyAdmin";

const complete = (over: Partial<AcademyDraft> = {}): AcademyDraft => ({
  ...emptyDraft(10),
  title: "Paramétrer le checkout",
  description: "Tutoriel complet pas à pas pour configurer le tunnel de commande.",
  status: "published",
  videoUrl: "https://youtu.be/vQxOtzYwS68",
  durationMinutes: "12",
  keyPoints: ["Checkout rapide", "Champs du formulaire"],
  ...over,
});

const item = (over: Partial<AcademyAdminItem> = {}): AcademyAdminItem => ({
  id: "c1",
  title: "Titre",
  description: "Description",
  academy_category: "facebook",
  level: "Avancé",
  academy_status: "coming_soon",
  is_featured: false,
  key_points: ["A", "B"],
  tags: ["FB Ads", "ROI"],
  action_label: "Ouvrir le Studio IA",
  action_route: "/studio",
  sort_order: 60,
  price: 0,
  included_in_premium: true,
  image_url: null,
  duration: "18 min",
  lessons: [],
  enrollment_count: 0,
  is_academy: true,
  is_published: false,
  short_description: null,
  currency: "XOF",
  whatsapp_group_link: null,
  ...over,
});

describe("validateDraft", () => {
  it("accepte un tutoriel publié complet", () => {
    expect(validateDraft(complete(), 1)).toEqual({});
  });

  it("brouillon : un titre suffit", () => {
    expect(validateDraft({ ...emptyDraft(10), title: "Idée" }, 0)).toEqual({});
  });

  it("publié sans vidéo ni durée ni points : refusé", () => {
    const e = validateDraft(complete({ videoUrl: "", durationMinutes: "", keyPoints: ["Un seul"] }), 0);
    expect(Object.keys(e).sort()).toEqual(["durationMinutes", "keyPoints", "videoUrl"]);
  });

  it("bientôt disponible : pas de vidéo exigée, mais la carte complète", () => {
    expect(validateDraft(complete({ status: "coming_soon", videoUrl: "" }), 0)).toEqual({});
  });

  it("formation à plusieurs leçons : pas de vidéo ni de durée exigées", () => {
    expect(validateDraft(complete({ videoUrl: "", durationMinutes: "" }), 3)).toEqual({});
  });

  it("refuse lien non YouTube, image non https, bouton incomplet, prix invalide", () => {
    const e = validateDraft(
      complete({ videoUrl: "https://vimeo.com/1", imageUrl: "http://x", actionRoute: "/studio", actionLabel: "", price: "150" }),
      1,
    );
    expect(e.videoUrl).toBeDefined();
    expect(e.imageUrl).toBeDefined();
    expect(e.actionLabel).toBeDefined();
    expect(e.price).toBeDefined();
  });

  it("refuse une page d'action hors liste, plus de 6 points, une mise en avant non publiée", () => {
    const e = validateDraft(
      complete({ status: "coming_soon", actionRoute: "/admin", actionLabel: "Go", keyPoints: ["1", "2", "3", "4", "5", "6", "7"], isFeatured: true }),
      0,
    );
    expect(e.actionRoute).toBeDefined();
    expect(e.keyPoints).toBeDefined();
    expect(e.isFeatured).toBeDefined();
  });
});

describe("parseTags", () => {
  it("nettoie, retire # et doublons", () => {
    expect(parseTags(" #Boutique, boutique ,, Paiements ")).toEqual(["Boutique", "Paiements"]);
  });
});

describe("draftFromItem / previewOf", () => {
  it("reprend une ligne « bientôt » avec sa durée texte", () => {
    const d = draftFromItem(item());
    expect(d).toMatchObject({ status: "coming_soon", durationMinutes: "18", tags: "FB Ads, ROI", actionRoute: "/studio", category: "facebook" });
  });

  it("reprend la vidéo d'un tutoriel", () => {
    const d = draftFromItem(item({ lessons: [{ id: "l1", module_id: "m1", content_url: "https://youtu.be/XOfjv1oX7Dc", duration_minutes: 15 }] }));
    expect(d.videoUrl).toBe("https://youtu.be/XOfjv1oX7Dc");
    expect(d.durationMinutes).toBe("15");
  });

  it("aperçu identique à la vitrine pour un élève qui a accès", () => {
    const p = previewOf(complete({ isFeatured: true, actionRoute: "/shop-manager", actionLabel: "Paramétrer mon Checkout" }), 1);
    expect(p).toMatchObject({
      youtubeId: "vQxOtzYwS68",
      duration: "12 min",
      categoryLabel: "Prise en main Ecomfy",
      featured: true,
      comingSoon: false,
      hasAccess: true,
      lessonId: "apercu",
      actionLink: { label: "Paramétrer mon Checkout", url: "/shop-manager" },
    });
  });

  it("aperçu d'une formation à plusieurs leçons : pas de lecteur direct", () => {
    const p = previewOf(complete({ videoUrl: "" }), 4);
    expect(p.lessonId).toBeNull();
    expect(p.lessonCount).toBe(4);
  });
});

describe("ancienne formation hors vitrine", () => {
  it("reprend statut, niveau et champs sans inventer de durée en minutes", () => {
    const d = draftFromItem(item({ is_academy: false, is_published: true, level: "débutant", duration: "4 semaines", currency: "EUR" }));
    expect(d).toMatchObject({ status: "published", level: "Débutant", durationMinutes: "", currency: "EUR", sortOrder: 0 });
  });

  it("le minimum de 200 ne vaut que pour le franc CFA", () => {
    expect(validateDraft(complete({ price: "50" }), 1).price).toBeDefined();
    expect(validateDraft(complete({ price: "50", currency: "EUR" }), 1).price).toBeUndefined();
  });
});
