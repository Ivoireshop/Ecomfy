import { describe, expect, it } from "vitest";
import {
  academyPriceLabel,
  isAcademyCourse,
  isTeamAccess,
  isPlayableInViewer,
  overviewProgress,
  thumbnailOf,
  toTutorialVideo,
  type AcademyCatalogRow,
} from "./academyCatalog";
import { youTubeIdFromUrl } from "./videoEmbed";

const row = (over: Partial<AcademyCatalogRow> = {}): AcademyCatalogRow => ({
  id: "c1",
  academy_key: "vid-ecomfy-config-main",
  title: "Création de boutique",
  description: "Tutoriel",
  academy_category: "ecomfy",
  level: "Débutant",
  tags: ["Boutique"],
  key_points: ["Point 1", "Point 2"],
  action_label: "Créer/Paramétrer ma boutique",
  action_route: "/shop-manager",
  is_featured: true,
  sort_order: 10,
  status: "published",
  price: 0,
  currency: "XOF",
  included_in_premium: true,
  image_url: null,
  lesson_count: 1,
  duration_label: "15 min",
  has_access: true,
  completed: false,
  video_url: "https://youtu.be/XOfjv1oX7Dc",
  lesson_id: "l1",
  ...over,
});

describe("youTubeIdFromUrl", () => {
  it("reconnaît les formes courantes", () => {
    expect(youTubeIdFromUrl("https://youtu.be/XOfjv1oX7Dc")).toBe("XOfjv1oX7Dc");
    expect(youTubeIdFromUrl("https://www.youtube.com/watch?v=vQxOtzYwS68&t=3")).toBe("vQxOtzYwS68");
    expect(youTubeIdFromUrl("https://youtube.com/shorts/vQxOtzYwS68")).toBe("vQxOtzYwS68");
  });
  it("refuse le reste", () => {
    expect(youTubeIdFromUrl(null)).toBeNull();
    expect(youTubeIdFromUrl("https://vimeo.com/123")).toBeNull();
    expect(youTubeIdFromUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("toTutorialVideo", () => {
  it("reprend tous les éléments du design", () => {
    const v = toTutorialVideo(row());
    expect(v).toMatchObject({
      youtubeId: "XOfjv1oX7Dc",
      youtubeUrl: "https://youtu.be/XOfjv1oX7Dc",
      duration: "15 min",
      category: "ecomfy",
      categoryLabel: "Prise en main Ecomfy",
      level: "Débutant",
      featured: true,
      comingSoon: false,
      keyPoints: ["Point 1", "Point 2"],
      actionLink: { label: "Créer/Paramétrer ma boutique", url: "/shop-manager" },
    });
    expect(isPlayableInViewer(v)).toBe(true);
    expect(thumbnailOf(v)).toBe("https://img.youtube.com/vi/XOfjv1oX7Dc/hqdefault.jpg");
  });

  it("bientôt disponible : non lisible", () => {
    const v = toTutorialVideo(row({ status: "coming_soon", has_access: false, video_url: null, lesson_id: null }));
    expect(v.comingSoon).toBe(true);
    expect(isPlayableInViewer(v)).toBe(false);
  });

  it("payant sans accès : ni vidéo ni miniature YouTube, l'image choisie reste", () => {
    const locked = toTutorialVideo(row({ price: "5000", has_access: false, video_url: null, lesson_id: null }));
    expect(locked.price).toBe(5000);
    expect(isPlayableInViewer(locked)).toBe(false);
    expect(thumbnailOf(locked)).toBeNull();
    expect(thumbnailOf({ ...locked, imageUrl: "https://cdn/x.jpg" })).toBe("https://cdn/x.jpg");
  });

  it("formation à plusieurs leçons : pas de lecteur direct", () => {
    const v = toTutorialVideo(row({ lesson_count: 3, video_url: null, lesson_id: null, duration_label: "42 min" }));
    expect(isPlayableInViewer(v)).toBe(false);
    expect(v.lessonCount).toBe(3);
  });

  it("valeurs manquantes : catégorie et niveau par défaut, pas de bouton incomplet, points vides retirés", () => {
    const v = toTutorialVideo(row({ academy_category: "autre", level: null, action_route: null, key_points: [" "] }));
    expect(v.category).toBe("ecomfy");
    expect(v.level).toBe("Tous niveaux");
    expect(v.actionLink).toBeUndefined();
    expect(v.keyPoints).toBeUndefined();
  });
});

describe("overviewProgress", () => {
  it("terminés parmi les contenus ouverts, arrondi", () => {
    expect(overviewProgress({ open: 3, completed: 1 })).toBe(33);
    expect(overviewProgress({ open: 2, completed: 2 })).toBe(100);
  });
  it("aucun contenu ouvert : 0 %", () => {
    expect(overviewProgress({ open: 0, completed: 0 })).toBe(0);
  });
});

describe("Nos formations", () => {
  it("range les contenus payants ou à plusieurs leçons parmi les formations", () => {
    expect(isAcademyCourse({ price: 0, lessonCount: 1 })).toBe(false);
    expect(isAcademyCourse({ price: 0, lessonCount: 0 })).toBe(false);
    expect(isAcademyCourse({ price: 500, lessonCount: 1 })).toBe(true);
    expect(isAcademyCourse({ price: 0, lessonCount: 3 })).toBe(true);
  });

  it("affiche le prix ou « Gratuite »", () => {
    expect(academyPriceLabel({ price: 0, currency: "XOF" })).toBe("Gratuite");
    expect(academyPriceLabel({ price: 500, currency: "XOF" })).toBe("500 FCFA");
    expect(academyPriceLabel({ price: 40, currency: "EUR" })).toBe("40 EUR");
  });
});

describe("Accès équipe", () => {
  it("ne signale que les contenus payants ouverts à un administrateur", () => {
    expect(isTeamAccess({ price: 500, hasAccess: true }, true)).toBe(true);
    expect(isTeamAccess({ price: 500, hasAccess: true }, false)).toBe(false); // acheteur ou abonné Premium
    expect(isTeamAccess({ price: 0, hasAccess: true }, true)).toBe(false);
    expect(isTeamAccess({ price: 500, hasAccess: false }, true)).toBe(false);
  });
});
