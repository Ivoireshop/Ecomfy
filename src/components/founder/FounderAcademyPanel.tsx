import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AcademyFeaturedCard, AcademyVideoCard } from "@/components/academy/AcademyCards";
import { CourseModulesManager } from "@/components/CourseModulesManager";
import { CourseStudents } from "@/components/founder/CourseStudents";
import { ListPagination } from "@/components/ListPagination";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fetchMyCourseRights } from "@/lib/courseRights";
import { usePagedList } from "@/hooks/usePagedList";
import { ACADEMY_ACTION_ROUTES, ACADEMY_CATEGORIES, ACADEMY_LEVELS, type AcademyCategory } from "@/lib/academyCatalog";
import {
  ACADEMY_ADMIN_PAGE_SIZE,
  ACADEMY_STATUS_LABELS,
  MAX_KEY_POINTS,
  deleteAcademyItem,
  draftFromItem,
  emptyDraft,
  fetchAcademyAdminPage,
  moveAcademyItem,
  previewOf,
  saveAcademyDraft,
  setAcademyFeatured,
  validateDraft,
  type AcademyAdminItem,
  type AcademyDraft,
  type AcademyStatus,
} from "@/lib/academyAdmin";

const STATUS_STYLES: Record<AcademyStatus, string> = {
  draft: "bg-slate-700 text-slate-200",
  coming_soon: "bg-amber-500/20 text-amber-300",
  published: "bg-emerald-500/20 text-emerald-300",
};

const fieldClass = "bg-slate-950 border-slate-800 text-white placeholder:text-slate-500";
const NO_ACTION = "__none__";

function priceLabel(item: Pick<AcademyAdminItem, "price" | "included_in_premium" | "currency">): string {
  if (item.price <= 0) return "Gratuit";
  const unit = !item.currency || item.currency === "XOF" ? "FCFA" : item.currency;
  const amount = `${item.price.toLocaleString("fr-FR")} ${unit}`;
  return item.included_in_premium ? `${amount} · inclus dans le Pass Premium` : `${amount} · hors Pass`;
}

const statusOf = (item: AcademyAdminItem): AcademyStatus =>
  item.is_academy ? item.academy_status : item.is_published ? "published" : "draft";

