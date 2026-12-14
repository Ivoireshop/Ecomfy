import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  FileText,
  File as FileIcon,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Video,
} from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { formatMinutes, nextOrder, reorder } from "@/lib/courseOutline";
import { toVideoEmbedUrl } from "@/lib/videoEmbed";

interface Module {
  id: string;
  title: string;
  description: string | null;
  module_order: number;
  duration_minutes: number | null;
  is_published: boolean;
  is_preview: boolean;
}

interface Content {
  id: string;
  module_id: string;
  title: string;
  content_type: string;
  content_url: string | null;
  content_text: string | null;
  content_order: number;
  duration_minutes: number | null;
  is_mandatory: boolean;
}

const LESSON_TYPES = [
  { value: "video", label: "Vidéo", icon: Video },
  { value: "pdf", label: "PDF", icon: FileIcon },
  { value: "text", label: "Texte", icon: FileText },
] as const;

interface ModuleForm {
  id: string | null;
  title: string;
  description: string;
  is_published: boolean;
  is_preview: boolean;
}

interface LessonForm {
  id: string | null;
  module_id: string;
  title: string;
  content_type: string;
  content_url: string;
  content_text: string;
  duration: string;
  is_mandatory: boolean;
}

type Removal = { kind: "module"; id: string; title: string; lessons: number } | { kind: "lesson"; id: string; title: string };

const newModule: ModuleForm = { id: null, title: "", description: "", is_published: true, is_preview: false };

const newLesson = (moduleId: string): LessonForm => ({
  id: null,
  module_id: moduleId,
  title: "",
  content_type: "video",
  content_url: "",
  content_text: "",
  duration: "",
  is_mandatory: true,
});

const toMinutes = (value: string) => (value ? Number(value) : null);
const digits = (value: string) => value.replace(/\D/g, "");

const iconButton = "h-9 w-9 shrink-0 text-muted-foreground hover:text-foreground";
const primaryButton = "bg-[#0E7C66] hover:bg-[#0A6352] text-white";
const brandSwitch = "data-[state=checked]:bg-[#0E7C66]";

