import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
const country = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/lib/geoCountry", () => ({ fetchVisitorCountry: () => country() }));

import { trackShopVisit } from "./trackShopVisit";

const visit = { shop_id: "s1", session_id: "x", referrer: "", page_path: "/", url_search: "" };
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  invoke.mockReset().mockResolvedValue({});
  country.mockReset();
});

describe("trackShopVisit", () => {
  it("joint le pays lu par Apache à la visite", async () => {
    country.mockResolvedValue("CI");
    trackShopVisit(visit);
    await flush();
    expect(invoke).toHaveBeenCalledWith("track-shop-visit", { body: { ...visit, visitor_country: "CI" } });
  });
  it("envoie quand même la visite sans pays", async () => {
    country.mockResolvedValue(null);
    trackShopVisit(visit);
    await flush();
    expect(invoke).toHaveBeenCalledWith("track-shop-visit", { body: visit });
  });
  it("n'échoue jamais, même si l'appel est refusé", async () => {
    country.mockResolvedValue("FR");
    invoke.mockRejectedValue(new Error("réseau"));
    expect(() => trackShopVisit(visit)).not.toThrow();
    await flush();
  });
});