/** Onglet « Académie » du tableau de bord fondateur : vitrine /academy, leçons et élèves. */
export const FounderAcademyPanel = () => {
  const [opened, setOpened] = useState<AcademyAdminItem | null>(null);
  const [canAuthor, setCanAuthor] = useState<boolean | null>(null);
  useEffect(() => {
    // Le tableau de bord s'ouvre aussi à d'autres rôles : créer et modifier reste réservé (règle tenue en base).
    let cancelled = false;
    void fetchMyCourseRights().then((rights) => {
      if (!cancelled) setCanAuthor(rights.canAuthor);
    });
    return () => { cancelled = true; };
  }, []);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<AcademyDraft | null>(null);
  const [editing, setEditing] = useState<AcademyAdminItem | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [toDelete, setToDelete] = useState<AcademyAdminItem | null>(null);

  const list = usePagedList({
    fetchPage: ({ page, pageSize, search: term }) => fetchAcademyAdminPage({ page, pageSize, search: term }),
    search,
    pageSize: ACADEMY_ADMIN_PAGE_SIZE,
  });
  const items = list.rows;
  const offset = (list.page - 1) * list.pageSize;
  const load = list.reload;
  const lessonCount = editing?.lessons.length ?? 0;
  const errors = useMemo(() => (draft ? validateDraft(draft, lessonCount) : {}), [draft, lessonCount]);
  const preview = useMemo(() => (draft ? previewOf(draft, lessonCount) : null), [draft, lessonCount]);

  const update = <K extends keyof AcademyDraft>(key: K, value: AcademyDraft[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));

  const openNew = () => {
    setShowErrors(false);
    setEditing(null);
    setDraft(emptyDraft());
  };

  const openEdit = (item: AcademyAdminItem) => {
    setShowErrors(false);
    setEditing(item);
    setDraft(draftFromItem(item));
  };

  const closeEditor = () => {
    if (busy) return;
    setDraft(null);
    setEditing(null);
  };

  const save = async () => {
    if (!draft) return;
    if (Object.keys(errors).length > 0) {
      setShowErrors(true);
      toast.error("Complétez les champs signalés avant d'enregistrer.");
      return;
    }
    setBusy(true);
    try {
      await saveAcademyDraft(draft, editing);
      toast.success(draft.id ? "Contenu mis à jour." : "Contenu créé (placé en fin de liste).");
      setDraft(null);
      setEditing(null);
      load();
    } catch (err) {
      console.error("Académie : enregistrement", err);
      toast.error(err instanceof Error ? err.message : "Enregistrement impossible.");
    } finally {
      setBusy(false);
    }
  };

  const move = async (item: AcademyAdminItem, delta: -1 | 1) => {
    setBusy(true);
    try {
      await moveAcademyItem(item.id, delta);
      load();
    } catch (err) {
      console.error("Académie : ordre", err);
      toast.error("Ordre non enregistré.");
    } finally {
      setBusy(false);
    }
  };

  const feature = async (item: AcademyAdminItem) => {
    setBusy(true);
    try {
      await setAcademyFeatured(item);
      toast.success("Tutoriel recommandé mis à jour.");
      load();
    } catch (err) {
      console.error("Académie : mise en avant", err);
      toast.error("Mise en avant impossible.");
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setBusy(true);
    try {
      await deleteAcademyItem(toDelete);
      toast.success("Contenu supprimé.");
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Suppression impossible.");
    } finally {
      setBusy(false);
      setToDelete(null);
    }
  };

  if (canAuthor === false) {
    return <p className="text-center py-12 text-slate-400 text-xs font-semibold">La gestion de l'Académie est réservée aux fondateurs et co-fondateurs.</p>;
  }

  if (canAuthor === null || (list.loading && items.length === 0 && !list.error)) {
    return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-[#0E7C66]" aria-label="Chargement" /></div>;
  }

  if (list.error) {
    return (
      <div role="alert" className="text-center py-12 text-rose-400 text-xs font-semibold space-y-3">
        <p>Impossible de charger les contenus de l'Académie.</p>
        <Button size="sm" variant="outline" onClick={load} className="border-slate-700 bg-transparent text-slate-200">Réessayer</Button>
      </div>
    );
  }

  const err = (key: keyof AcademyDraft) =>
    showErrors && errors[key] ? <p className="text-[11px] font-semibold text-rose-400">{errors[key]}</p> : null;

  if (opened) {
    return (
      // Fond clair : l'éditeur de leçons et la liste des élèves viennent de l'espace marchand.
      <div className="rounded-3xl bg-background text-foreground p-4 sm:p-6 space-y-5 mb-24">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={() => { setOpened(null); load(); }}>← Retour à la liste</Button>
          <h3 className="text-lg font-space font-bold min-w-0 break-words">{opened.title}</h3>
        </div>
        <Tabs defaultValue="lessons">
          <TabsList>
            <TabsTrigger value="lessons"><BookOpen className="h-4 w-4 mr-2" />Leçons</TabsTrigger>
            <TabsTrigger value="students"><Users className="h-4 w-4 mr-2" />Élèves</TabsTrigger>
          </TabsList>
          <TabsContent value="lessons" className="mt-5">
            <CourseModulesManager courseId={opened.id} />
          </TabsContent>
          <TabsContent value="students" className="mt-5">
            <CourseStudents courseId={opened.id} courseTitle={opened.title} price={opened.price} currency={opened.currency || "XOF"} />
          </TabsContent>
        </Tabs>
      </div>
    );
  }

  return (
    <Card className="bg-slate-900/90 border-slate-800 rounded-3xl p-4 sm:p-6 shadow-xl space-y-6 mb-24">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-space font-bold text-white flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-emerald-400" /> Académie : formations et tutoriels
          </h3>
          <p className="text-xs text-slate-400 max-w-2xl">
            Ce que les marchands voient dans le menu Académie. Un contenu « Bientôt disponible » apparaît en carte grise ;
            un brouillon reste invisible. Modules et élèves : bouton « Leçons et élèves » de chaque ligne.
          </p>
        </div>
        <Button onClick={openNew} disabled={busy} className="bg-[#0E7C66] hover:bg-[#0A6352] text-white shrink-0">
          <Plus className="h-4 w-4 mr-2" /> Nouveau contenu
        </Button>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher un titre…"
          aria-label="Rechercher un contenu de l'Académie"
          className={`${fieldClass} pl-9`}
        />
      </div>

      {items.length === 0 ? (
        <p className="text-center py-10 text-slate-500 text-xs font-semibold">
          {list.search ? `Aucun contenu ne correspond à « ${list.search} ».` : "Aucun contenu pour le moment."}
        </p>
      ) : (
        <ul className={`space-y-2 transition-opacity ${list.loading ? "opacity-60" : ""}`}>
          {items.map((item, index) => (
            <li key={item.id} className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center gap-3">
              <div className="flex lg:flex-col gap-1 shrink-0">
                <Button size="icon" variant="ghost" className="h-7 w-7 text-slate-400 hover:text-white" disabled={busy || !!list.search || !item.is_academy || offset + index === 0} onClick={() => void move(item, -1)} aria-label={`Monter : ${item.title}`}>
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button size="icon" variant="ghost" className="h-7 w-7 text-slate-400 hover:text-white" disabled={busy || !!list.search || !item.is_academy || offset + index === list.total - 1 || items[index + 1]?.is_academy === false} onClick={() => void move(item, 1)} aria-label={`Descendre : ${item.title}`}>
                  <ArrowDown className="h-4 w-4" />
                </Button>
              </div>
              <div className="flex-1 min-w-0 space-y-1.5">
                <p className="text-sm font-bold text-white flex items-center gap-2">
                  {item.is_featured && <Star className="h-4 w-4 text-amber-300 fill-amber-300 shrink-0" aria-label="Mis en avant" />}
                  <span className="truncate">{item.title}</span>
                </p>
                <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  <span className={`px-2 py-0.5 rounded-md ${STATUS_STYLES[statusOf(item)]}`}>{ACADEMY_STATUS_LABELS[statusOf(item)]}</span>
                  <span className={`px-2 py-0.5 rounded-md ${item.is_academy ? "bg-slate-800 text-slate-300" : "bg-violet-500/20 text-violet-300"}`}>
                    {item.is_academy ? ACADEMY_CATEGORIES[item.academy_category] : "Hors vitrine"}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300">
                    {item.lessons.length === 0 ? "Aucune leçon" : item.lessons.length === 1 ? "1 vidéo" : `${item.lessons.length} leçons`}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300">{priceLabel(item)}</span>
                  {item.enrollment_count > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300">{item.enrollment_count} inscription(s)</span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                {item.is_academy && item.academy_status === "published" && !item.is_featured && (
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => void feature(item)} className="border-slate-700 bg-transparent text-slate-200">
                    <Star className="h-3.5 w-3.5 mr-1.5" /> Mettre en avant
                  </Button>
                )}
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setOpened(item)} className="border-slate-700 bg-transparent text-slate-200">
                  <Users className="h-3.5 w-3.5 mr-1.5" /> Leçons et élèves
                </Button>
                <Button size="sm" disabled={busy} onClick={() => openEdit(item)} className="bg-[#0E7C66] hover:bg-[#0A6352] text-white">
                  <Pencil className="h-3.5 w-3.5 mr-1.5" /> Modifier
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setToDelete(item)} className="border-rose-900 bg-transparent text-rose-300 hover:bg-rose-950" aria-label={`Supprimer : ${item.title}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ListPagination tone="dark" page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} disabled={list.loading || busy} />
      {list.search && items.length > 0 && (
        <p className="text-[11px] text-slate-500">Effacez la recherche pour changer l'ordre d'affichage.</p>
      )}

      {/* Éditeur avec aperçu en direct */}
      <Dialog open={!!draft} onOpenChange={(open) => !open && closeEditor()}>
        <DialogContent className="max-w-6xl w-[calc(100vw-1.5rem)] max-h-[92vh] overflow-y-auto p-0 bg-slate-900 border-slate-800 text-white [&>button]:hidden">
          {draft && preview && (
            <div className="grid grid-cols-1 xl:grid-cols-2">
              <div className="p-5 sm:p-6 space-y-5 border-b xl:border-b-0 xl:border-r border-slate-800">
                <DialogHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                  <div>
                    <DialogTitle className="text-lg font-space font-bold text-white">
                      {draft.id ? "Modifier le contenu" : "Nouveau contenu d'Académie"}
                    </DialogTitle>
                    <DialogDescription className="text-xs text-slate-400">
                      L'aperçu <span className="hidden xl:inline">à droite</span><span className="xl:hidden">en bas du formulaire</span> est exactement ce que verront les marchands.
                    </DialogDescription>
                  </div>
                  <button onClick={closeEditor} aria-label="Fermer" className="p-2 text-slate-400 hover:text-white rounded-xl bg-slate-800/80">
                    <X className="h-4 w-4" />
                  </button>
                </DialogHeader>

                {editing && !editing.is_academy && (
                  <p className="flex items-start gap-1.5 text-[11px] text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    Cette formation n'est pas encore dans la vitrine : à l'enregistrement elle y sera ajoutée, selon le statut choisi.
                  </p>
                )}

                <section className="space-y-3">
                  <div className="space-y-1">
                    <Label htmlFor="ac-title" className="text-xs text-slate-300">Titre *</Label>
                    <Input id="ac-title" value={draft.title} maxLength={140} onChange={(e) => update("title", e.target.value)} className={fieldClass} />
                    {err("title")}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ac-desc" className="text-xs text-slate-300">Description *</Label>
                    <Textarea id="ac-desc" rows={3} value={draft.description} maxLength={600} onChange={(e) => update("description", e.target.value)} className={fieldClass} />
                    {err("description")}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ac-short" className="text-xs text-slate-300">Description courte (facultative)</Label>
                    <Input id="ac-short" value={draft.shortDescription} maxLength={160} onChange={(e) => update("shortDescription", e.target.value)} className={fieldClass} />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1 sm:col-span-2">
                      <Label className="text-xs text-slate-300">Catégorie</Label>
                      <Select value={draft.category} onValueChange={(v) => update("category", v as AcademyCategory)}>
                        <SelectTrigger className={fieldClass}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {Object.entries(ACADEMY_CATEGORIES).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-300">Niveau</Label>
                      <Select value={draft.level} onValueChange={(v) => update("level", v)}>
                        <SelectTrigger className={fieldClass}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {ACADEMY_LEVELS.map((level) => <SelectItem key={level} value={level}>{level}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-300">Statut</Label>
                      <Select value={draft.status} onValueChange={(v) => update("status", v as AcademyStatus)}>
                        <SelectTrigger className={fieldClass}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {(Object.keys(ACADEMY_STATUS_LABELS) as AcademyStatus[]).map((s) => <SelectItem key={s} value={s}>{ACADEMY_STATUS_LABELS[s]}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </section>

                <section className="space-y-3 rounded-2xl border border-slate-800 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Vidéo</p>
                  {lessonCount > 1 ? (
                    <div className="text-xs text-slate-300 space-y-2">
                      <p className="flex items-center gap-2"><BookOpen className="h-4 w-4 text-emerald-400" /> Formation à {lessonCount} leçons : la durée affichée est la somme des leçons.</p>
                      <Button size="sm" variant="outline" onClick={() => { setOpened(editing); setDraft(null); setEditing(null); }} className="border-slate-700 bg-transparent text-slate-200">
                        Gérer les leçons
                      </Button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1 sm:col-span-2">
                        <Label htmlFor="ac-video" className="text-xs text-slate-300">Lien YouTube {draft.status === "published" && "*"}</Label>
                        <Input id="ac-video" placeholder="https://youtu.be/…" value={draft.videoUrl} onChange={(e) => update("videoUrl", e.target.value)} className={fieldClass} />
                        {err("videoUrl")}
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="ac-duration" className="text-xs text-slate-300">Durée (minutes) {draft.status !== "draft" && "*"}</Label>
                        <Input id="ac-duration" inputMode="numeric" value={draft.durationMinutes} onChange={(e) => update("durationMinutes", e.target.value.replace(/\D/g, ""))} className={fieldClass} />
                        {err("durationMinutes")}
                      </div>
                    </div>
                  )}
                  <div className="space-y-1">
                    <Label htmlFor="ac-image" className="text-xs text-slate-300">Image de couverture (facultative, sinon miniature YouTube)</Label>
                    <Input id="ac-image" placeholder="https://…" value={draft.imageUrl} onChange={(e) => update("imageUrl", e.target.value)} className={fieldClass} />
                    {err("imageUrl")}
                  </div>
                </section>

                <section className="space-y-3">
                  <div className="space-y-1">
                    <Label className="text-xs text-slate-300">Ce que vous allez apprendre ({MAX_KEY_POINTS} points au plus)</Label>
                    {draft.keyPoints.map((point, idx) => (
                      <div key={idx} className="flex gap-2">
                        <Input
                          value={point}
                          maxLength={120}
                          aria-label={`Point ${idx + 1}`}
                          onChange={(e) => update("keyPoints", draft.keyPoints.map((p, i) => (i === idx ? e.target.value : p)))}
                          className={fieldClass}
                        />
                        <Button size="icon" variant="ghost" aria-label={`Retirer le point ${idx + 1}`} className="text-slate-400 hover:text-white shrink-0"
                          onClick={() => update("keyPoints", draft.keyPoints.filter((_, i) => i !== idx))}>
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                    {draft.keyPoints.length < MAX_KEY_POINTS && (
                      <Button size="sm" variant="ghost" onClick={() => update("keyPoints", [...draft.keyPoints, ""])} className="text-emerald-400 hover:text-emerald-300 px-0">
                        <Plus className="h-3.5 w-3.5 mr-1" /> Ajouter un point
                      </Button>
                    )}
                    {err("keyPoints")}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ac-tags" className="text-xs text-slate-300">Mots-clés, séparés par des virgules</Label>
                    <Input id="ac-tags" placeholder="Boutique, Configuration" value={draft.tags} onChange={(e) => update("tags", e.target.value)} className={fieldClass} />
                    {err("tags")}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-300">Bouton d'action : page</Label>
                      <Select value={draft.actionRoute || NO_ACTION} onValueChange={(v) => update("actionRoute", v === NO_ACTION ? "" : v)}>
                        <SelectTrigger className={fieldClass}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_ACTION}>Aucun bouton</SelectItem>
                          {ACADEMY_ACTION_ROUTES.map((r) => <SelectItem key={r.route} value={r.route}>{r.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                      {err("actionRoute")}
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="ac-action" className="text-xs text-slate-300">Bouton d'action : libellé</Label>
                      <Input id="ac-action" placeholder="Paramétrer ma boutique" maxLength={40} disabled={!draft.actionRoute} value={draft.actionLabel} onChange={(e) => update("actionLabel", e.target.value)} className={fieldClass} />
                      {err("actionLabel")}
                    </div>
                  </div>
                </section>

                <section className="space-y-3 rounded-2xl border border-slate-800 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Accès</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <div className="space-y-1">
                      <Label htmlFor="ac-price" className="text-xs text-slate-300">Prix à l'unité (0 = gratuit)</Label>
                      <div className="flex gap-2">
                        <Input id="ac-price" inputMode="numeric" value={draft.price} onChange={(e) => update("price", e.target.value.replace(/\D/g, ""))} className={fieldClass} />
                        <Select value={draft.currency} onValueChange={(v) => update("currency", v)}>
                          <SelectTrigger className={`${fieldClass} w-28 shrink-0`} aria-label="Devise"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="XOF">FCFA</SelectItem>
                            <SelectItem value="EUR">EUR</SelectItem>
                            <SelectItem value="USD">USD</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      {err("price")}
                    </div>
                    {Number(draft.price) > 0 ? (
                      <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-950/60 border border-slate-800 px-3 py-2">
                        <span className="text-xs text-slate-300">Inclus dans le Pass Premium</span>
                        <Switch className="data-[state=checked]:bg-[#0E7C66] data-[state=unchecked]:bg-slate-600" checked={draft.includedInPremium}
                          onCheckedChange={(v) => update("includedInPremium", v)} />
                      </label>
                    ) : (
                      <p className="rounded-xl bg-slate-950/60 border border-slate-800 px-3 py-2.5 text-xs text-slate-400">
                        Gratuit : ouvert à tous les marchands connectés.
                      </p>
                    )}
                  </div>
                  {Number(draft.price) > 0 && (
                    <p className="flex items-start gap-1.5 text-[11px] text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      Contenu payant : accessible aux abonnés du Pass Premium s'il y est inclus. L'achat à l'unité passe par Ecomfy Pay (en FCFA, 200 minimum). Un règlement reçu autrement s'enregistre dans l'onglet Élèves.
                    </p>
                  )}
                  <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-950/60 border border-slate-800 px-3 py-2">
                    <span className="text-xs text-slate-300">Tutoriel Officiel Recommandé (un seul à la fois)</span>
                    <Switch className="data-[state=checked]:bg-[#0E7C66] data-[state=unchecked]:bg-slate-600" checked={draft.isFeatured} onCheckedChange={(v) => update("isFeatured", v)} />
                  </label>
                  {err("isFeatured")}
                </section>

                <div className="space-y-1">
                  <Label htmlFor="ac-whatsapp" className="text-xs text-slate-300">Lien du groupe WhatsApp (facultatif)</Label>
                  <Input id="ac-whatsapp" placeholder="https://chat.whatsapp.com/…" value={draft.whatsappLink} onChange={(e) => update("whatsappLink", e.target.value)} className={fieldClass} />
                  {err("whatsappLink")}
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="outline" disabled={busy} onClick={closeEditor} className="border-slate-700 bg-transparent text-slate-200">Annuler</Button>
                  <Button disabled={busy} onClick={() => void save()} className="bg-[#0E7C66] hover:bg-[#0A6352] text-white">
                    {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Enregistrer
                  </Button>
                </div>
              </div>

              {/* Aperçu : mêmes composants que la page Académie, sur son fond clair */}
              <div className="bg-slate-50 text-slate-900">
              <div className="p-5 sm:p-6 space-y-5 xl:sticky xl:top-0">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Aperçu dans l'Académie</p>
                {draft.isFeatured && (
                  <AcademyFeaturedCard video={preview} onOpen={() => undefined} onAction={() => undefined} />
                )}
                <div className="max-w-sm">
                  <AcademyVideoCard video={preview} onOpen={() => undefined} onToggle={() => undefined} />
                </div>
                {draft.status === "draft" && (
                  <p className="text-[11px] text-slate-500">Brouillon : invisible pour les marchands tant qu'il n'est pas publié ou annoncé.</p>
                )}
              </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer « {toDelete?.title} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete && toDelete.enrollment_count > 0
                ? "Des élèves sont inscrits : la suppression sera refusée. Repassez plutôt ce contenu en brouillon."
                : "Le contenu, ses leçons et la progression des élèves seront effacés. Cette action est définitive."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Annuler</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => void confirmDelete()} className="bg-rose-600 hover:bg-rose-700">Supprimer</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
};

