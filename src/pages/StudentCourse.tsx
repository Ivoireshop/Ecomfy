import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toast } from "sonner";
import { Loader2, ArrowLeft, CheckCircle2, Clock, FileText, Video, File } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { toVideoEmbedUrl } from "@/lib/videoEmbed";

interface Course {
  id: string;
  title: string;
}

// Seuls les contenus obligatoires comptent dans la progression (comme pour la génération du certificat)
const isRequired = (content: { is_mandatory: boolean | null }) => content.is_mandatory !== false;

interface Module {
  id: string;
  title: string;
  description: string | null;
  duration_minutes: number | null;
}

interface Content {
  id: string;
  module_id: string;
  title: string;
  content_type: string;
  content_url: string | null;
  content_text: string | null;
  duration_minutes: number | null;
  is_mandatory: boolean | null;
}

interface StudentProgress {
  content_id: string;
  is_completed: boolean;
  notes: string | null;
}

export default function StudentCourse() {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const [course, setCourse] = useState<Course | null>(null);
  const [modules, setModules] = useState<Module[]>([]);
  const [contents, setContents] = useState<Record<string, Content[]>>({});
  const [progress, setProgress] = useState<Record<string, StudentProgress>>({});
  const [selectedContent, setSelectedContent] = useState<Content | null>(null);
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [certificateNumber, setCertificateNumber] = useState<string | null>(null);
  const [generatingCertificate, setGeneratingCertificate] = useState(false);

  useEffect(() => {
    loadCourse();
  }, [courseId]);

  useEffect(() => {
    if (course && calculateOverallProgress() === 100 && !certificateNumber) {
      checkCertificate();
    }
  }, [progress, course]);

  const checkCertificate = async () => {
    if (!courseId) return;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data: certData } = await supabase
        .from("course_certificates")
        .select("certificate_number")
        .eq("course_id", courseId)
        .eq("user_id", user.id)
        .maybeSingle();

      if (certData) {
        setCertificateNumber(certData.certificate_number);
      }
    } catch (error) {
      console.error("Error checking certificate:", error);
    }
  };

  const generateCertificate = async () => {
    if (!courseId || generatingCertificate) return;

    setGeneratingCertificate(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-certificate", {
        body: { courseId },
      });

      if (error) {
        // FunctionsHttpError masque le message réel : il est dans le corps de la réponse
        const body = await (error as { context?: Response }).context?.json?.().catch(() => null);
        throw new Error(body?.error || error.message);
      }

      if (data?.certificateNumber) {
        setCertificateNumber(data.certificateNumber);
        toast.success("Certificat généré avec succès !");
      } else {
        throw new Error(data?.error || "Certificat indisponible");
      }
    } catch (error) {
      console.error("Error generating certificate:", error);
      toast.error(error instanceof Error ? error.message : "Erreur lors de la génération du certificat");
    } finally {
      setGeneratingCertificate(false);
    }
  };

  const loadCourse = async () => {
    if (!courseId) return;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate("/auth");
        return;
      }

      // Check access (filtré sur l'utilisateur : un formateur voit les accès de tous ses étudiants)
      const { data: accessData, error: accessError } = await supabase
        .from("student_access")
        .select("is_active, access_expires_at, course:courses(id, title)")
        .eq("course_id", courseId)
        .eq("user_id", user.id)
        .eq("is_active", true)
        .maybeSingle();

      const accessExpired =
        !!accessData?.access_expires_at && new Date(accessData.access_expires_at) < new Date();

      let openCourse = !accessError && !accessExpired ? accessData?.course ?? null : null;
      if (!openCourse) {
        // Académie : formation gratuite ou incluse dans le Pass Premium, sans ligne student_access.
        const { data: academyAccess } = await (supabase as unknown as SupabaseClient)
          .rpc("academy_has_access", { p_course_id: courseId });
        if (academyAccess === true) {
          const { data } = await supabase.from("courses").select("id, title").eq("id", courseId).maybeSingle();
          openCourse = data;
        }
      }

      if (!openCourse) {
        toast.error(
          accessExpired ? "Votre accès à cette formation a expiré" : "Vous n'avez pas accès à cette formation"
        );
        navigate("/student");
        return;
      }

      setCourse(openCourse);

      // Load modules
      const { data: modulesData, error: modulesError } = await supabase
        .from("course_modules")
        .select("*")
        .eq("course_id", courseId)
        .eq("is_published", true)
        .order("module_order");

      if (modulesError) throw modulesError;
      setModules(modulesData || []);

      // Load contents
      if (modulesData && modulesData.length > 0) {
        const { data: contentsData, error: contentsError } = await supabase
          .from("module_contents")
          .select("*")
          .in("module_id", modulesData.map(m => m.id))
          .order("content_order");

        if (contentsError) throw contentsError;

        const groupedContents = (contentsData || []).reduce((acc, content) => {
          if (!acc[content.module_id]) acc[content.module_id] = [];
          acc[content.module_id].push(content);
          return acc;
        }, {} as Record<string, Content[]>);

        setContents(groupedContents);

        // Load progress
        const { data: progressData } = await supabase
          .from("student_progress")
          .select("*")
          .eq("course_id", courseId)
          .eq("user_id", user.id);

        const progressMap = (progressData || []).reduce((acc, p) => {
          if (p.content_id) {
            acc[p.content_id] = {
              content_id: p.content_id,
              is_completed: p.is_completed,
              notes: p.notes,
            };
          }
          return acc;
        }, {} as Record<string, StudentProgress>);

        setProgress(progressMap);
      }
    } catch (error) {
      toast.error("Erreur lors du chargement");
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const toggleContentCompletion = async (content: Content) => {
    const isCompleted = progress[content.id]?.is_completed || false;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const progressData = {
        user_id: user.id,
        course_id: courseId!,
        module_id: content.module_id,
        content_id: content.id,
        is_completed: !isCompleted,
        completed_at: !isCompleted ? new Date().toISOString() : null,
      };

      const { error } = await supabase
        .from("student_progress")
        .upsert(progressData, { onConflict: "user_id,content_id" });

      if (error) throw error;

      setProgress((prev) => ({
        ...prev,
        [content.id]: {
          notes: null,
          ...prev[content.id],
          content_id: content.id,
          is_completed: !isCompleted,
        },
      }));

      toast.success(!isCompleted ? "Marqué comme terminé" : "Marqué comme non terminé");
    } catch (error) {
      toast.error("Erreur lors de la mise à jour");
      console.error(error);
    }
  };

  const saveNotes = async () => {
    if (!selectedContent) return;

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { error } = await supabase
        .from("student_progress")
        .upsert({
          user_id: user.id,
          course_id: courseId!,
          module_id: selectedContent.module_id,
          content_id: selectedContent.id,
          notes: notes,
          is_completed: progress[selectedContent.id]?.is_completed || false,
        }, { onConflict: "user_id,content_id" });

      if (error) throw error;

      setProgress((prev) => ({
        ...prev,
        [selectedContent.id]: {
          is_completed: false,
          ...prev[selectedContent.id],
          content_id: selectedContent.id,
          notes: notes,
        },
      }));

      toast.success("Notes sauvegardées");
    } catch (error) {
      toast.error("Erreur lors de la sauvegarde");
      console.error(error);
    }
  };

  const getContentIcon = (type: string) => {
    switch (type) {
      case "video": return <Video className="h-4 w-4" />;
      case "pdf": return <File className="h-4 w-4" />;
      case "text": return <FileText className="h-4 w-4" />;
      default: return <FileText className="h-4 w-4" />;
    }
  };

  const calculateModuleProgress = (moduleId: string) => {
    const moduleContents = (contents[moduleId] || []).filter(isRequired);
    if (moduleContents.length === 0) return 0;

    const completedCount = moduleContents.filter(c => progress[c.id]?.is_completed).length;
    return Math.round((completedCount / moduleContents.length) * 100);
  };

  const calculateOverallProgress = () => {
    const allContents = Object.values(contents).flat().filter(isRequired);
    if (allContents.length === 0) return 0;

    const completedCount = allContents.filter(c => progress[c.id]?.is_completed).length;
    return Math.round((completedCount / allContents.length) * 100);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="container mx-auto px-4 py-4">
          <Button variant="ghost" onClick={() => navigate("/student")}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            Retour au tableau de bord
          </Button>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Course Content */}
          <div className="lg:col-span-2 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-2xl sm:text-3xl break-words">{course?.title}</CardTitle>
                <div className="space-y-2 mt-4">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Progression globale</span>
                    <span className="font-medium">{calculateOverallProgress()}%</span>
                  </div>
                  <Progress value={calculateOverallProgress()} />
                  
                  {calculateOverallProgress() === 100 && (
                    <div className="mt-4 p-4 bg-green-50 dark:bg-green-950 rounded-lg border border-green-200 dark:border-green-800">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <p className="font-semibold text-green-800 dark:text-green-200 flex items-center gap-2">
                            <CheckCircle2 className="h-5 w-5" />
                            Formation complétée !
                          </p>
                          <p className="text-sm text-green-700 dark:text-green-300 mt-1">
                            Félicitations ! Vous avez terminé cette formation.
                          </p>
                        </div>
                        {certificateNumber ? (
                          <Button
                            variant="outline"
                            onClick={() => navigate(`/certificate/${certificateNumber}`)}
                            className="border-green-600 text-green-800 hover:bg-green-100 hover:text-green-900 dark:text-green-200 dark:hover:bg-green-900 dark:hover:text-green-50"
                          >
                            Voir mon certificat
                          </Button>
                        ) : (
                          <Button
                            onClick={generateCertificate}
                            disabled={generatingCertificate}
                            className="bg-green-600 hover:bg-green-700"
                          >
                            {generatingCertificate ? (
                              <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Génération...
                              </>
                            ) : (
                              "Obtenir mon certificat"
                            )}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </CardHeader>
            </Card>

            {selectedContent ? (
              <Card>
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <CardTitle className="min-w-0 break-words text-lg sm:text-2xl">{selectedContent.title}</CardTitle>
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                      onClick={() => setSelectedContent(null)}
                    >
                      Fermer
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {selectedContent.content_type === "video" && selectedContent.content_url && (
                    toVideoEmbedUrl(selectedContent.content_url) ? (
                      <div className="aspect-video">
                        <iframe
                          src={toVideoEmbedUrl(selectedContent.content_url)!}
                          title={selectedContent.title}
                          className="w-full h-full rounded-lg"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      </div>
                    ) : (
                      <Button asChild variant="outline" className="w-full">
                        <a href={selectedContent.content_url} target="_blank" rel="noopener noreferrer">
                          <Video className="h-4 w-4 mr-2" />
                          Ouvrir la vidéo
                        </a>
                      </Button>
                    )
                  )}

                  {selectedContent.content_type === "pdf" && selectedContent.content_url && (
                    <div>
                      <Button asChild className="w-full">
                        <a href={selectedContent.content_url} target="_blank" rel="noopener noreferrer">
                          <File className="h-4 w-4 mr-2" />
                          Ouvrir le PDF
                        </a>
                      </Button>
                    </div>
                  )}

                  {selectedContent.content_type === "text" && selectedContent.content_text && (
                    <div className="prose max-w-none">
                      <p className="whitespace-pre-wrap">{selectedContent.content_text}</p>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="text-sm font-medium">Mes notes</label>
                    <Textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Prenez des notes ici..."
                      rows={4}
                    />
                    <Button size="sm" onClick={saveNotes}>
                      Sauvegarder les notes
                    </Button>
                  </div>

                  <div className="flex items-center gap-2 pt-4 border-t">
                    <Checkbox
                      checked={progress[selectedContent.id]?.is_completed || false}
                      onCheckedChange={() => toggleContentCompletion(selectedContent)}
                    />
                    <label className="text-sm font-medium">
                      Marquer comme terminé
                    </label>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardContent className="py-12 text-center text-muted-foreground">
                  Sélectionnez un contenu dans la liste pour commencer
                </CardContent>
              </Card>
            )}
          </div>

          {/* Modules Sidebar */}
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Modules</CardTitle>
              </CardHeader>
              <CardContent>
                <Accordion type="single" collapsible>
                  {modules.map((module) => (
                    <AccordionItem key={module.id} value={module.id}>
                      <AccordionTrigger>
                        <div className="flex items-center justify-between w-full pr-4">
                          <span className="text-sm font-medium">{module.title}</span>
                          <span className="text-xs text-muted-foreground">
                            {calculateModuleProgress(module.id)}%
                          </span>
                        </div>
                      </AccordionTrigger>
                      <AccordionContent>
                        <div className="space-y-2">
                          {contents[module.id]?.map((content) => (
                            <button
                              key={content.id}
                              onClick={() => {
                                setSelectedContent(content);
                                setNotes(progress[content.id]?.notes || "");
                              }}
                              className={`w-full flex items-center gap-2 p-2 text-left text-sm rounded-lg hover:bg-accent transition-colors ${
                                selectedContent?.id === content.id ? "bg-accent" : ""
                              }`}
                            >
                              {getContentIcon(content.content_type)}
                              <span className="flex-1">{content.title}</span>
                              {progress[content.id]?.is_completed && (
                                <CheckCircle2 className="h-4 w-4 text-green-600" />
                              )}
                            </button>
                          ))}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
