import { describe, expect, it } from "vitest";
import { dismissKey, formatEventWindow, liveAnnouncements, parseFallback, type Announcement } from "./announcements";

const base: Announcement = {
  id: "a", kind: "info", title: "t", message: null, link_url: null,
  show_from: "2026-12-01T00:00:00Z", show_until: null, event_start: null, event_end: null,
  dismissible: true, is_published: true, updated_at: "u1",
};
const now = new Date("2026-12-14T12:00:00Z");

describe("liveAnnouncements", () => {
  it("masque brouillons, futures et expirées", () => {
    const list = [
      { ...base, id: "draft", is_published: false },
      { ...base, id: "future", show_from: "2026-12-20T00:00:00Z" },
      { ...base, id: "expired", show_until: "2026-12-10T00:00:00Z" },
      { ...base, id: "ok" },
    ];
    expect(liveAnnouncements(list, new Set(), now).map((a) => a.id)).toEqual(["ok"]);
  });
  it("met l'incident avant l'information", () => {
    const list = [{ ...base, id: "info" }, { ...base, id: "inc", kind: "incident" as const }];
    expect(liveAnnouncements(list, new Set(), now)[0].id).toBe("inc");
  });
  it("respecte la fermeture, sauf si non fermable ou modifiée", () => {
    const closed = new Set([dismissKey(base)]);
    expect(liveAnnouncements([base], closed, now)).toHaveLength(0);
    expect(liveAnnouncements([{ ...base, dismissible: false }], closed, now)).toHaveLength(1);
    expect(liveAnnouncements([{ ...base, updated_at: "u2" }], closed, now)).toHaveLength(1);
  });
});

describe("formatEventWindow", () => {
  it("renvoie null sans début", () => expect(formatEventWindow(null, null)).toBeNull());
  it("n'écrit la date de fin que si le jour change", () => {
    const same = formatEventWindow("2026-12-15T14:15:00", "2026-12-15T15:15:00")!;
    const other = formatEventWindow("2026-12-15T22:00:00", "2026-12-16T02:00:00")!;
    expect(same.match(/déc/g)).toHaveLength(1);
    expect(other.match(/déc/g)).toHaveLength(2);
  });
});

describe("parseFallback", () => {
  it("ignore un fichier inactif, vide ou illisible", () => {
    expect(parseFallback({ active: false, title: "x" })).toBeNull();
    expect(parseFallback({ active: true, title: " " })).toBeNull();
    expect(parseFallback(null)).toBeNull();
    expect(parseFallback("texte")).toBeNull();
  });
  it("valide type, lien et dates", () => {
    const a = parseFallback({ active: true, title: "Panne", kind: "bidon", link_url: "javascript:alert(1)", event_start: "pas une date" })!;
    expect(a.kind).toBe("incident");
    expect(a.link_url).toBeNull();
    expect(a.event_start).toBeNull();
    expect(a.dismissible).toBe(false);
  });
});
