import { setDisplayCurrency, useDisplayCurrency } from "@/hooks/useDisplayCurrency";
import { REFERENCE_CODE } from "@/lib/displayCurrency";
import { cn } from "@/lib/utils";

/** Choix de la devise affichée. Absent si la fonction est coupée ou si aucune devise n'est active. */
export function CurrencySelector({ className }: { className?: string }) {
  const { available, selected } = useDisplayCurrency();
  if (available.length === 0) return null;
  return (
    <select
      aria-label="Devise d'affichage des prix"
      value={selected?.code ?? REFERENCE_CODE}
      onChange={(e) => setDisplayCurrency(e.target.value)}
      className={cn("h-9 shrink-0 rounded-full border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700", className)}
    >
      <option value={REFERENCE_CODE}>FCFA</option>
      {available.map((c) => (
        <option key={c.code} value={c.code}>{c.code}</option>
      ))}
    </select>
  );
}
