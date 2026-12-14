// Annonces du fondateur : types, choix de l'annonce à afficher, texte de la fenêtre d'événement, mémoire de fermeture.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type AnnouncementKind = "info" | "maintenance" | "incident" | "success";

export type Announcement = {
  id: string;
  kind: AnnouncementKind;
  title: string;
  message: string | null;
  link_url: string | null;
  show_from: string;
  show_until: string | null;
  event_start: string | null;
  event_end: string | null;
  dismissible: boolean;
  is_published: boolean;
  updated_at: string;
};

type Table<Row> = { Row: Row; Insert: Partial<Row>; Update: Partial<Row>; Relationships: [] };
type AnnouncementDatabase = {
  public: {
    Tables: { announcements: Table<Announcement> };
    Views: Record<never, never>;
    Functions: Record<never, never>;
  };
};

// Table absente des types Supabase générés.
export const announcementDb = supabase as unknown as SupabaseClient<AnnouncementDatabase>;

export const ANNOUNCEMENT_COLUMNS =
  "id, kind, title, message, link_url, show_from, show_until, event_start, event_end, dismissible, is_published, updated_at";

export const KIND_LABELS: Record<AnnouncementKind, string> = {
  info: "Information",
  maintenance: "Maintenance programmée",
  incident: "Incident",
  success: "Bonne nouvelle",
};

// Plus grave d'abord : un incident passe devant une simple information.
const SEVERITY: Record<AnnouncementKind, number> = { incident: 3, maintenance: 2, info: 1, success: 0 };

export const isLive = (a: Announcement, now: Date = new Date()): boolean => {
  if (!a.is_published) return false;
  if (new Date(a.show_from) > now) return false;
  return !a.show_until || new Date(a.show_until) > now;
};

/** Annonces visibles, la plus grave d'abord, puis la plus récente. */
export const liveAnnouncements = (list: Announcement[], dismissed: Set<string>, now: Date = new Date()): Announcement[] =>
  list
    .filter((a) => isLive(a, now) && !(a.dismissible && dismissed.has(dismissKey(a))))
    .sort((a, b) => SEVERITY[b.kind] - SEVERITY[a.kind] || b.show_from.localeCompare(a.show_from));

/** La clé change quand le fondateur modifie l'annonce : elle réapparaît alors chez ceux qui l'avaient fermée. */
export const dismissKey = (a: Pick<Announcement, "id" | "updated_at">): string => `${a.id}@${a.updated_at}`;

const STORAGE_KEY = "ecomfy.announcements.dismissed";

export const loadDismissed = (): Set<string> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : []);
  } catch {
    return new Set();
  }
};

export const saveDismissed = (keys: Set<string>) => {
  try {
    // On garde les 50 dernières : la liste ne doit pas grossir indéfiniment.
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(keys).slice(-50)));
  } catch {
    /* stockage plein ou bloqué : l'annonce reviendra au prochain chargement */
  }
};

/** « 15 déc., 14:15 – 15:15 » (même jour) ou « 15 déc., 22:00 – 16 déc., 02:00 », dans le fuseau de l'utilisateur. */
export const formatEventWindow = (start: string | null, end: string | null, locale = "fr-FR"): string | null => {
  if (!start) return null;
  const s = new Date(start);
  if (Number.isNaN(s.getTime())) return null;
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  const head = `${day.format(s)}, ${time.format(s)}`;
  if (!end) return head;
  const e = new Date(end);
  if (Number.isNaN(e.getTime())) return head;
  return day.format(s) === day.format(e) ? `${head} – ${time.format(e)}` : `${head} – ${day.format(e)}, ${time.format(e)}`;
};

// ---- Secours : fichier statique du VPS, lu seulement quand la base ne répond pas ----

export const FALLBACK_URL = "/announcement.json";

/** Valide le contenu du fichier de secours (écrit à la main, donc à ne pas croire sur parole). */
export const parseFallback = (raw: unknown): Announcement | null => {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.active !== true) return null;
  const title = typeof r.title === "string" ? r.title.trim() : "";
  if (!title) return null;
  const kind = (["info", "maintenance", "incident", "success"] as const).find((k) => k === r.kind) ?? "incident";
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const date = (v: unknown) => {
    const s = str(v);
    return s && !Number.isNaN(new Date(s).getTime()) ? s : null;
  };
  const link = str(r.link_url);
  return {
    id: "fallback",
    kind,
    title: title.slice(0, 120),
    message: str(r.message)?.slice(0, 400) ?? null,
    link_url: link && /^https?:\/\//.test(link) ? link : null,
    show_from: "1970-01-01T00:00:00Z",
    show_until: date(r.show_until),
    event_start: date(r.event_start),
    event_end: date(r.event_end),
    dismissible: r.dismissible === true,
    is_published: true,
    updated_at: str(r.updated_at) ?? "fallback",
  };
};
