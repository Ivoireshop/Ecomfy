import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, CheckCircle, ExternalLink } from "lucide-react";
import { useAuthReady } from "@/hooks/useAuthReady";

// Achat d'une formation : « confirmé » seulement quand le serveur dit que l'accès est ouvert.
function CoursePaymentResult({ reference, courseId }: { reference: string; courseId: string | null }) {
  const navigate = useNavigate();
  const { user, isReady } = useAuthReady();
  const [state, setState] = useState<"checking" | "paid" | "pending">("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isReady) return;
    if (!user) { setState("pending"); return; }
    let cancelled = false;
    setState("checking");
    supabase.functions.invoke("verify-payment", { body: { reference } }).then(({ data, error }) => {
      if (!cancelled) setState(!error && data?.applied ? "paid" : "pending");
    });
    return () => { cancelled = true; };
  }, [reference, isReady, user?.id, attempt]);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="max-w-lg w-full text-center">
        <CardHeader>
          <div className="mx-auto mb-3">
            {state === "paid" ? <CheckCircle className="h-12 w-12 text-green-600" />
              : <Loader2 className={`h-12 w-12 text-muted-foreground ${state === "checking" ? "animate-spin" : ""}`} />}
          </div>
          <CardTitle className="text-2xl">
            {state === "paid" ? "Paiement confirmé" : state === "checking" ? "Vérification du paiement…" : "Paiement en attente de confirmation"}
          </CardTitle>
          <p className="text-muted-foreground" aria-live="polite">
            {state === "paid" ? "Votre formation est ouverte."
              : state === "checking" ? "Quelques secondes."
              : user ? "Dès que la confirmation arrive, la formation s'ouvre sur votre compte. Ne payez pas une deuxième fois."
              : "Connectez-vous avec le compte utilisé pour l'achat pour suivre ce paiement."}
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {state === "paid" && courseId && (
            <Button onClick={() => navigate(`/student/course/${courseId}`)}>Suivre la formation</Button>
          )}
          {state === "pending" && (user
            ? <Button onClick={() => setAttempt((n) => n + 1)}>Vérifier à nouveau</Button>
            : <Button onClick={() => navigate(`/auth?mode=login&redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`)}>Se connecter</Button>)}
          <Button variant="outline" onClick={() => navigate("/academy")}>Retour à l'Académie</Button>
        </CardContent>
      </Card>
    </div>
  );
}

