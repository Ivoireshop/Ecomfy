// Devise d'affichage choisie par l'acheteur. Magasin partagé sans fournisseur React : l'interrupteur et les taux sont
// lus une fois par page. Coupé ou lecture en échec : aucune conversion, la boutique s'affiche comme sans la fonction.

import { useEffect, useSyncExternalStore } from "react";
import { currencyDb as db } from "@/lib/currencyDb";
import { pickCurrency, type DisplayCurrency } from "@/lib/displayCurrency";
import { fetchVisitorCountry } from "@/lib/geoCountry";

interface State {
  available: DisplayCurrency[];
  selected: DisplayCurrency | null;
}

let state: State = { available: [], selected: null };
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const emit = (next: State) => {
  state = next;
  listeners.forEach((listener) => listener());
};

const timeZone = (): string | undefined => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};

async function load() {
  const settings = await db.from("currency_settings").select("enabled").maybeSingle();
  if (settings.error || !settings.data?.enabled) return;
  const rows = await db
    .from("display_currencies")
    .select("code, label, xof_per_unit")
    .eq("is_active", true)
    .order("code");
  if (rows.error) return;
  const available: DisplayCurrency[] = (rows.data ?? []).map((r) => ({
    code: r.code,
    label: r.label,
    xofPerUnit: Number(r.xof_per_unit),
  }));
  // Pays lu seulement quand la fonction est active et qu'une devise existe ; null = repli sur le fuseau.
  const country = available.length > 0 ? await fetchVisitorCountry() : null;
  emit({ available, selected: pickCurrency(timeZone(), available, country) });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getSnapshot = () => state;

export function useDisplayCurrency(): State {
  useEffect(() => {
    loading ??= load().catch(() => undefined);
  }, []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
