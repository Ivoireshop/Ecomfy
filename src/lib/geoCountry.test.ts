import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchVisitorCountry, normalizeCountry } from "./geoCountry";

const store = new Map<string, string>();
const memoryStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
};
vi.stubGlobal("sessionStorage", memoryStorage);
const reply = (ok: boolean, header: string | null) =>
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok, headers: { get: () => header } })));

afterEach(() => {
  store.clear();
  vi.unstubAllGlobals();
  vi.stubGlobal("sessionStorage", memoryStorage);
});

describe("normalizeCountry", () => {
  it("accepte deux lettres et refuse le reste", () => {
    expect(normalizeCountry(" fr ")).toBe("FR");
    for (const bad of ["", "FRA", "F1", "ZZ", "XX", null, undefined]) expect(normalizeCountry(bad)).toBeNull();
  });
});

describe("fetchVisitorCountry", () => {
  it("lit l'en-tête posé par Apache puis le garde pour la session", async () => {
    reply(true, "fr");
    expect(await fetchVisitorCountry()).toBe("FR");
    reply(true, "US");
    expect(await fetchVisitorCountry()).toBe("FR");
  });
  it("renvoie null sans en-tête, sur erreur HTTP ou réseau, sans mettre l'échec en cache", async () => {
    reply(true, null);
    expect(await fetchVisitorCountry()).toBeNull();
    reply(false, "FR");
    expect(await fetchVisitorCountry()).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("réseau"); }));
    expect(await fetchVisitorCountry()).toBeNull();
    reply(true, "CI");
    expect(await fetchVisitorCountry()).toBe("CI");
  });
});
