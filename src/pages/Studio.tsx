import { useEffect, useRef, useState } from "react";
import { Header } from "@/components/Header";
import { ModeSwitcher } from "@/components/studio/ModeSwitcher";
import { PromptComposer } from "@/components/studio/PromptComposer";
import { MediaFile } from "@/components/studio/MediaUploader";
import { StudioSettings } from "@/components/studio/AdvancedSettings";
import { GenerationCard } from "@/components/studio/GenerationCard";
import { EmptyState } from "@/components/studio/EmptyState";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import {
  loadStudioMedia,
  loadStudioSession,
  saveStudioMedia,
  saveStudioSession,
  StudioMode,
} from "@/lib/studio/sessionStore";

// Au-delà, on arrête d'attendre : la vidéo reste consultable dans la Bibliothèque.
const VIDEO_WATCH_TIMEOUT_MS = 10 * 60 * 1000;

/** Message d'erreur renvoyé par une Edge Function (corps JSON de la réponse non-2xx). */
async function readFunctionError(error: any): Promise<string> {
  try {
    if (error?.context && typeof error.context.json === "function") {
      const errJson = await error.context.json();
      // `message` est le texte lisible ; `error` peut n'être qu'un code (ex. « rate_limited »).
      if (errJson?.message) return errJson.message;
      if (errJson?.error) return errJson.error;
    }
  } catch (_) {}
  return "";
}

/**
 * Refus ou échec renvoyé par le serveur dans un corps 200 (`success: false`, `error` lisible, `code` stable).
 * Un solde épuisé ouvre la fenêtre de recharge ; dans les autres cas le message est simplement affiché.
 */
function throwIfRefused(data: any) {
  if (!data || (data.success !== false && !data.error)) return;
  if (data.code === "credits_required") window.dispatchEvent(new Event("open-credits-dialog"));
  throw new Error(data.error || data.message || "La génération n'a pas pu être terminée.");
}

