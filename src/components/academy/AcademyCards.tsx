import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  GraduationCap,
  Lock,
  PlayCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { academyPriceLabel, academyPrimaryLabel, isAcademyCourse, isPlayableInViewer, isTeamAccess, thumbnailOf, type TutorialVideo } from "@/lib/academyCatalog";

// Blocs de la vitrine /academy, partagés avec l'aperçu de l'éditeur fondateur : un seul rendu.

function TeamAccessBadge() {
  return (
    <Badge
      className="bg-violet-600 text-white hover:bg-violet-600 text-[11px] font-bold border-none shadow-sm"
      title="Ouvert par vos droits de fondateur : les marchands doivent acheter ce contenu."
    >
      Accès équipe
    </Badge>
  );
}

interface FeaturedProps {
  video: TutorialVideo;
  onOpen: (video: TutorialVideo) => void;
  onAction: (url: string) => void;
  /** Spectateur fondateur ou co-fondateur : signale les contenus payants ouverts par ses droits. */
  isAdmin?: boolean;
}

/** « Tutoriel Officiel Recommandé ». */
export function AcademyFeaturedCard({ video, onOpen, onAction, isAdmin = false }: FeaturedProps) {
  const featuredVideo = video;
  const featuredThumbnail = thumbnailOf(video);
  const durationSuffix = video.duration ? ` (${video.duration})` : "";
  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 shadow-sm border border-slate-200/80 dark:border-slate-800 transition-all hover:shadow-md">
      <div className="flex items-center justify-between gap-2 mb-4">
        <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white font-medium px-3 py-1 rounded-full text-xs">
          ⭐ Tutoriel Officiel Recommandé
        </Badge>
        {isTeamAccess(video, isAdmin) && <TeamAccessBadge />}
        {featuredVideo.duration && (
          <span className="text-xs text-muted-foreground flex items-center gap-1 font-medium">
            <Clock className="w-3.5 h-3.5" />
            {featuredVideo.duration}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Video Thumbnail / Cover */}
        <div className="lg:col-span-6 relative group rounded-2xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-md">
          {featuredThumbnail ? (
            <img
              src={featuredThumbnail}
              alt={featuredVideo.title}
              className="w-full aspect-video object-cover transition-transform duration-300 group-hover:scale-105 opacity-90 group-hover:opacity-100"
            />
          ) : (
            <div className="w-full aspect-video bg-gradient-to-br from-slate-800 to-slate-950" />
          )}
          <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-[1px] group-hover:bg-slate-950/20 transition-all flex items-center justify-center">
            <button
              onClick={() => onOpen(featuredVideo)}
              aria-label={`Regarder : ${featuredVideo.title}`}
              className="w-16 h-16 rounded-full bg-[#0E7C66] text-white flex items-center justify-center shadow-2xl transition-all duration-300 transform group-hover:scale-110 hover:bg-emerald-600 focus:outline-none"
            >
              <PlayCircle className="w-10 h-10 fill-white text-[#0E7C66] ml-0.5" />
            </button>
          </div>
          <div className="absolute bottom-3 left-3 bg-black/70 backdrop-blur-sm text-white px-3 py-1 rounded-lg text-xs font-semibold">
            {featuredVideo.hasAccess ? "Cliquez pour regarder ➔" : "Contenu à débloquer ➔"}
          </div>
        </div>

        {/* Right Details */}
        <div className="lg:col-span-6 space-y-4">
          <div className="space-y-2">
            <h2 className="text-xl sm:text-2xl font-space font-bold text-foreground leading-snug">
              {featuredVideo.title}
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {featuredVideo.description}
            </p>
          </div>

          {featuredVideo.keyPoints && (
            <div className="space-y-2 pt-1">
              <p className="text-xs font-semibold uppercase text-slate-500 tracking-wider">Ce que vous allez apprendre :</p>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-foreground">
                {featuredVideo.keyPoints.map((point, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="pt-3 flex flex-wrap items-center gap-3">
            <Button
              onClick={() => onOpen(featuredVideo)}
              className="bg-[#0E7C66] hover:bg-emerald-700 text-white font-medium rounded-xl px-6 shadow-sm"
            >
              {featuredVideo.hasAccess ? <PlayCircle className="w-4 h-4 mr-2" /> : <Lock className="w-4 h-4 mr-2" />}
              {!featuredVideo.hasAccess
                ? "Débloquer ce contenu"
                : isPlayableInViewer(featuredVideo)
                  ? `Regarder la Vidéo${durationSuffix}`
                  : `Suivre la formation${durationSuffix}`}
            </Button>

            {featuredVideo.actionLink && (
              <Button
                variant="outline"
                onClick={() => onAction(featuredVideo.actionLink!.url)}
                className="rounded-xl font-medium border-emerald-600/30 text-[#0E7C66] hover:bg-emerald-50 hover:text-[#0E7C66] dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300"
              >
                {featuredVideo.actionLink.label}
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface CardProps {
  video: TutorialVideo;
  saving?: boolean;
  onOpen: (video: TutorialVideo) => void;
  onToggle: (video: TutorialVideo) => void;
  isAdmin?: boolean;
}

/** Carte du catalogue. */
export function AcademyVideoCard({ video, saving = false, onOpen, onToggle, isAdmin = false }: CardProps) {
  const isCompleted = video.completed;
  const thumbnail = thumbnailOf(video);
  return (
    <Card
      className={`group rounded-2xl overflow-hidden border transition-all duration-200 hover:shadow-lg flex flex-col justify-between ${
        isCompleted
          ? "border-emerald-500/50 bg-emerald-50/20 dark:bg-emerald-950/10"
          : "border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900"
      }`}
    >
      <div>
        {/* Card Thumbnail Header */}
        <div
          className={`relative aspect-video bg-slate-950 overflow-hidden ${video.comingSoon ? "" : "cursor-pointer"}`}
          onClick={() => onOpen(video)}
        >
          {video.comingSoon ? (
            <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex flex-col items-center justify-center gap-2 text-slate-300">
              <Clock className="w-8 h-8 opacity-70" />
              <span className="text-xs font-semibold">Bientôt disponible</span>
            </div>
          ) : !thumbnail ? (
            <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex flex-col items-center justify-center gap-2 text-slate-300">
              {video.hasAccess ? (
                <>
                  <GraduationCap className="w-8 h-8 opacity-70" />
                  <span className="text-xs font-semibold">{isAcademyCourse(video) ? "Formation" : "Tutoriel"}</span>
                </>
              ) : (
                <>
                  <Lock className="w-8 h-8 opacity-70" />
                  <span className="text-xs font-semibold">
                    {video.price > 0 && video.includedInPremium ? "Inclus dans le Pass Premium" : "Contenu payant"}
                  </span>
                </>
              )}
            </div>
          ) : (
            <>
              <img
                src={thumbnail}
                alt={video.title}
                loading="lazy"
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 opacity-90 group-hover:opacity-100"
              />

              {/* Play Icon Hover Overlay */}
              <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-[1px] group-hover:bg-slate-950/20 transition-all flex items-center justify-center">
                <div className="w-12 h-12 rounded-full bg-[#0E7C66] text-white flex items-center justify-center shadow-lg transition-transform group-hover:scale-110">
                  {video.hasAccess ? <PlayCircle className="w-7 h-7 ml-0.5" /> : <Lock className="w-6 h-6" />}
                </div>
              </div>
            </>
          )}

          {/* Top Badges */}
          <div className="absolute top-3 left-3 right-3 flex items-center justify-between">
            <Badge className="bg-black/60 backdrop-blur-md text-white text-[10px] font-semibold border-none">
              {video.categoryLabel}
            </Badge>

            {isCompleted && (
              <Badge className="bg-emerald-600 text-white text-[10px] font-semibold flex items-center gap-1 border-none shadow-sm">
                <CheckCircle2 className="w-3 h-3" />
                Vu
              </Badge>
            )}
          </div>

          {isAcademyCourse(video) && (
            <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
              <Badge className="bg-white text-slate-900 hover:bg-white text-[11px] font-bold border-none shadow-sm">
                {academyPriceLabel(video)}
              </Badge>
              {isTeamAccess(video, isAdmin) && <TeamAccessBadge />}
            </div>
          )}

          {/* Duration Badge Bottom */}
          {video.duration && (
            <div className="absolute bottom-2 right-2 bg-black/75 backdrop-blur-md text-white text-[10px] px-2 py-0.5 rounded font-mono font-medium flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {video.duration}
            </div>
          )}
        </div>

        {/* Card Content Body */}
        <CardHeader className="p-4 pb-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground font-medium">
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{video.level}</span>
            <span>{video.comingSoon ? "Bientôt" : video.lessonCount > 1 ? `${video.lessonCount} leçons` : "Vidéo"}</span>
          </div>

          <CardTitle className="text-base font-space font-bold line-clamp-2 text-foreground group-hover:text-[#0E7C66] transition-colors leading-snug">
            {video.title}
          </CardTitle>

          <CardDescription className="text-xs line-clamp-3 text-muted-foreground leading-relaxed pt-1">
            {video.description}
          </CardDescription>
        </CardHeader>

        {/* Tags */}
        <div className="px-4 py-2 flex flex-wrap gap-1.5">
          {video.tags.map((tag, tIdx) => (
            <span
              key={tIdx}
              className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[10px] font-medium px-2 py-0.5 rounded-md"
            >
              #{tag}
            </span>
          ))}
        </div>
      </div>

      {/* Card Actions Footer */}
      <div className="p-4 pt-2 border-t border-slate-100 dark:border-slate-800/60 flex flex-wrap items-center justify-between gap-2 mt-2">
        <Button
          variant="ghost"
          size="sm"
          disabled={!video.lessonId || !video.hasAccess || saving}
          onClick={() => onToggle(video)}
          className={`text-xs h-8 px-2.5 rounded-lg ${
            isCompleted
              ? "text-emerald-600 hover:text-emerald-700 bg-emerald-50 dark:bg-emerald-950/30"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
          {isCompleted ? "Marqué comme vu" : "Marquer comme vu"}
        </Button>

        <Button
          size="sm"
          disabled={video.comingSoon}
          onClick={() => onOpen(video)}
          className="bg-[#0E7C66] hover:bg-emerald-700 text-white text-xs h-8 px-3.5 rounded-xl shadow-sm"
        >
          {video.comingSoon ? "Bientôt" : academyPrimaryLabel(video)}
          <ChevronRight className="w-3.5 h-3.5 ml-1" />
        </Button>
      </div>
    </Card>
  );
}
