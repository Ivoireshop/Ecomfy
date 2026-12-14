import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { 
  GraduationCap, 
  CheckCircle2, 
  Search, 
  Sparkles, 
  Store, 
  Tv, 
  MessageSquare, 
  ExternalLink,
  BookOpen,
  Award,
  Layers,
  ArrowRight,
  ThumbsUp,
  Loader2,
  X
} from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { PREMIUM_ACADEMY_PLAN } from "@/config/pricingPlans";
import { useSubscriptionPlans } from "@/hooks/useSubscriptionPlans";
import { annualMonthlyEquivalent } from "@/lib/subscriptionPlans";
import {
  ACADEMY_PAGE_SIZE,
  EMPTY_OVERVIEW,
  fetchAcademyOverview,
  fetchAcademyPage,
  isPlayableInViewer,
  markAcademyLesson,
  overviewProgress,
  type AcademyCategory,
  type AcademyOverview,
  type TutorialVideo,
} from "@/lib/academyCatalog";
import { ListPagination } from "@/components/ListPagination";
import { usePagedList } from "@/hooks/usePagedList";
import { fetchMyCourseRights } from "@/lib/courseRights";
import { AcademyFeaturedCard, AcademyVideoCard } from "@/components/academy/AcademyCards";

export default function Academy() {
  const navigate = useNavigate();
  // Prix du Pass Premium réglés par le fondateur ; repli sur la configuration statique
  const { plans: sellablePlans } = useSubscriptionPlans();
  const premiumPlan = sellablePlans.find((p) => p.code === PREMIUM_ACADEMY_PLAN.id);
  const premiumMonthly = premiumPlan?.price_monthly ?? PREMIUM_ACADEMY_PLAN.monthlyPrice;
  const premiumAnnualEquivalent = premiumPlan ? annualMonthlyEquivalent(premiumPlan) : PREMIUM_ACADEMY_PLAN.annualPriceMonthlyEquivalent;
  const [selectedCategory, setSelectedCategory] = useState<AcademyCategory | "all">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [overview, setOverview] = useState<AcademyOverview>(EMPTY_OVERVIEW);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [openedVideo, setOpenedVideo] = useState<TutorialVideo | null>(null);
  const [savingIds, setSavingIds] = useState<string[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  // Coches en cours d'enregistrement, affichées tout de suite (la page et la synthèse sont relues ensuite).
  const [pendingDone, setPendingDone] = useState<Record<string, boolean>>({});

  // Grille paginée par le serveur : catégorie et recherche filtrent avant le découpage en pages.
  // Deux sections, chacune avec sa pagination ; catégorie et recherche s'appliquent aux deux.
  const list = usePagedList<TutorialVideo>({
    fetchPage: ({ page, pageSize, search }) => fetchAcademyPage({ category: selectedCategory, kind: "tutorial", search, page, pageSize }),
    filterKey: selectedCategory,
    search: searchQuery,
    pageSize: ACADEMY_PAGE_SIZE,
  });
  const courseList = usePagedList<TutorialVideo>({
    fetchPage: ({ page, pageSize, search }) => fetchAcademyPage({ category: selectedCategory, kind: "course", search, page, pageSize }),
    filterKey: selectedCategory,
    search: searchQuery,
    pageSize: ACADEMY_PAGE_SIZE,
  });

  // Bandeau et bloc recommandé : compteurs sur tout le catalogue.
  const loadOverview = useCallback(async () => {
    try {
      setOverview(await fetchAcademyOverview());
    } catch (err) {
      console.error("Erreur de chargement de l'Académie", err);
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void fetchMyCourseRights().then((rights) => setIsAdmin(rights.isAdmin));
  }, []);

  const withPending = (video: TutorialVideo): TutorialVideo =>
    video.id in pendingDone ? { ...video, completed: pendingDone[video.id] } : video;

  const videos = list.rows.map(withPending);
  const courses = courseList.rows.map(withPending);
  const featuredVideo = overview.featured ? withPending(overview.featured) : undefined;
  const activeVideo = openedVideo ? withPending(openedVideo) : null;
  const setActiveVideo = (video: TutorialVideo | null) => setOpenedVideo(video);

  // Tutoriel d'une leçon : lecteur de la page ; formation à plusieurs leçons : Espace Étudiant ; sans accès : achat.
  const openVideo = (video: TutorialVideo) => {
    if (video.comingSoon) return;
    if (isPlayableInViewer(video)) {
      setActiveVideo(video);
    } else if (video.hasAccess) {
      navigate(`/student/course/${video.id}`);
    } else {
      navigate(`/enroll/${video.id}`);
    }
  };

  const toggleVideoCompleted = async (video: TutorialVideo) => {
    if (!video.lessonId || !video.hasAccess || savingIds.includes(video.id)) return;
    const next = !video.completed;
    setSavingIds((ids) => [...ids, video.id]);
    setPendingDone((p) => ({ ...p, [video.id]: next }));
    try {
      await markAcademyLesson(video.lessonId, next);
      await loadOverview();
      list.reload();
      courseList.reload();
    } catch (err) {
      console.error("Erreur de sauvegarde de la progression", err);
      setPendingDone((p) => ({ ...p, [video.id]: !next }));
      toast.error("Progression non enregistrée, réessayez.");
    } finally {
      setSavingIds((ids) => ids.filter((id) => id !== video.id));
    }
  };

  const gridRef = useRef<HTMLDivElement>(null);
  const changePage = (page: number) => {
    list.setPage(page);
    gridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const coursesRef = useRef<HTMLDivElement>(null);
  const changeCoursePage = (page: number) => {
    courseList.setPage(page);
    coursesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const loading = list.loading || courseList.loading;
  const loadError = !!list.error || !!courseList.error;
  const hasCourses = courseList.total > 0;
  // Sans aucun tutoriel mais avec des formations, la section des tutoriels n'a rien à dire.
  const showTutorials = loading || loadError || list.total > 0 || !hasCourses;
  const progressPercent = overviewProgress(overview);

  return (
    <div className="min-h-screen bg-slate-50/60 dark:bg-slate-950 pb-20 pt-4 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-8">
        
        {/* Header Hero Banner */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#0E7C66] via-emerald-700 to-teal-900 text-white p-6 sm:p-10 shadow-xl">
          <div className="absolute -right-10 -bottom-10 opacity-10 pointer-events-none">
            <GraduationCap className="w-96 h-96" />
          </div>
          
          <div className="relative z-10 max-w-3xl space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/15 backdrop-blur-md text-emerald-100 text-xs font-semibold tracking-wide uppercase">
                <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                Académie Ecomfy • Formations & Tutoriels
              </div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 text-xs font-bold">
                👑 Pass Premium Académie : {premiumMonthly.toLocaleString("fr-FR")} FCFA / mois{premiumAnnualEquivalent ? ` (ou ${premiumAnnualEquivalent.toLocaleString("fr-FR")} FCFA / mois en annuel)` : ""}
              </div>
            </div>
            
            <h1 className="text-2xl sm:text-4xl font-space font-bold tracking-tight text-white leading-tight">
              Maîtrisez Ecomfy & Développez vos Ventes en Ligne 🚀
            </h1>
            
            <p className="text-sm sm:text-base text-emerald-50 leading-relaxed font-inter">
              Apprenez pas à pas à paramétrer votre boutique, ajouter vos produits, configurer les paiements Mobile Money et lancer des publicités Facebook ultra-rentables.
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <Button
                onClick={() => navigate("/student")}
                className="h-auto min-h-10 max-w-full whitespace-normal rounded-full bg-white text-[#0E7C66] hover:bg-emerald-50 font-bold text-xs gap-2 px-5 py-2.5 shadow-xl"
              >
                <GraduationCap className="w-4 h-4 shrink-0 text-[#0E7C66]" />
                <span>Mes formations</span>
              </Button>
            </div>

            {/* Progression & Stats Quick Bar */}
            <div className="pt-4 grid grid-cols-1 xl:grid-cols-3 gap-3">
              <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 flex items-center gap-3 border border-white/10">
                <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center text-white shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs text-emerald-100 font-medium">Formations & tutoriels</p>
                  <p className="text-lg font-bold text-white">{overviewLoading ? "…" : `${overview.published} disponibles`}</p>
                </div>
              </div>

              <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 flex items-center gap-3 border border-white/10">
                <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center text-white shrink-0">
                  <Award className="w-5 h-5" />
                </div>
                <div className="w-full pr-2">
                  <div className="flex justify-between items-center text-xs text-emerald-100 font-medium mb-1">
                    <span>Votre Progression</span>
                    <span className="font-bold text-white">{progressPercent}%</span>
                  </div>
                  <Progress value={progressPercent} className="h-2 bg-white/20" />
                </div>
              </div>

              <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 flex items-center gap-3 border border-white/10">
                <div className="w-10 h-10 rounded-xl bg-yellow-400/20 text-yellow-300 flex items-center justify-center shrink-0">
                  <ThumbsUp className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs text-emerald-100 font-medium">Pratique & Concret</p>
                  <p className="text-sm font-semibold text-white">Cas réels E-commerce Afrique</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Featured Video Highlight Card */}
        {featuredVideo && (
          <AcademyFeaturedCard isAdmin={isAdmin} video={featuredVideo} onOpen={openVideo} onAction={(url) => navigate(url)} />
        )}

        {/* Filter & Search Toolbar */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
          {/* Categories Tab Buttons */}
          <div className="no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto">
            <button
              onClick={() => setSelectedCategory("all")}
              className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                selectedCategory === "all"
                  ? "bg-[#0E7C66] text-white shadow-sm"
                  : "bg-slate-100 dark:bg-slate-800 text-muted-foreground hover:text-foreground"
              }`}
            >
              Tout ({overview.listed})
            </button>

            <button
              onClick={() => setSelectedCategory("ecomfy")}
              className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                selectedCategory === "ecomfy"
                  ? "bg-[#0E7C66] text-white shadow-sm"
                  : "bg-slate-100 dark:bg-slate-800 text-muted-foreground hover:text-foreground"
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              Boutique Ecomfy
            </button>

            <button
              onClick={() => setSelectedCategory("facebook")}
              className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                selectedCategory === "facebook"
                  ? "bg-[#0E7C66] text-white shadow-sm"
                  : "bg-slate-100 dark:bg-slate-800 text-muted-foreground hover:text-foreground"
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              Publicités Facebook
            </button>

            <button
              onClick={() => setSelectedCategory("sales")}
              className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                selectedCategory === "sales"
                  ? "bg-[#0E7C66] text-white shadow-sm"
                  : "bg-slate-100 dark:bg-slate-800 text-muted-foreground hover:text-foreground"
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Ventes & WhatsApp
            </button>
          </div>

          {/* Search Box */}
          <div className="relative min-w-[240px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Rechercher un titre..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 rounded-xl text-xs"
            />
          </div>
        </div>

        {/* Nos formations : payantes ou à plusieurs leçons */}
        {!loading && !loadError && hasCourses && (
          <div ref={coursesRef} className="space-y-6 scroll-mt-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-space font-bold text-foreground flex items-center gap-2">
                <GraduationCap className="w-5 h-5 text-[#0E7C66]" />
                Nos formations
              </h3>
              <span className="text-xs text-muted-foreground font-medium">{courseList.total} formation(s)</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {courses.map((video) => (
                <AcademyVideoCard
                  isAdmin={isAdmin}
                  key={video.id}
                  video={video}
                  saving={savingIds.includes(video.id)}
                  onOpen={openVideo}
                  onToggle={(v) => void toggleVideoCompleted(v)}
                />
              ))}
            </div>
            <ListPagination page={courseList.page} pageSize={courseList.pageSize} total={courseList.total} onPageChange={changeCoursePage} />
          </div>
        )}

        {/* Video Cards Grid */}
        {showTutorials && (
        <div ref={gridRef} className="space-y-6 scroll-mt-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-space font-bold text-foreground flex items-center gap-2">
              <Layers className="w-5 h-5 text-[#0E7C66]" />
              {selectedCategory === "all" && "Tous nos tutoriels vidéo"}
              {selectedCategory === "ecomfy" && "Module 1 : Prise en main & Config Boutique Ecomfy"}
              {selectedCategory === "facebook" && "Module 2 : Formations Publicités Facebook (FB Ads)"}
              {selectedCategory === "sales" && "Module 3 : Stratégies de Ventes & WhatsApp"}
            </h3>
            <span className="text-xs text-muted-foreground font-medium">
              {list.total} tutoriel(s)
            </span>
          </div>

          {loading ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 flex items-center justify-center border border-slate-200/80 dark:border-slate-800">
              <Loader2 className="w-8 h-8 animate-spin text-[#0E7C66]" />
            </div>
          ) : loadError ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-dashed border-slate-300 dark:border-slate-800">
              <BookOpen className="w-12 h-12 text-muted-foreground mx-auto mb-3 opacity-50" />
              <h4 className="text-base font-bold text-foreground">Impossible de charger les tutoriels</h4>
              <p className="text-xs text-muted-foreground mt-1">Vérifiez votre connexion puis réessayez.</p>
              <Button variant="outline" onClick={() => { list.reload(); courseList.reload(); }} className="mt-4 rounded-xl text-xs">
                Réessayer
              </Button>
            </div>
          ) : videos.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-12 text-center border border-dashed border-slate-300 dark:border-slate-800">
              <BookOpen className="w-12 h-12 text-muted-foreground mx-auto mb-3 opacity-50" />
              <h4 className="text-base font-bold text-foreground">Aucun tutoriel trouvé</h4>
              <p className="text-xs text-muted-foreground mt-1">
                Essayez de modifier vos critères de recherche ou sélectionnez une autre catégorie.
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  setSelectedCategory("all");
                  setSearchQuery("");
                }}
                className="mt-4 rounded-xl text-xs"
              >
                Réinitialiser les filtres
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {videos.map((video) => (
                <AcademyVideoCard
                  isAdmin={isAdmin}
                  key={video.id}
                  video={video}
                  saving={savingIds.includes(video.id)}
                  onOpen={openVideo}
                  onToggle={(v) => void toggleVideoCompleted(v)}
                />
              ))}
            </div>
          )}

          <ListPagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={changePage} disabled={loading} />
        </div>
        )}

        {/* Bottom Help Banner */}
        <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row items-center justify-between gap-6 shadow-md">
          <div className="space-y-1 text-center sm:text-left">
            <h4 className="text-lg font-space font-bold text-white">Une question sur le paramétrage de votre boutique ?</h4>
            <p className="text-xs text-slate-300 max-w-xl">
              Notre équipe reste disponible pour vous aider à finaliser la création de votre catalogue ou la configuration de vos paiements Mobile Money.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <Button
              onClick={() => navigate("/shop-manager")}
              className="bg-[#0E7C66] hover:bg-emerald-600 text-white font-medium rounded-xl text-xs px-5 shadow-sm"
            >
              <Store className="w-4 h-4 mr-2" />
              Configurer ma Boutique
            </Button>
          </div>
        </div>

      </div>

      {/* Video Modal / Player Dialog */}
      <Dialog open={!!activeVideo} onOpenChange={(open) => !open && setActiveVideo(null)}>
        <DialogContent className="sm:max-w-4xl p-0 overflow-hidden rounded-3xl bg-slate-950 text-white border-slate-800 [&>button]:hidden">
          {activeVideo && (
            <div className="flex flex-col max-h-[90vh] overflow-y-auto scrollbar-thin">
              {/* Header */}
              <div className="p-4 sm:p-6 pb-3 bg-slate-900 border-b border-slate-800 flex items-start justify-between gap-4 sticky top-0 z-20">
                <div>
                  <Badge className="bg-emerald-600 text-white text-[10px] font-semibold mb-1">
                    {activeVideo.categoryLabel}
                  </Badge>
                  <DialogTitle className="text-lg sm:text-xl font-space font-bold text-white leading-snug">
                    {activeVideo.title}
                  </DialogTitle>
                </div>
                <button
                  onClick={() => setActiveVideo(null)}
                  aria-label="Fermer la vidéo"
                  className="p-2 text-slate-400 hover:text-white rounded-xl bg-slate-800/80 hover:bg-slate-800 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* YouTube Responsive Video Iframe */}
              <div className="relative aspect-video w-full bg-black">
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${activeVideo.youtubeId ?? ""}?autoplay=1&rel=0`}
                  title={activeVideo.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              </div>

              {/* Video Details & Action Footer */}
              <div className="p-6 bg-slate-900 space-y-6">
                <div className="space-y-3">
                  <h4 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">Aperçu du Tutoriel</h4>
                  <DialogDescription className="text-sm text-slate-200 leading-relaxed">
                    {activeVideo.description}
                  </DialogDescription>
                </div>

                {activeVideo.keyPoints && (
                  <div className="bg-slate-950/80 rounded-2xl p-4 border border-slate-800 space-y-2">
                    <h5 className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5" />
                      Points clés de la leçon
                    </h5>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-300 pt-1">
                      {activeVideo.keyPoints.map((point, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center justify-between gap-4 border-t border-slate-800">
                  <Button
                    variant="outline"
                    disabled={savingIds.includes(activeVideo.id)}
                    onClick={() => void toggleVideoCompleted(activeVideo)}
                    className={`rounded-xl text-xs ${
                      activeVideo.completed
                        ? "border-emerald-500 text-emerald-400 bg-emerald-950/40"
                        : "border-slate-700 text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4 mr-2" />
                    {activeVideo.completed
                      ? "Leçon terminée ✓"
                      : "Marquer cette leçon comme terminée"}
                  </Button>

                  <div className="flex items-center gap-3">
                    {activeVideo.actionLink && (
                      <Button
                        onClick={() => {
                          const url = activeVideo.actionLink!.url;
                          setActiveVideo(null);
                          navigate(url);
                        }}
                        className="bg-[#0E7C66] hover:bg-emerald-600 text-white text-xs rounded-xl font-medium px-5 shadow-sm"
                      >
                        {activeVideo.actionLink.label}
                        <ArrowRight className="w-4 h-4 ml-2" />
                      </Button>
                    )}

                    {activeVideo.youtubeUrl && (
                    <a
                      href={activeVideo.youtubeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
                    >
                      Ouvrir sur YouTube
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

    </div>
  );
}