export default function Studio() {
  const [mode, setMode] = useState<StudioMode>("image");
  const [prompt, setPrompt] = useState("");
  const [media, setMedia] = useState<MediaFile[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedResult, setGeneratedResult] = useState<string | null>(null);
  // Nature du résultat affiché : elle ne change pas quand l'utilisateur bascule d'onglet (une image ne doit pas finir dans un lecteur vidéo).
  const [resultMode, setResultMode] = useState<StudioMode>("image");
  // Vidéo en préparation côté serveur : conservée pour reprendre l'attente après un rafraîchissement.
  const [pendingVideoId, setPendingVideoId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  // Tant que la session précédente n'est pas relue, on n'écrit rien (sinon on l'écraserait par l'état vide).
  const [hydrated, setHydrated] = useState(false);

  const [settings, setSettings] = useState<StudioSettings>({
    aspectRatio: "1:1",
    style: "professional",
    videoDuration: "10",
  });

  const videoChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const videoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopWatchingVideo = () => {
    if (videoChannelRef.current) {
      supabase.removeChannel(videoChannelRef.current);
      videoChannelRef.current = null;
    }
    if (videoTimeoutRef.current) {
      clearTimeout(videoTimeoutRef.current);
      videoTimeoutRef.current = null;
    }
  };

  // Ne pas laisser un canal temps réel ouvert si l'utilisateur quitte le Studio.
  useEffect(() => stopWatchingVideo, []);

  // Après un rafraîchissement : ré-afficher le dernier résultat et reprendre l'attente d'une vidéo en cours.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user?.id ?? null;
      const saved = uid ? loadStudioSession(uid) : null;
      const storedMedia = uid ? loadStudioMedia(uid) : [];
      if (cancelled) return;
      setUserId(uid);
      if (storedMedia.length > 0) {
        // Le champ `file` n'est lu nulle part : on le reconstruit depuis la data-URL pour garder le type MediaFile.
        const restored = await Promise.all(
          storedMedia.map(async (m) => {
            try {
              const blob = await (await fetch(m.url)).blob();
              return { id: m.id, url: m.url, file: new File([blob], m.name, { type: m.type }) } as MediaFile;
            } catch {
              return null;
            }
          }),
        );
        if (cancelled) return;
        setMedia(restored.filter((m): m is MediaFile => m !== null));
      }
      if (saved) {
        setMode(saved.mode);
        setPrompt(saved.prompt);
        if (saved.settings) setSettings(saved.settings);
        setGeneratedResult(saved.resultUrl);
        setResultMode(saved.resultMode);
        if (saved.pendingVideoId) {
          setPendingVideoId(saved.pendingVideoId);
          setIsGenerating(true);
          watchVideo(saved.pendingVideoId);
        }
      }
      setHydrated(true);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!hydrated || !userId) return;
    saveStudioSession(userId, { mode, prompt, settings, resultUrl: generatedResult, resultMode, pendingVideoId });
  }, [hydrated, userId, mode, prompt, settings, generatedResult, resultMode, pendingVideoId]);

  useEffect(() => {
    if (!hydrated || !userId) return;
    saveStudioMedia(
      userId,
      media.map((m) => ({ id: m.id, url: m.url, name: m.file.name, type: m.file.type })),
    );
  }, [hydrated, userId, media]);

  const watchVideo = (videoId: string) => {
    const handleRow = (row: any) => {
      if (row.status === "completed" && row.video_url && row.video_url !== "processing") {
        stopWatchingVideo();
        setPendingVideoId(null);
        setGeneratedResult(row.video_url);
        setResultMode("video");
        setIsGenerating(false);
        toast.success("Vidéo générée avec succès !");
      } else if (row.status === "failed" || row.status === "error") {
        // Le serveur écrit « failed » : attendre « error » laissait le chargement tourner indéfiniment.
        stopWatchingVideo();
        setPendingVideoId(null);
        setIsGenerating(false);
        toast.error("La génération de la vidéo a échoué. Réessayez dans quelques instants.");
      }
    };

    videoChannelRef.current = supabase
      .channel(`video-progress-${videoId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "generated_videos", filter: `id=eq.${videoId}` },
        (payload: any) => handleRow(payload.new),
      )
      .subscribe((status) => {
        // Une mise à jour peut survenir avant que l'abonnement soit actif : on relit l'état courant.
        if (status === "SUBSCRIBED") {
          supabase
            .from("generated_videos")
            .select("status, video_url")
            .eq("id", videoId)
            .maybeSingle()
            .then(({ data, error }) => {
              if (data) return handleRow(data);
              // Ligne supprimée entre-temps (ex. depuis la Bibliothèque) : inutile d'attendre jusqu'au délai maximal.
              if (!error) {
                stopWatchingVideo();
                setPendingVideoId(null);
                setIsGenerating(false);
              }
            });
        }
      });

    videoTimeoutRef.current = setTimeout(() => {
      stopWatchingVideo();
      setPendingVideoId(null);
      setIsGenerating(false);
      toast.info("La vidéo est toujours en préparation. Retrouvez-la dans votre bibliothèque dès qu'elle est prête.");
    }, VIDEO_WATCH_TIMEOUT_MS);
  };

  const handleGenerate = async () => {
    if (!prompt.trim() && media.length === 0) {
      toast.error("Veuillez entrer une description ou ajouter une image.");
      return;
    }

    stopWatchingVideo();
    setPendingVideoId(null);
    setIsGenerating(true);
    setGeneratedResult(null);
    let keepGenerating = false;

    try {
      const { data: { user } } = await supabase.auth.getUser();

      if (mode === "image") {
        const body: any = {
          mode: media.length > 0 ? "image-edit" : "text-to-image",
          prompt: prompt,
          style: settings.style,
          aspectRatio: settings.aspectRatio,
          userId: user?.id,
        };

        if (media.length > 0) {
          body.sourceImage = media[0].url;
        }

        const { data, error } = await supabase.functions.invoke("generate-ai-image", {
          body,
        });

        if (error) {
          const serverMsg = await readFunctionError(error);
          throw new Error(serverMsg || "Le service de génération d'images rencontre une petite pause. Veuillez réessayer dans un instant.");
        }
        throwIfRefused(data);

        setGeneratedResult(data.imageUrl);
        setResultMode("image");
        if (data.referenceIgnored) {
          toast.warning("Votre photo n'a pas pu être utilisée comme référence : l'image a été générée à partir de la description seule.");
        } else if (data.savedToLibrary === false) {
          toast.warning("Image générée, mais elle n'a pas pu être enregistrée dans votre bibliothèque. Téléchargez-la maintenant.");
        } else {
          toast.success("Image générée et enregistrée dans votre bibliothèque !");
        }
        
      } else {
        const { data, error } = await supabase.functions.invoke("generate-video", {
          body: {
            description: prompt,
            duration: parseInt(settings.videoDuration),
            referenceImages: media.map(m => m.url),
            platform: settings.aspectRatio === "9:16" ? "tiktok" : settings.aspectRatio === "16:9" ? "youtube" : "instagram",
            style: settings.style,
            productName: "Génération Studio",
            niche: "Créatif",
            price: "N/A",
            userId: user?.id,
          },
        });

        if (error) {
          const serverMsg = await readFunctionError(error);
          throw new Error(serverMsg || "Le service de génération vidéo rencontre une petite pause. Veuillez réessayer dans un instant.");
        }
        throwIfRefused(data);

        if (data.videoId) {
          toast.info("Vidéo en cours de préparation, cela peut prendre quelques minutes...");
          setPendingVideoId(data.videoId);
          watchVideo(data.videoId);
          // La génération continue en arrière-plan : le chargement reste affiché jusqu'au résultat.
          keepGenerating = true;
          return;
        } else if (data.videoUrl) {
          setGeneratedResult(data.videoUrl);
          setResultMode("video");
          toast.success("Vidéo générée avec succès !");
        }
      }
    } catch (error: any) {
      console.error("Generation error:", error);
      toast.error(error.message || "La génération n'a pas pu être terminée. Réessayez dans quelques instants.");
    } finally {
      if (!keepGenerating) setIsGenerating(false);
    }
  };

  const handleAnimateImage = async (url: string) => {
    try {
      const response = await fetch(url);
      const blob = await response.blob();
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        setMedia([{
          id: Math.random().toString(36).substring(7),
          url: dataUrl,
          file: new File([blob], "generated_image.png", { type: "image/png" })
        }]);
        setMode("video");
        setPrompt("");
        setGeneratedResult(null);
        toast.info("Mode vidéo activé. Décrivez comment animer cette image !");
      };
      reader.readAsDataURL(blob);
    } catch (error) {
      toast.error("Erreur lors du transfert de l'image.");
    }
  };

  const handleDownload = async () => {
    if (!generatedResult) return;
    const filename = `ecomfy-${resultMode}-${Date.now()}.${resultMode === "video" ? "mp4" : "png"}`;
    try {
      // L'attribut `download` est ignoré pour une URL d'un autre domaine (stockage) :
      // on passe par un blob pour forcer le téléchargement au lieu d'ouvrir le fichier.
      const response = await fetch(generatedResult);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blobUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    } catch (error) {
      console.error("Download error:", error);
      toast.error("Impossible de télécharger le fichier.");
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background selection:bg-[#0E7C66]/20 relative overflow-x-clip">
      {/* Background glow effects */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-96 bg-gradient-to-b from-[#0E7C66]/10 via-emerald-500/5 to-transparent blur-3xl pointer-events-none -z-10" />

      <Header inApp />
      
      <main className="flex-1 flex flex-col relative w-full max-w-7xl mx-auto px-4 py-6 md:py-10">
        {/* Top Mode Switcher */}
        <div className="w-full flex justify-center mb-8 relative z-10">
          <ModeSwitcher 
            mode={mode} 
            onChange={(newMode) => {
              setMode(newMode);
            }} 
          />
        </div>

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col w-full relative">
          
          {!generatedResult && !isGenerating && (
            <EmptyState mode={mode} onSuggestionClick={(p) => setPrompt(p)} />
          )}

          {isGenerating && !generatedResult && (
            <div className="flex-1 flex flex-col items-center justify-center min-h-[350px] my-auto animate-in fade-in zoom-in duration-500">
              <div className="relative flex items-center justify-center w-24 h-24 bg-card rounded-3xl border border-border shadow-xl mb-6">
                <Loader2 className="w-12 h-12 text-[#0E7C66] animate-spin" />
                <Sparkles className="w-5 h-5 text-amber-500 absolute top-2 right-2 animate-bounce" />
              </div>
              <h3 className="text-2xl font-black text-foreground mb-2 tracking-tight">
                {mode === "image" && !pendingVideoId ? "Génération Afri AI Gen+ en cours..." : "Génération vidéo IA en cours..."}
              </h3>
              <p className="text-muted-foreground text-sm max-w-md text-center font-medium leading-relaxed">
                L'intelligence artificielle compose votre rendu studio en qualité maximale. Cela prend quelques secondes.
              </p>
            </div>
          )}

          {generatedResult && (
            <GenerationCard
              url={generatedResult}
              mode={resultMode}
              onAnimateImage={handleAnimateImage}
              onDownload={handleDownload}
              onRegenerate={handleGenerate}
              onLoadError={() => {
                setGeneratedResult(null);
                toast.info("Ce résultat n'est plus disponible. Générez-en un nouveau.");
              }}
            />
          )}

          {/* Prompt Composer pinned at the bottom */}
          <div className="w-full mt-auto pt-6 sticky bottom-[4.5rem] md:bottom-4 z-20">
            <PromptComposer
              prompt={prompt}
              setPrompt={setPrompt}
              media={media}
              setMedia={setMedia}
              mode={mode}
              settings={settings}
              setSettings={setSettings}
              onGenerate={handleGenerate}
              isGenerating={isGenerating}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
