import type { ReactNode } from "react";
import { useDisplayCurrency } from "@/hooks/useDisplayCurrency";
import { convertedLabel, formatXof } from "@/lib/displayCurrency";
import { cn } from "@/lib/utils";

interface PriceProps {
  amount: number | null | undefined;
  /** Devise du montant source, XOF par défaut. */
  currency?: string | null;
  /** Le prix FCFA tel qu'affiché sans conversion. */
  children: ReactNode;
}

/** Prix dans la devise choisie par l'acheteur (indicatif), sinon le prix FCFA passé en contenu. */
export function Price({ amount, currency, children }: PriceProps) {
  const { selected } = useDisplayCurrency();
  return <>{convertedLabel(amount, currency, selected) ?? children}</>;
}

/** Contenu propre au FCFA (unité écrite à part), masqué quand le prix est converti. */
export function XofOnly({ amount, currency, children }: PriceProps) {
  const { selected } = useDisplayCurrency();
  return convertedLabel(amount, currency, selected) ? null : <>{children}</>;
}

/** Sous un total converti : le montant FCFA réellement payé. Obligatoire près de tout paiement. */
export function CurrencyNotice({ amount, currency, className }: Omit<PriceProps, "children"> & { className?: string }) {
  const { selected } = useDisplayCurrency();
  if (!selected || !convertedLabel(amount, currency, selected)) return null;
  return (
    <div className={cn("text-left font-normal", className)}>
      <p className="flex justify-between gap-2 text-sm font-bold">
        <span>Vous payez</span>
        <span className="whitespace-nowrap">{formatXof(Number(amount), currency)}</span>
      </p>
      <p className="text-[11px] leading-snug opacity-70">
        Le montant en {selected.code} est indicatif. Pour un paiement par carte, votre banque applique son propre taux.
        {selected.code !== "EUR" && (
          <>
            {" "}
            <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" className="underline">Rates By Exchange Rate API</a>
          </>
        )}
      </p>
    </div>
  );
}
