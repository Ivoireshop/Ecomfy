// Devise d'affichage choisie par l'acheteur. Magasin partagé sans fournisseur React : l'interrupteur et les taux sont
// lus une fois par page. Coupé ou lecture en échec : aucune conversion, la boutique s'affiche comme sans la fonction.

import { useEffect, useSyncExternalStore } from "react";
import { currencyDb as db } from "@/lib/currencyDb";
import { pickCurrency, REFERENCE_CODE, type DisplayCurrency } from "@/lib/displayCurrency";

const STORAGE_KEY = "ecomfy-display-currency";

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

const readStored = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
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
  emit({ available, selected: pickCurrency(readStored(), timeZone(), available) });
}

export function setDisplayCurrency(code: string) {
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* stockage indisponible : le choix vaut pour la page */
  }
  emit({ ...state, selected: state.available.find((c) => c.code === code && code !== REFERENCE_CODE) ?? null });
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