/** Plan d'une formation : modules et leçons, avec ajout, modification, ordre et visibilité. */
export function CourseModulesManager({ courseId }: { courseId: string }) {
  const [modules, setModules] = useState<Module[]>([]);
  const [lessons, setLessons] = useState<Record<string, Content[]>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [moduleForm, setModuleForm] = useState<ModuleForm | null>(null);
  const [lessonForm, setLessonForm] = useState<LessonForm | null>(null);
  const [removal, setRemoval] = useState<Removal | null>(null);

  const load = useCallback(async () => {
    try {
      const { data: moduleRows, error } = await supabase
        .from("course_modules")
        .select("*")
        .eq("course_id", courseId)
        .order("module_order")
        .order("created_at");
      if (error) throw error;

      const grouped: Record<string, Content[]> = {};
      if (moduleRows?.length) {
        const { data: rows, error: lessonError } = await supabase
          .from("module_contents")
          .select("*")
          .in("module_id", moduleRows.map((m) => m.id))
          .order("content_order")
          .order("created_at");
        if (lessonError) throw lessonError;
        for (const row of (rows ?? []) as Content[]) (grouped[row.module_id] ??= []).push(row);
      }
      setModules((moduleRows ?? []) as Module[]);
      setLessons(grouped);
      setLoadError(false);
    } catch (error) {
      console.error("Leçons : chargement", error);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Une écriture à la fois : les boutons restent inactifs jusqu'à la relecture. */
  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await action();
      return true;
    } catch (error) {
      console.error(failure, error);
      toast.error(failure);
      return false;
    } finally {
      // Relu même après un échec : un ordre écrit à moitié doit se voir.
      await load();
      setBusy(false);
    }
  };

  const check = ({ error }: { error: unknown }) => {
    if (error) throw error;
  };

  const saveModule = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!moduleForm || !moduleForm.title.trim()) return;
    const fields = {
      title: moduleForm.title.trim(),
      description: moduleForm.description.trim() || null,
      is_published: moduleForm.is_published,
      is_preview: moduleForm.is_preview,
    };
    const ok = await run(async () => {
      check(
        moduleForm.id
          ? await supabase.from("course_modules").update(fields).eq("id", moduleForm.id)
          : await supabase
              .from("course_modules")
              .insert({ ...fields, course_id: courseId, module_order: nextOrder(modules.map((m) => m.module_order)) }),
      );
    }, "Le module n'a pas été enregistré.");
    if (ok) {
      toast.success(moduleForm.id ? "Module mis à jour." : "Module ajouté.");
      setModuleForm(null);
    }
  };

  const saveLesson = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!lessonForm || !lessonForm.title.trim()) return;
    const isText = lessonForm.content_type === "text";
    const fields = {
      title: lessonForm.title.trim(),
      content_type: lessonForm.content_type,
      content_url: isText ? null : lessonForm.content_url.trim(),
      content_text: isText ? lessonForm.content_text : null,
      duration_minutes: toMinutes(lessonForm.duration),
      is_mandatory: lessonForm.is_mandatory,
    };
    const ok = await run(async () => {
      const siblings = lessons[lessonForm.module_id] ?? [];
      check(
        lessonForm.id
          ? await supabase.from("module_contents").update(fields).eq("id", lessonForm.id)
          : await supabase
              .from("module_contents")
              .insert({ ...fields, module_id: lessonForm.module_id, content_order: nextOrder(siblings.map((l) => l.content_order)) }),
      );
    }, "La leçon n'a pas été enregistrée.");
    if (ok) {
      toast.success(lessonForm.id ? "Leçon mise à jour." : "Leçon ajoutée.");
      setCollapsed((c) => ({ ...c, [lessonForm.module_id]: false }));
      setLessonForm(null);
    }
  };

  const confirmRemoval = async () => {
    if (!removal) return;
    const table = removal.kind === "module" ? "course_modules" : "module_contents";
    const ok = await run(async () => {
      check(await supabase.from(table).delete().eq("id", removal.id));
    }, "Suppression impossible.");
    if (ok) toast.success(removal.kind === "module" ? "Module supprimé." : "Leçon supprimée.");
    setRemoval(null);
  };

  const moveModule = (id: string, delta: -1 | 1) =>
    run(async () => {
      for (const change of reorder(modules, id, delta, (m) => m.module_order)) {
        check(await supabase.from("course_modules").update({ module_order: change.order }).eq("id", change.id));
      }
    }, "Ordre non enregistré.");

  const moveLesson = (moduleId: string, id: string, delta: -1 | 1) =>
    run(async () => {
      for (const change of reorder(lessons[moduleId] ?? [], id, delta, (l) => l.content_order)) {
        check(await supabase.from("module_contents").update({ content_order: change.order }).eq("id", change.id));
      }
    }, "Ordre non enregistré.");

  const setVisible = (module: Module, visible: boolean) =>
    run(async () => {
      check(await supabase.from("course_modules").update({ is_published: visible }).eq("id", module.id));
    }, "Visibilité non enregistrée.");

  const editModule = (m: Module) =>
    setModuleForm({
      id: m.id,
      title: m.title,
      description: m.description ?? "",
      is_published: m.is_published,
      is_preview: m.is_preview,
    });

  const editLesson = (l: Content) =>
    setLessonForm({
      id: l.id,
      module_id: l.module_id,
      title: l.title,
      content_type: l.content_type,
      content_url: l.content_url ?? "",
      content_text: l.content_text ?? "",
      duration: l.duration_minutes ? String(l.duration_minutes) : "",
      is_mandatory: l.is_mandatory,
    });

  if (loading) {
    return (
      <div className="flex justify-center p-8">
        <Loader2 className="h-7 w-7 animate-spin" aria-label="Chargement" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className="text-center py-10 space-y-3">
        <p className="text-sm font-semibold text-destructive">Impossible de charger les leçons.</p>
        <Button variant="outline" size="sm" onClick={() => void load()}>Réessayer</Button>
      </div>
    );
  }

  const allLessons = Object.values(lessons).flat();
  const totalMinutes = allLessons.reduce((sum, l) => sum + (l.duration_minutes ?? 0), 0);
  const videoUnreadable =
    lessonForm?.content_type === "video" && lessonForm.content_url.trim() !== "" && !toVideoEmbedUrl(lessonForm.content_url);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {modules.length} module{modules.length > 1 ? "s" : ""} · {allLessons.length} leçon{allLessons.length > 1 ? "s" : ""}
          {totalMinutes > 0 && ` · ${formatMinutes(totalMinutes)}`}
        </p>
        {modules.length > 0 && (
          <Button onClick={() => setModuleForm(newModule)} disabled={busy} className={primaryButton}>
            <Plus className="h-4 w-4 mr-2" /> Ajouter un module
          </Button>
        )}
      </div>

      {modules.length === 0 && (
        <div className="rounded-2xl border border-dashed p-8 sm:p-12 text-center space-y-3">
          <BookOpen className="h-10 w-10 mx-auto text-muted-foreground/50" />
          <p className="font-semibold">Cette formation n'a pas encore de leçon</p>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto">
            Créez un premier module (un chapitre), puis ajoutez-y vos vidéos, PDF ou textes.
          </p>
          <Button onClick={() => setModuleForm(newModule)} className={primaryButton}>
            <Plus className="h-4 w-4 mr-2" /> Créer le premier module
          </Button>
        </div>
      )}

      <ol className="space-y-4">
        {modules.map((module, index) => {
          const rows = lessons[module.id] ?? [];
          const open = !collapsed[module.id];
          const minutes = rows.reduce((sum, l) => sum + (l.duration_minutes ?? 0), 0);
          return (
            <li key={module.id} className="rounded-2xl border bg-card overflow-hidden">
              <div className="flex flex-col md:flex-row md:items-center gap-3 p-3 sm:p-4 bg-muted/40">
                <button
                  type="button"
                  onClick={() => setCollapsed((c) => ({ ...c, [module.id]: open }))}
                  aria-expanded={open}
                  className="flex flex-1 min-w-0 items-center gap-3 text-left"
                >
                  <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "" : "-rotate-90"}`} />
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0E7C66]/10 text-sm font-bold text-[#0E7C66]">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold break-words">{module.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {rows.length} leçon{rows.length > 1 ? "s" : ""}
                      {minutes > 0 && ` · ${formatMinutes(minutes)}`}
                      {module.is_preview && " · aperçu gratuit"}
                    </span>
                  </span>
                </button>
                <div className="flex flex-wrap items-center justify-between md:justify-end gap-1">
                  <label className="flex items-center gap-2 mr-2 text-xs font-medium">
                    <Switch
                      className={brandSwitch}
                      checked={module.is_published}
                      disabled={busy}
                      onCheckedChange={(visible) => void setVisible(module, visible)}
                      aria-label={`Module visible par les élèves : ${module.title}`}
                    />
                    <span className={module.is_published ? "text-[#0E7C66]" : "text-amber-700"}>
                      {module.is_published ? "Visible" : "Masqué"}
                    </span>
                  </label>
                  <div className="flex">
                    <Button size="icon" variant="ghost" className={iconButton} disabled={busy || index === 0} onClick={() => void moveModule(module.id, -1)} aria-label={`Monter le module ${module.title}`}>
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" className={iconButton} disabled={busy || index === modules.length - 1} onClick={() => void moveModule(module.id, 1)} aria-label={`Descendre le module ${module.title}`}>
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" className={iconButton} disabled={busy} onClick={() => editModule(module)} aria-label={`Modifier le module ${module.title}`}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" className={`${iconButton} hover:text-destructive`} disabled={busy} onClick={() => setRemoval({ kind: "module", id: module.id, title: module.title, lessons: rows.length })} aria-label={`Supprimer le module ${module.title}`}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>

              {open && (
                <div className="border-t">
                  {rows.length > 0 && (
                    <ol className="divide-y border-b">
                      {rows.map((lesson, position) => {
                        const type = LESSON_TYPES.find((t) => t.value === lesson.content_type) ?? LESSON_TYPES[2];
                        return (
                          <li key={lesson.id} className="flex flex-col sm:flex-row sm:items-center gap-2 px-3 sm:px-4 py-3">
                            <button type="button" onClick={() => editLesson(lesson)} className="flex flex-1 min-w-0 items-center gap-3 text-left group">
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                                <type.icon className="h-4 w-4 text-muted-foreground" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium break-words group-hover:text-[#0E7C66]">{lesson.title}</span>
                                <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                  {type.label}
                                  {lesson.duration_minutes ? ` · ${formatMinutes(lesson.duration_minutes)}` : ""}
                                  {!lesson.is_mandatory && <Badge variant="secondary" className="text-[10px]">Facultative</Badge>}
                                </span>
                              </span>
                            </button>
                            <div className="flex justify-end">
                              <Button size="icon" variant="ghost" className={iconButton} disabled={busy || position === 0} onClick={() => void moveLesson(module.id, lesson.id, -1)} aria-label={`Monter la leçon ${lesson.title}`}>
                                <ArrowUp className="h-4 w-4" />
                              </Button>
                              <Button size="icon" variant="ghost" className={iconButton} disabled={busy || position === rows.length - 1} onClick={() => void moveLesson(module.id, lesson.id, 1)} aria-label={`Descendre la leçon ${lesson.title}`}>
                                <ArrowDown className="h-4 w-4" />
                              </Button>
                              <Button size="icon" variant="ghost" className={iconButton} disabled={busy} onClick={() => editLesson(lesson)} aria-label={`Modifier la leçon ${lesson.title}`}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button size="icon" variant="ghost" className={`${iconButton} hover:text-destructive`} disabled={busy} onClick={() => setRemoval({ kind: "lesson", id: lesson.id, title: lesson.title })} aria-label={`Supprimer la leçon ${lesson.title}`}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  <div className="p-2">
                    <Button variant="ghost" className="w-full justify-start text-[#0E7C66] hover:text-[#0A6352]" disabled={busy} onClick={() => setLessonForm(newLesson(module.id))}>
                      <Plus className="h-4 w-4 mr-2" /> Ajouter une leçon
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <Dialog open={!!moduleForm} onOpenChange={(open) => !open && !busy && setModuleForm(null)}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl">
          {moduleForm && (
            <form onSubmit={saveModule} className="space-y-4">
              <DialogHeader>
                <DialogTitle>{moduleForm.id ? "Modifier le module" : "Nouveau module"}</DialogTitle>
                <DialogDescription>Un module est un chapitre qui regroupe des leçons.</DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <Label htmlFor="module-title">Titre *</Label>
                <Input id="module-title" required maxLength={140} value={moduleForm.title} onChange={(e) => setModuleForm({ ...moduleForm, title: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="module-description">Description (facultative)</Label>
                <Textarea id="module-description" rows={3} value={moduleForm.description} onChange={(e) => setModuleForm({ ...moduleForm, description: e.target.value })} />
              </div>
              <label className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm">
                Visible par les élèves
                <Switch className={brandSwitch} checked={moduleForm.is_published} onCheckedChange={(v) => setModuleForm({ ...moduleForm, is_published: v })} />
              </label>
              {/* Le prix se règle sur la formation : ne reste que pour couper un aperçu déjà actif. */}
              {modules.find((m) => m.id === moduleForm.id)?.is_preview && (
                <label className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm">
                  Aperçu gratuit : ce module reste ouvert sans payer
                  <Switch className={brandSwitch} checked={moduleForm.is_preview} onCheckedChange={(v) => setModuleForm({ ...moduleForm, is_preview: v })} />
                </label>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" disabled={busy} onClick={() => setModuleForm(null)}>Annuler</Button>
                <Button type="submit" disabled={busy || !moduleForm.title.trim()} className={primaryButton}>
                  {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Enregistrer
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!lessonForm} onOpenChange={(open) => !open && !busy && setLessonForm(null)}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl">
          {lessonForm && (
            <form onSubmit={saveLesson} className="space-y-4">
              <DialogHeader>
                <DialogTitle>{lessonForm.id ? "Modifier la leçon" : "Nouvelle leçon"}</DialogTitle>
                <DialogDescription>Module : {modules.find((m) => m.id === lessonForm.module_id)?.title}</DialogDescription>
              </DialogHeader>
              <fieldset>
                <legend className="text-sm font-medium mb-1.5">Type de leçon</legend>
                <div className="grid grid-cols-3 gap-2">
                  {LESSON_TYPES.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      aria-pressed={lessonForm.content_type === t.value}
                      onClick={() => setLessonForm({ ...lessonForm, content_type: t.value })}
                      className={`flex flex-col items-center gap-1 rounded-xl border py-3 text-xs font-semibold transition-colors ${
                        lessonForm.content_type === t.value ? "border-[#0E7C66] bg-[#0E7C66]/10 text-[#0E7C66]" : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      <t.icon className="h-5 w-5" />
                      {t.label}
                    </button>
                  ))}
                </div>
              </fieldset>
              <div className="space-y-1.5">
                <Label htmlFor="lesson-title">Titre *</Label>
                <Input id="lesson-title" required maxLength={140} value={lessonForm.title} onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })} />
              </div>
              {lessonForm.content_type === "text" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="lesson-text">Texte *</Label>
                  <Textarea id="lesson-text" rows={8} required value={lessonForm.content_text} onChange={(e) => setLessonForm({ ...lessonForm, content_text: e.target.value })} />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="lesson-url">{lessonForm.content_type === "video" ? "Lien de la vidéo (YouTube ou Vimeo) *" : "Lien du PDF *"}</Label>
                  <Input id="lesson-url" type="url" required placeholder={lessonForm.content_type === "video" ? "https://youtu.be/…" : "https://…"} value={lessonForm.content_url} onChange={(e) => setLessonForm({ ...lessonForm, content_url: e.target.value })} />
                  {videoUnreadable && (
                    <p className="text-xs font-medium text-destructive">Lien non reconnu : la vidéo ne pourra pas être lue.</p>
                  )}
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="lesson-duration">Durée en minutes</Label>
                <Input id="lesson-duration" inputMode="numeric" value={lessonForm.duration} onChange={(e) => setLessonForm({ ...lessonForm, duration: digits(e.target.value) })} />
              </div>
              <label className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm">
                <span>
                  Obligatoire pour terminer la formation
                  <span className="block text-xs text-muted-foreground">Compte pour la progression et le certificat.</span>
                </span>
                <Switch className={brandSwitch} checked={lessonForm.is_mandatory} onCheckedChange={(v) => setLessonForm({ ...lessonForm, is_mandatory: v })} />
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" disabled={busy} onClick={() => setLessonForm(null)}>Annuler</Button>
                <Button type="submit" disabled={busy || !lessonForm.title.trim() || videoUnreadable} className={primaryButton}>
                  {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Enregistrer
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!removal} onOpenChange={(open) => !open && !busy && setRemoval(null)}>
        <AlertDialogContent className="w-[calc(100vw-1.5rem)] rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer « {removal?.title} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              {removal?.kind === "module" && removal.lessons > 0
                ? `Ses ${removal.lessons} leçon(s) et la progression des élèves dessus seront effacées. Cette action est définitive.`
                : "La progression des élèves sur ce contenu sera effacée. Cette action est définitive."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(e) => { e.preventDefault(); void confirmRemoval(); }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
