import { useCallback, useEffect, useState } from "react";
import { Loader2, Megaphone, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { AnnouncementView } from "@/components/AnnouncementBanner";
import {
  ANNOUNCEMENT_COLUMNS,
  KIND_LABELS,
  announcementDb as db,
  isLive,
  type Announcement,
  type AnnouncementKind,
} from "@/lib/announcements";

type Draft = {
  kind: AnnouncementKind;
  title: string;
  message: string;
  link_url: string;
  show_from: string;
  show_until: string;
  event_start: string;
  event_end: string;
  dismissible: boolean;
};

const EMPTY: Draft = {
  kind: "maintenance", title: "", message: "", link_url: "",
  show_from: "", show_until: "", event_start: "", event_end: "", dismissible: true,
};

// <input type="datetime-local"> parle en heure locale, sans fuseau : on convertit explicitement.
const toIso = (local: string) => (local ? new Date(local).toISOString() : null);

const status = (a: Announcement, now = new Date()) => {
  if (!a.is_published) return { label: "Arrêtée", tone: "text-slate-400" };
  if (new Date(a.show_from) > now) return { label: "Programmée", tone: "text-sky-400" };
  if (a.show_until && new Date(a.show_until) <= now) return { label: "Expirée", tone: "text-slate-400" };
  return { label: "En cours", tone: "text-emerald-400" };
};

const fmt = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });

