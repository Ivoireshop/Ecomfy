import { describe, expect, it } from "vitest";
import type { TutorialVideo } from "@/lib/academyCatalog";
import { startedOpenCourses } from "./studentCourses";

const video = (id: string, over: Partial<TutorialVideo> = {}) =>
  ({ id, price: 0, hasAccess: true, comingSoon: false, ...over }) as TutorialVideo;

describe("startedOpenCourses", () => {
  const all = [
    video("gratuite"),
    video("premium", { price: 5000 }),
    video("jamais-ouverte"),
    video("fermee", { price: 5000, hasAccess: false }),
    video("acquise", { price: 5000 }),
    video("bientot", { comingSoon: true }),
  ];
  const started = new Set(["gratuite", "premium", "fermee", "acquise", "bientot"]);

  it("ne garde que les formations commencées, ouvertes et non attribuées", () => {
    const rows = startedOpenCourses(all, started, new Set(["acquise"]), true);
    expect(rows.map((r) => [r.video.id, r.kind])).toEqual([["gratuite", "free"], ["premium", "premium"]]);
  });

  it("ne parle pas de Pass Premium à un compte qui n'en a pas (fondateur)", () => {
    const rows = startedOpenCourses(all, new Set(["premium"]), new Set(), false);
    expect(rows[0].kind).toBe("team");
  });
});