function GenericPaymentSuccess() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [whatsappLink, setWhatsappLink] = useState<string | null>(null);
  const [courseName, setCourseName] = useState<string>("");
  const [isFree, setIsFree] = useState(false);
  const { user, isReady } = useAuthReady();
  const enrollmentId = searchParams.get("enrollment_id");
  const paymentRef = searchParams.get("ref");
  const shopId = searchParams.get("shop_id");

  useEffect(() => {
    // Filet de sécurité : si on revient de GeniusPay avec une référence,
    // on vérifie le statut côté serveur et on crédite si nécessaire.
    if (paymentRef) {
      verifyPayment(paymentRef).finally(() => {
        if (shopId) navigate(`/shop-editor/${shopId}`, { replace: true });
        if (!enrollmentId) setLoading(false);
      });
    } else if (enrollmentId) {
      loadEnrollmentDetails();
    } else if (shopId) {
      navigate(`/shop-editor/${shopId}`, { replace: true });
    } else {
      setLoading(false);
    }
  }, [enrollmentId, paymentRef, shopId, navigate]);

  const verifyPayment = async (reference: string) => {
    try {
      const { data, error } = await supabase.functions.invoke("verify-payment", {
        body: { reference },
      });
      if (error) {
        console.warn("verify-payment error:", error);
        return;
      }
      if (data?.applied) {
        toast.success("Paiement confirmé et compte mis à jour !");
      }
      if (data?.shop_id) {
        navigate(`/shop-editor/${data.shop_id}`, { replace: true });
      }
    } catch (e) {
      console.warn("verify-payment failed:", e);
    }
  };

  const loadEnrollmentDetails = async () => {
    try {
      // Un étudiant anonyme ne peut pas relire son inscription : le cours est transmis dans l'URL
      let targetCourseId = searchParams.get("course_id");
      if (!targetCourseId) {
        const { data: enrollment, error: enrollmentError } = await supabase
          .from("enrollments")
          .select("course_id")
          .eq("id", enrollmentId)
          .single();

        if (enrollmentError) throw enrollmentError;
        targetCourseId = enrollment.course_id;
      }

      const { data: course, error: courseError } = await supabase
        .from("courses")
        .select("title, whatsapp_group_link, price")
        .eq("id", targetCourseId)
        .single();

      if (courseError) throw courseError;

      setCourseName(course.title);
      setIsFree(Number(course.price) <= 0);
      setWhatsappLink(course.whatsapp_group_link);
    } catch (error) {
      console.error("Error loading details:", error);
      toast.error("Erreur lors du chargement des détails");
    } finally {
      setLoading(false);
    }
  };

  if (loading || !isReady) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <Card className="max-w-2xl w-full">
        <CardHeader className="text-center pb-8">
          <div className="mx-auto w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mb-4">
            <CheckCircle className="h-10 w-10 text-green-600" />
          </div>
          <CardTitle className="text-3xl">
            {enrollmentId ? "Inscription enregistrée !" : "Paiement confirmé avec succès !"}
          </CardTitle>
          <p className="text-muted-foreground mt-2">
            {courseName
              ? `Merci pour votre inscription à "${courseName}". ${isFree ? "Le formateur doit la valider." : "Votre paiement sera validé sous 24h."}`
              : "Merci, votre paiement a été traité."}
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          {enrollmentId && (
            <div className="bg-muted/50 p-6 rounded-lg space-y-4">
              <h3 className="font-semibold text-lg">Étapes suivantes :</h3>
              <ol className="list-decimal list-inside space-y-2 text-sm text-muted-foreground">
                <li>{isFree ? "Le formateur valide votre inscription" : "Votre paiement est vérifié par le formateur (sous 24h)"}</li>
                {user ? (
                  <li>Une fois la validation faite, la formation apparaît dans l'espace étudiant du compte lié à votre email</li>
                ) : (
                  <>
                    <li>Après validation, un compte utilisateur est créé automatiquement avec votre email</li>
                    <li>Vous recevrez vos identifiants par email pour accéder à votre espace étudiant</li>
                  </>
                )}
                {whatsappLink && <li>Rejoignez le groupe WhatsApp d'accompagnement ci-dessous</li>}
              </ol>
            </div>
          )}

          {whatsappLink && (
            <div className="border-2 border-green-500 rounded-lg p-6 space-y-4 bg-green-50">
              <div className="flex items-center gap-2">
                <div className="w-12 h-12 bg-green-500 rounded-full flex items-center justify-center">
                  <svg className="w-8 h-8 text-white" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>
                  </svg>
                </div>
                <div>
                  <h3 className="font-semibold text-lg text-green-800">
                    Rejoignez notre groupe d'accompagnement
                  </h3>
                  <p className="text-sm text-green-700">
                    Cliquez ci-dessous pour accéder au groupe WhatsApp
                  </p>
                </div>
              </div>
              
              <Button
                className="w-full bg-green-600 hover:bg-green-700"
                size="lg"
                asChild
              >
                <a
                  href={whatsappLink}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink className="h-5 w-5 mr-2" />
                  Rejoindre le groupe WhatsApp maintenant
                </a>
              </Button>
              
              <p className="text-xs text-green-700 text-center">
                Ce lien vous permet de rejoindre directement le groupe d'accompagnement de votre formation
              </p>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <Button
              variant="outline"
              className="sm:flex-1"
              onClick={() => navigate(!user ? "/auth?mode=login" : enrollmentId ? "/student" : "/dashboard")}
            >
              {!user ? "Se connecter" : enrollmentId ? "Mon espace étudiant" : "Tableau de bord"}
            </Button>
            <Button
              className="sm:flex-1"
              onClick={() => navigate("/")}
            >
              Retour à l'accueil
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
export default function PaymentSuccess() {
  const [searchParams] = useSearchParams();
  const reference = searchParams.get("ref");
  if (searchParams.get("type") === "course_purchase" && reference) {
    return <CoursePaymentResult reference={reference} courseId={searchParams.get("course_id")} />;
  }
  return <GenericPaymentSuccess />;
}