export const FounderAnnouncementsPanel = () => {
  const { toast } = useToast();
  const [rows, setRows] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);

  const load = useCallback(async () => {
    const { data, error: readError } = await db
      .from("announcements")
      .select(ANNOUNCEMENT_COLUMNS)
      .order("show_from", { ascending: false })
      .limit(50);
    setLoading(false);
    setError(!!readError);
    if (!readError) setRows(data ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const refused = (description?: string) =>
    toast({ title: "Modification refusée", description: description || "Réservé aux fondateurs.", variant: "destructive" });

  // .select() : une écriture bloquée par les droits ne renvoie pas d'erreur, seulement zéro ligne.
  const run = async (query: PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }>, success: string) => {
    setBusy(true);
    const { data, error: writeError } = await query;
    setBusy(false);
    if (writeError || !data?.length) {
      refused(writeError?.message);
      return false;
    }
    toast({ title: success });
    await load();
    return true;
  };

  const preview: Announcement = {
    id: "preview", kind: draft.kind, title: draft.title.trim() || "Titre de l'annonce",
    message: draft.message.trim() || null, link_url: draft.link_url.trim() || null,
    show_from: new Date().toISOString(), show_until: null,
    event_start: toIso(draft.event_start), event_end: toIso(draft.event_end),
    dismissible: draft.dismissible, is_published: true, updated_at: "",
  };

  const publish = async () => {
    if (!draft.title.trim()) return refused("Le titre est obligatoire.");
    if (draft.link_url.trim() && !/^https?:\/\//.test(draft.link_url.trim())) return refused("Le lien doit commencer par http:// ou https://.");
    const showFrom = toIso(draft.show_from) ?? new Date().toISOString();
    const showUntil = toIso(draft.show_until);
    if (showUntil && showUntil <= showFrom) return refused("La fin d'affichage doit être après le début.");
    const eventStart = toIso(draft.event_start);
    const eventEnd = toIso(draft.event_end);
    if (eventEnd && !eventStart) return refused("Indiquez aussi le début de l'événement.");
    if (eventStart && eventEnd && eventEnd < eventStart) return refused("La fin de l'événement doit être après son début.");
    const ok = await run(
      db.from("announcements").insert({
        kind: draft.kind, title: draft.title.trim(), message: draft.message.trim() || null,
        link_url: draft.link_url.trim() || null, show_from: showFrom, show_until: showUntil,
        event_start: eventStart, event_end: eventEnd, dismissible: draft.dismissible,
        is_published: true,
      }).select(),
      "Annonce publiée",
    );
    if (ok) setDraft(EMPTY);
  };

  const stopNow = (a: Announcement) =>
    run(db.from("announcements").update({ is_published: false }).eq("id", a.id).select(), "Annonce arrêtée");
  const remove = (a: Announcement) => {
    if (!window.confirm(`Supprimer l'annonce « ${a.title} » ?`)) return;
    return run(db.from("announcements").delete().eq("id", a.id).select(), "Annonce supprimée");
  };

  return (
    <div className="space-y-6">
      <Card className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
        <div>
          <h3 className="text-lg font-space font-bold text-white flex items-center gap-2"><Megaphone className="h-5 w-5" />Nouvelle annonce</h3>
          <p className="text-xs text-slate-400">
            Affichée en bandeau à tous les utilisateurs connectés (pas aux visiteurs). Les heures sont celles de votre navigateur.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-slate-300">Type</Label>
            <select
              value={draft.kind}
              onChange={(e) => set("kind", e.target.value as AnnouncementKind)}
              className="h-10 w-full rounded-md border border-slate-700 bg-slate-950 px-3 text-sm text-white"
            >
              {(Object.keys(KIND_LABELS) as AnnouncementKind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-300">Titre (120 caractères max)</Label>
            <Input value={draft.title} maxLength={120} onChange={(e) => set("title", e.target.value)} placeholder="Maintenance programmée" className="bg-slate-950 border-slate-700 text-white" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label className="text-slate-300">Message (optionnel, 400 caractères max)</Label>
            <Textarea value={draft.message} maxLength={400} rows={2} onChange={(e) => set("message", e.target.value)} placeholder="Certains services peuvent être indisponibles pendant cette période" className="bg-slate-950 border-slate-700 text-white" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label className="text-slate-300">Lien « En savoir plus » (optionnel)</Label>
            <Input value={draft.link_url} onChange={(e) => set("link_url", e.target.value)} placeholder="https://…" className="bg-slate-950 border-slate-700 text-white" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-300">Événement : début (affiché dans le bandeau)</Label>
            <Input type="datetime-local" value={draft.event_start} onChange={(e) => set("event_start", e.target.value)} className="bg-slate-950 border-slate-700 text-white" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-300">Événement : fin</Label>
            <Input type="datetime-local" value={draft.event_end} onChange={(e) => set("event_end", e.target.value)} className="bg-slate-950 border-slate-700 text-white" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-300">Afficher le bandeau à partir de (vide = maintenant)</Label>
            <Input type="datetime-local" value={draft.show_from} onChange={(e) => set("show_from", e.target.value)} className="bg-slate-950 border-slate-700 text-white" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-slate-300">Masquer le bandeau après (vide = jusqu'à arrêt manuel)</Label>
            <Input type="datetime-local" value={draft.show_until} onChange={(e) => set("show_until", e.target.value)} className="bg-slate-950 border-slate-700 text-white" />
          </div>
        </div>

        <label className="flex items-center gap-3 text-sm text-slate-300">
          <Switch
            checked={draft.dismissible}
            onCheckedChange={(v) => set("dismissible", v)}
            className="data-[state=checked]:bg-[#0E7C66] data-[state=unchecked]:bg-slate-600"
          />
          Les utilisateurs peuvent fermer le bandeau
        </label>

        <div className="space-y-1.5">
          <Label className="text-slate-300">Aperçu</Label>
          <div className="overflow-hidden rounded-xl"><AnnouncementView announcement={preview} onDismiss={() => undefined} /></div>
        </div>

        <Button onClick={publish} disabled={busy} className="rounded-xl bg-[#0E7C66] hover:bg-[#0b6552] font-bold">
          {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Publier l'annonce
        </Button>
      </Card>

      <Card className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 shadow-xl">
        <h3 className="text-lg font-space font-bold text-white mb-4">Annonces</h3>
        {loading ? (
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        ) : error ? (
          <p className="text-sm text-red-400">Impossible de charger les annonces.</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-400">Aucune annonce pour l'instant.</p>
        ) : (
          <ul className="space-y-3">
            {rows.map((a) => {
              const s = status(a);
              return (
                <li key={a.id} className="rounded-2xl border border-slate-800 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-bold text-white">{a.title} <span className="font-normal text-slate-400">· {KIND_LABELS[a.kind]}</span></p>
                    <span className={`text-xs font-bold ${s.tone}`}>{s.label}</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Affichée du {fmt(a.show_from)} {a.show_until ? `au ${fmt(a.show_until)}` : "jusqu'à arrêt manuel"}
                  </p>
                  <div className="flex gap-2">
                    {isLive(a) && (
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => stopNow(a)} className="h-8 rounded-xl bg-transparent border-slate-700 text-slate-200">
                        Arrêter maintenant
                      </Button>
                    )}
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => remove(a)} className="h-8 rounded-xl bg-transparent border-red-500/40 text-red-400 gap-1">
                      <Trash2 className="h-3.5 w-3.5" />Supprimer
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
};
