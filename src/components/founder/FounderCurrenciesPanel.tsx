import { useCallback, useEffect, useState } from "react";
import { currencyDb as db, type CurrencyRow as Row } from "@/lib/currencyDb";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { AlertTriangle, Loader2, Plus } from "lucide-react";
import { convertedLabel, isRateStale, parseRate, rateFromXofBase } from "@/lib/displayCurrency";

const RATE_URL = "https://open.er-api.com/v6/latest/XOF";

async function fetchTodayRate(code: string): Promise<number | null> {
  const response = await fetch(RATE_URL);
  if (!response.ok) return null;
  const body = await response.json();
  return rateFromXofBase(body?.rates, code);
}

export const FounderCurrenciesPanel = () => {
  const { toast } = useToast();
  const [enabled, setEnabled] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [newCode, setNewCode] = useState("");
  const [newLabel, setNewLabel] = useState("");

  const load = useCallback(async () => {
    const [settings, currencies] = await Promise.all([
      db.from("currency_settings").select("enabled").maybeSingle(),
      db.from("display_currencies").select("code, label, xof_per_unit, is_active, rate_updated_at").order("code"),
    ]);
    setLoading(false);
    if (settings.error || currencies.error) {
      setError(true);
      return;
    }
    setError(false);
    setEnabled(!!settings.data?.enabled);
    setRows(currencies.data ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const refused = (description?: string) =>
    toast({ title: "Modification refusée", description: description || "Réservé aux fondateurs.", variant: "destructive" });

  // .select() : une écriture bloquée par les droits ne renvoie pas d'erreur, seulement zéro ligne.
  const write = async (key: string, query: PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }>, success: string) => {
    setBusy(key);
    const { data, error: writeError } = await query;
    setBusy(null);
    if (writeError || !data?.length) {
      refused(writeError?.message);
      return false;
    }
    toast({ title: success });
    await load();
    return true;
  };

  const toggleFeature = (next: boolean) =>
    write("feature", db.from("currency_settings").update({ enabled: next }).eq("id", true).select(),
      next ? "Conversion des prix activée" : "Conversion des prix désactivée");

  const update = (code: string, values: Partial<Row>, success: string) =>
    write(code, db.from("display_currencies").update(values).eq("code", code).select(), success);

  const saveRate = async (row: Row) => {
    const rate = parseRate(drafts[row.code] ?? "");
    if (rate === null) return refused("Saisissez un nombre supérieur à zéro.");
    if (await update(row.code, { xof_per_unit: rate }, `Taux ${row.code} enregistré`)) {
      setDrafts(({ [row.code]: _saved, ...rest }) => rest);
    }
  };

  const propose = async (code: string) => {
    setBusy(code);
    const rate = await fetchTodayRate(code).catch(() => null);
    setBusy(null);
    if (rate === null) {
      toast({ title: "Taux du jour indisponible", description: "Saisissez-le à la main.", variant: "destructive" });
      return;
    }
    setDrafts((d) => ({ ...d, [code]: String(rate).replace(".", ",") }));
    toast({ title: "Taux proposé", description: "Vérifiez-le puis enregistrez." });
  };

  const add = async () => {
    const code = newCode.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code) || code === "XOF" || code === "XAF") return refused("Code à trois lettres attendu (ex. GBP). XOF est la référence.");
    if (!newLabel.trim()) return refused("Donnez un nom à la devise.");
    if (await write("new", db.from("display_currencies").insert({ code, label: newLabel.trim() }).select(), `${code} ajoutée (inactive)`)) {
      setNewCode("");
      setNewLabel("");
    }
  };

  if (loading) {
    return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-[#0E7C66]" aria-label="Chargement" /></div>;
  }
  if (error) {
    return (
      <div role="alert" className="text-center py-12 text-rose-400 text-xs font-semibold space-y-3">
        <p>Impossible de charger les devises.</p>
        <Button size="sm" variant="outline" onClick={load} className="border-slate-700 bg-transparent text-slate-200">Réessayer</Button>
      </div>
    );
  }

  return (
    <Card className="bg-slate-900/90 border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-space font-bold text-white">Conversion des prix pour les acheteurs</h3>
          <p className="text-xs text-slate-400">
            Affichage indicatif sur toutes les boutiques. Les commandes et les paiements restent en FCFA (XOF).
          </p>
          <p className={`mt-1 text-xs font-bold ${enabled ? "text-emerald-400" : "text-amber-300"}`}>
            {enabled ? "Activée : les acheteurs peuvent choisir une devise." : "Désactivée : les boutiques affichent uniquement le FCFA."}
          </p>
        </div>
        <Switch className="data-[state=checked]:bg-[#0E7C66] data-[state=unchecked]:bg-slate-600" checked={enabled} disabled={busy === "feature"} onCheckedChange={toggleFeature} aria-label="Activer la conversion des prix" />
      </div>

      <div className="space-y-3">
        {rows.map((row) => {
          const fixed = row.code === "EUR";
          const draft = drafts[row.code];
          const current = row.xof_per_unit === null ? null : Number(row.xof_per_unit);
          const previewRate = draft === undefined ? current : parseRate(draft);
          const preview = previewRate ? convertedLabel(10000, "XOF", { code: row.code, label: row.label, xofPerUnit: previewRate }) : null;
          return (
            <div key={row.code} className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-bold text-white">{row.code} <span className="font-normal text-slate-400">{row.label}</span></p>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">{row.is_active ? "Proposée" : "Masquée"}</span>
                  <Switch
                    className="data-[state=checked]:bg-[#0E7C66] data-[state=unchecked]:bg-slate-600"
                    checked={row.is_active}
                    disabled={busy === row.code || (!row.is_active && current === null)}
                    onCheckedChange={(next) => update(row.code, { is_active: next }, next ? `${row.code} proposée` : `${row.code} masquée`)}
                    aria-label={`Proposer ${row.code} aux acheteurs`}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor={`rate-${row.code}`} className="text-[11px] text-slate-400">1 {row.code} = … FCFA</Label>
                  <Input
                    id={`rate-${row.code}`}
                    inputMode="decimal"
                    disabled={fixed}
                    value={draft ?? (current === null ? "" : String(current).replace(".", ","))}
                    onChange={(e) => setDrafts((d) => ({ ...d, [row.code]: e.target.value }))}
                    className="w-36 bg-slate-950 border-slate-800 text-white"
                  />
                </div>
                {!fixed && (
                  <>
                    <Button size="sm" disabled={draft === undefined || busy === row.code} onClick={() => saveRate(row)} className="bg-[#0E7C66] hover:bg-[#0A6352] text-white">
                      Enregistrer
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy === row.code} onClick={() => propose(row.code)} className="border-slate-700 bg-transparent text-slate-200">
                      Proposer le taux du jour
                    </Button>
                  </>
                )}
              </div>

              <p className="text-[11px] text-slate-400">
                {preview ? `10 000 FCFA = ${preview}` : "Saisissez un taux pour pouvoir proposer cette devise."}
                {fixed
                  ? " · Parité fixe, non modifiable."
                  : current !== null && ` · Taux enregistré le ${new Date(row.rate_updated_at).toLocaleDateString("fr-FR")}.`}
              </p>
              {!fixed && current !== null && isRateStale(row.code, row.rate_updated_at) && (
                <p className="flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5" /> Taux de plus de 7 jours : vérifiez-le.
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-end gap-2 border-t border-slate-800 pt-4">
        <div className="space-y-1">
          <Label htmlFor="new-currency-code" className="text-[11px] text-slate-400">Code (ex. GBP)</Label>
          <Input id="new-currency-code" maxLength={3} value={newCode} onChange={(e) => setNewCode(e.target.value.toUpperCase())} className="w-24 bg-slate-950 border-slate-800 text-white" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="new-currency-label" className="text-[11px] text-slate-400">Nom</Label>
          <Input id="new-currency-label" maxLength={60} value={newLabel} onChange={(e) => setNewLabel(e.target.value)} className="w-52 bg-slate-950 border-slate-800 text-white" />
        </div>
        <Button size="sm" onClick={add} disabled={busy === "new"} className="bg-[#0E7C66] hover:bg-[#0A6352] text-white gap-1">
          <Plus className="h-4 w-4" /> Ajouter
        </Button>
      </div>

      <p className="text-[11px] text-slate-500">
        Taux du jour proposés par <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" className="underline">Rates By Exchange Rate API</a>.
      </p>
    </Card>
  );
};
