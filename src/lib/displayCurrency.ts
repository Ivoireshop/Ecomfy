// Devises d'affichage : conversion INDICATIVE d'un prix FCFA pour un acheteur étranger. Rien ici ne change un montant
// payé ni enregistré. Fonctions pures, sans accès réseau.

import { toFcfa } from "./shopFinance";

export interface DisplayCurrency {
  code: string;
  label: string;
  /** « 1 unité = X FCFA » */
  xofPerUnit: number;
}

export const REFERENCE_CODE = "XOF";
export const STALE_RATE_DAYS = 7;

const EURO_ZONES = [
  "Paris", "Brussels", "Luxembourg", "Berlin", "Madrid", "Rome", "Amsterdam", "Lisbon", "Vienna",
  "Dublin", "Athens", "Helsinki", "Monaco", "Malta", "Bratislava", "Ljubljana", "Riga", "Tallinn", "Vilnius", "Zagreb",
].map((city) => `Europe/${city}`);
const US_ZONES = [
  "New_York", "Chicago", "Denver", "Los_Angeles", "Phoenix", "Detroit", "Anchorage", "Boise",
].map((city) => `America/${city}`);
const CA_ZONES = ["Toronto", "Vancouver", "Montreal", "Edmonton", "Winnipeg", "Halifax"].map((city) => `America/${city}`);

/** Devise probable d'après le fuseau horaire (la langue du navigateur est trop souvent « fr-FR » en Côte d'Ivoire). */
export function currencyForTimeZone(timeZone: string | null | undefined): string | null {
  if (!timeZone) return null;
  if (EURO_ZONES.includes(timeZone)) return "EUR";
  if (US_ZONES.includes(timeZone) || timeZone === "Pacific/Honolulu") return "USD";
  if (CA_ZONES.includes(timeZone)) return "CAD";
  if (timeZone === "Europe/London") return "GBP";
  if (timeZone === "Europe/Zurich") return "CHF";
  return null;
}

const EURO_COUNTRIES = new Set([
  "AT", "BE", "BG", "HR", "CY", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PT", "SK", "SI", "ES",
  "MC", "SM", "VA", "AD",
]);

/** Devise probable d'après le code pays ISO (« FR »), ou null : FCFA seul (UEMOA, autres pays sans devise gérée). */
export function currencyForCountry(country: string | null | undefined): string | null {
  const code = String(country ?? "").trim().toUpperCase();
  if (EURO_COUNTRIES.has(code)) return "EUR";
  if (code === "US") return "USD";
  if (code === "CA") return "CAD";
  if (code === "GB") return "GBP";
  if (code === "CH" || code === "LI") return "CHF";
  return null;
}

const isCountryCode = (value: string | null | undefined): value is string => /^[A-Za-z]{2}$/.test(value ?? "");

/**
 * Devise à afficher, ou null pour le FCFA seul. Le pays (déduit de l'IP par le serveur) l'emporte ; sans pays connu,
 * le fuseau horaire sert de repli. Aucun choix manuel.
 */
export function pickCurrency(
  timeZone: string | null | undefined,
  available: DisplayCurrency[],
  country?: string | null,
): DisplayCurrency | null {
  const code = isCountryCode(country) ? currencyForCountry(country) : currencyForTimeZone(timeZone);
  return available.find((c) => c.code === code) ?? null;
}

/** Au centime supérieur. La marge évite qu'un montant juste (1 000,00) passe à 1 000,01 à cause des flottants. */
export function roundUpToCents(value: number): number {
  return Math.ceil(value * 100 - 1e-6) / 100;
}

export function formatCurrency(value: number, code: string): string {
  try {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${value.toFixed(2)} ${code}`;
  }
}

const sourceCode = (currency: string | null | undefined) =>
  String(currency || REFERENCE_CODE).replace(/^f?\s?cfa$/i, REFERENCE_CODE);

/** Montant réellement payé, « 9 900 FCFA ». */
export function formatXof(amount: number, sourceCurrency?: string | null): string {
  const xof = toFcfa(amount, sourceCode(sourceCurrency)) ?? amount;
  return `${new Intl.NumberFormat("fr-FR").format(Math.round(xof))} FCFA`;
}

/** « 15,25 € » (arrondi au centime supérieur), ou null s'il n'y a rien d'honnête à afficher (devise source sans parité fixe, montant nul...). */
export function convertedLabel(
  amount: number | null | undefined,
  sourceCurrency: string | null | undefined,
  target: DisplayCurrency | null,
): string | null {
  if (!target || !(target.xofPerUnit > 0) || !(Number(amount) > 0)) return null;
  const xof = toFcfa(Number(amount), sourceCode(sourceCurrency));
  if (xof === null) return null;
  return formatCurrency(roundUpToCents(xof / target.xofPerUnit), target.code);
}

/** Saisie fondateur : accepte « 607,5 » comme « 607.5 ». Null si ce n'est pas un nombre strictement positif. */
export function parseRate(input: string): number | null {
  const text = input.replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  return value > 0 && Number.isFinite(value) ? value : null;
}

/** Taux à vérifier : plus vieux que 7 jours. L'euro est à parité fixe, il ne vieillit pas. */
export function isRateStale(code: string, rateUpdatedAt: string, now: Date = new Date()): boolean {
  if (code === "EUR") return false;
  return now.getTime() - new Date(rateUpdatedAt).getTime() > STALE_RATE_DAYS * 86_400_000;
}

/** Réponse d'un service de taux en base XOF (« 1 XOF = rates[code] ») vers « 1 code = X FCFA ». */
export function rateFromXofBase(rates: Record<string, unknown> | null | undefined, code: string): number | null {
  const perXof = Number(rates?.[code]);
  if (!(perXof > 0)) return null;
  return Math.round((1 / perXof) * 1000) / 1000;
}
