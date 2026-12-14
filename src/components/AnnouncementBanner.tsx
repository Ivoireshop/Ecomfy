import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Wrench, X, ChevronLeft, ChevronRight } from "lucide-react";
import {
  ANNOUNCEMENT_COLUMNS,
  FALLBACK_URL,
  announcementDb,
  dismissKey,
  formatEventWindow,
  liveAnnouncements,
  loadDismissed,
  parseFallback,
  saveDismissed,
  type Announcement,
  type AnnouncementKind,
} from "@/lib/announcements";

const REFRESH_MS = 5 * 60 * 1000;

const STYLES: Record<AnnouncementKind, { bar: string; icon: typeof Info }> = {
  info: { bar: "bg-sky-50 border-sky-200 text-sky-950", icon: Info },
  maintenance: { bar: "bg-amber-50 border-amber-200 text-amber-950", icon: Wrench },
  incident: { bar: "bg-red-50 border-red-200 text-red-950", icon: AlertTriangle },
  success: { bar: "bg-emerald-50 border-emerald-200 text-emerald-950", icon: CheckCircle2 },
};

type ViewProps = {
  announcement: Announcement;
  position?: { index: number; total: number; onPrev: () => void; onNext: () => void };
  onDismiss?: () => void;
};

/** Rendu du bandeau, aussi utilisé pour l'aperçu dans l'espace fondateur. */
export const AnnouncementView = ({ announcement: a, position, onDismiss }: ViewProps) => {
  const { bar, icon: Icon } = STYLES[a.kind];
  const windowText = formatEventWindow(a.event_start, a.event_end);
  return (
    <div role={a.kind === "incident" ? "alert" : "status"} className={`flex items-start gap-3 border-b px-4 py-2 text-sm ${bar}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 leading-snug">
        {a.link_url ? (
          <a href={a.link_url} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
            {a.title}
          </a>
        ) : (
          <span className="font-semibold">{a.title}</span>
        )}
        {a.message && <span className="opacity-80"> · {a.message}</span>}
        {windowText && <span className="opacity-80"> ({windowText})</span>}
      </p>
      {position && position.total > 1 && (
        <span className="flex shrink-0 items-center gap-1 text-xs opacity-80">
          <button type="button" onClick={position.onPrev} aria-label="Annonce précédente"><ChevronLeft className="h-4 w-4" /></button>
          {position.index + 1}/{position.total}
          <button type="button" onClick={position.onNext} aria-label="Annonce suivante"><ChevronRight className="h-4 w-4" /></button>
        </span>
      )}
      {a.dismissible && onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Masquer l'annonce" className="shrink-0 opacity-70 hover:opacity-100">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
};

/**
 * Bandeau d'annonces du fondateur, pour les utilisateurs connectés (monté dans ProtectedRoute).
 * Lecture en base ; si la base ne répond pas, lecture du fichier de secours /announcement.json (hébergé sur le VPS).
 */
export const AnnouncementBanner = () => {
  const [items, setItems] = useState<Announcement[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => loadDismissed());
  const [index, setIndex] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const { data, error } = await announcementDb
        .from("announcements")
        .select(ANNOUNCEMENT_COLUMNS)
        .eq("is_published", true)
        .order("show_from", { ascending: false })
        .limit(10);
      if (error) throw error;
      setItems(data ?? []);
    } catch {
      // Base injoignable : le fichier statique prend le relais.
      try {
        const response = await fetch(FALLBACK_URL, { cache: "no-store" });
        const fallback = response.ok ? parseFallback(await response.json()) : null;
        setItems(fallback ? [fallback] : []);
      } catch {
        /* rien à afficher : on garde l'état précédent */
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const visible = useMemo(() => liveAnnouncements(items, dismissed), [items, dismissed]);
  const current = visible[Math.min(index, Math.max(visible.length - 1, 0))];
  if (!current) return null;

  const dismiss = () => {
    const next = new Set(dismissed).add(dismissKey(current));
    setDismissed(next);
    saveDismissed(next);
    setIndex(0);
  };

  return (
    <div className="sticky top-0 z-40">
      <AnnouncementView
        announcement={current}
        onDismiss={dismiss}
        position={{
          index: visible.indexOf(current),
          total: visible.length,
          onPrev: () => setIndex((i) => (i - 1 + visible.length) % visible.length),
          onNext: () => setIndex((i) => (i + 1) % visible.length),
        }}
      />
    </div>
  );
};

export default AnnouncementBanner;
