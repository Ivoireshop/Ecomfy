import { describe, expect, it } from "vitest";
import { isXofCurrency } from "../../supabase/functions/_shared/pricing";
import {
  convertedLabel, currencyForTimeZone, formatXof, isRateStale, parseRate, pickCurrency, rateFromXofBase, type DisplayCurrency,
} from "./displayCurrency";

const eur: DisplayCurrency = { code: "EUR", label: "Euro", xofPerUnit: 655.957 };
const usd: DisplayCurrency = { code: "USD", label: "Dollar", xofPerUnit: 600 };
const plain = (s: string | null) => s?.replace(/\s/g, " ") ?? null;

describe("convertedLabel", () => {
  it("convertit un prix FCFA avec la parité de l'euro", () => {
    expect(plain(convertedLabel(655957, "XOF", eur))).toBe("1 000,00 €");
    expect(plain(convertedLabel(10000, "FCFA", eur))).toBe("15,25 €");
    expect(plain(convertedLabel(10000, null, usd))).toBe("16,67 $US");
  });
  it("arrondit au centime supérieur", () => {
    expect(plain(convertedLabel(9900, "XOF", eur))).toBe("15,10 €");
    expect(plain(convertedLabel(6001, "XOF", usd))).toBe("10,01 $US");
    expect(plain(convertedLabel(6000, "XOF", usd))).toBe("10,00 $US");
  });
  it("rappelle le montant réellement payé en FCFA", () => {
    expect(plain(formatXof(9900))).toBe("9 900 FCFA");
    expect(plain(formatXof(10, "EUR"))).toBe("6 560 FCFA");
  });
  it("n'affiche rien sans devise choisie, sans montant ou sans parité connue", () => {
    expect(convertedLabel(10000, "XOF", null)).toBeNull();
    expect(convertedLabel(0, "XOF", eur)).toBeNull();
    expect(convertedLabel(undefined, "XOF", eur)).toBeNull();
    expect(convertedLabel(10, "GHS", eur)).toBeNull();
  });
});

describe("choix de la devise", () => {
  it("reste en FCFA à Abidjan et propose l'euro à Paris", () => {
    expect(pickCurrency(null, "Africa/Abidjan", [eur, usd])).toBeNull();
    expect(pickCurrency(null, "Europe/Paris", [eur, usd])).toBe(eur);
    expect(currencyForTimeZone("America/Chicago")).toBe("USD");
  });
  it("respecte le choix de l'acheteur et ignore une devise désactivée", () => {
    expect(pickCurrency("XOF", "Europe/Paris", [eur])).toBeNull();
    expect(pickCurrency("USD", "Africa/Abidjan", [eur, usd])).toBe(usd);
    expect(pickCurrency("USD", "Europe/Paris", [eur])).toBe(eur);
    expect(pickCurrency("EUR", "Europe/Paris", [])).toBeNull();
  });
});

describe("saisie des taux", () => {
  it("lit la virgule et refuse le reste", () => {
    expect(parseRate("607,5")).toBe(607.5);
    expect(parseRate(" 655.957 ")).toBe(655.957);
    for (const bad of ["", "0", "-5", "abc", "1,2,3"]) expect(parseRate(bad)).toBeNull();
  });
  it("signale un taux de plus de 7 jours, sauf l'euro", () => {
    const now = new Date("2026-12-20T00:00:00Z");
    expect(isRateStale("USD", "2026-12-01T00:00:00Z", now)).toBe(true);
    expect(isRateStale("USD", "2026-12-18T00:00:00Z", now)).toBe(false);
    expect(isRateStale("EUR", "2026-01-01T00:00:00Z", now)).toBe(false);
  });
  it("inverse un taux en base XOF", () => {
    expect(rateFromXofBase({ USD: 0.0016 }, "USD")).toBe(625);
    expect(rateFromXofBase({}, "USD")).toBeNull();
  });
});

describe("devise imposée côté serveur", () => {
  it("n'accepte que le franc CFA d'Afrique de l'Ouest", () => {
    for (const ok of [undefined, null, "", "XOF", "xof", "FCFA", "F CFA"]) expect(isXofCurrency(ok)).toBe(true);
    for (const bad of ["EUR", "USD", "XAF", 1, {}]) expect(isXofCurrency(bad)).toBe(false);
  });
});
