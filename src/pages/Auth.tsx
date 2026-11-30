import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuthReady } from "@/hooks/useAuthReady";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Sparkles, Gift, Eye, EyeOff, GitPullRequestCreate, UserPlus, Volume2, VolumeX } from "lucide-react";
import { Session } from "@supabase/supabase-js";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import authHeroV5 from "@/assets/auth-hero-v5.jpg";
import { SEO } from "@/components/seo/SEO";
import { cn } from "@/lib/utils";
import { affiliateService } from "@/services/affiliateService";

const Auth = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  const { session, isReady } = useAuthReady();
  const handledSessionRef = useRef<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [signUpEmail, setSignUpEmail] = useState("");
  const [signUpPassword, setSignUpPassword] = useState("");
  const [signUpFullName, setSignUpFullName] = useState("");
  const [signUpPhone, setSignUpPhone] = useState("");
  const [signUpCountry, setSignUpCountry] = useState("");
  const [referralCode, setReferralCode] = useState("");

  const [signInEmail, setSignInEmail] = useState("");
  const [signInPassword, setSignInPassword] = useState("");
  const [showSignInPassword, setShowSignInPassword] = useState(false);
  const [showSignUpPassword, setShowSignUpPassword] = useState(false);

  const redirectPath = searchParams.get("redirect") || "";
  const prefillEmail = searchParams.get("email") || "";
  const isInvite = searchParams.get("invite") === "1";
  const [activeTab, setActiveTab] = useState<string>("signin");
  const [hasError, setHasError] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const vimeoIframeRef = useRef<HTMLIFrameElement>(null);

  const toggleSound = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (vimeoIframeRef.current?.contentWindow) {
      vimeoIframeRef.current.contentWindow.postMessage(
        JSON.stringify({
          method: "setVolume",
          value: nextMuted ? 0 : 1,
        }),
        "*"
      );
      vimeoIframeRef.current.contentWindow.postMessage(
        JSON.stringify({
          method: "setMuted",
          value: nextMuted,
        }),
        "*"
      );
    }
  };

  const triggerErrorShake = useCallback(() => {
    setHasError(true);
    setTimeout(() => setHasError(false), 500);
  }, []);

  useEffect(() => {
    if (prefillEmail) {
      setSignInEmail(prefillEmail);
      setSignUpEmail(prefillEmail);
    }
    if (isInvite) {
      // Default to signup so the invitee can quickly create their account if needed
      setActiveTab("signup");
    }
  }, [prefillEmail, isInvite]);

  useEffect(() => {
    const refCode = searchParams.get("ref") || localStorage.getItem("ecomfy_affiliate_ref");
    if (refCode) {
      setReferralCode(refCode.toUpperCase());
      localStorage.setItem("ecomfy_affiliate_ref", refCode.toUpperCase());
    }
  }, [searchParams]);

  const handleAuthenticatedSession = useCallback(async (currentSession: Session) => {
    const sessionKey = currentSession.access_token ?? currentSession.user.id;
    if (handledSessionRef.current === sessionKey) {
      return;
    }

    handledSessionRef.current = sessionKey;

    const urlParams = new URLSearchParams(window.location.search);
    const isEmailConfirmed = 
      urlParams.get("type") === "signup" || 
      urlParams.get("confirmed") === "true" || 
      window.location.hash.includes("type=signup") || 
      window.location.hash.includes("access_token");

    // Always attempt to record any pending referral stored in localStorage for the newly authenticated user
    try {
      const metaCode = currentSession.user.user_metadata?.referral_code;
      await affiliateService.checkAndRecordPendingReferral(
        currentSession.user.id,
        currentSession.user.email,
        typeof metaCode === "string" ? metaCode : null
      );
    } catch (err) {
      console.error("Error processing pending affiliate referral:", err);
    }

    if (isEmailConfirmed) {
      const referralKey = `referral_${currentSession.user.email}`;
      const storedReferralCode = localStorage.getItem(referralKey) || localStorage.getItem("ecomfy_affiliate_ref");

      if (storedReferralCode) {
        try {
          const { data: refResult, error: refError } = await supabase.rpc("process_referral_signup", {
            referred_user_id: currentSession.user.id,
            referral_code_input: storedReferralCode,
          });

          if (!refError && refResult) {
            toast({
              title: "Félicitations ! 🎉",
              description: "Votre email a été confirmé avec succès ! Vous avez reçu 5 générations gratuites (3 + 2 bonus de bienvenue) ! Bienvenue sur Ecomfy !",
            });
          } else {
            toast({
              title: "Félicitations ! 🎉",
              description: "Votre email a été confirmé avec succès. Bienvenue sur Ecomfy !",
            });
          }
        } catch (error) {
          console.error("Erreur lors du traitement du parrainage:", error);
          toast({
            title: "Félicitations ! 🎉",
            description: "Votre email a été confirmé avec succès. Bienvenue sur Ecomfy !",
          });
        } finally {
          localStorage.removeItem(referralKey);
        }
      } else {
        toast({
          title: "Félicitations ! 🎉",
          description: "Votre email a été confirmé avec succès. Bienvenue sur Ecomfy !",
        });
      }
    }

    if (redirectPath && redirectPath.startsWith("/")) {
      navigate(redirectPath, { replace: true });
    } else if (sessionStorage.getItem("ecomfy_pending_plan")) {
      navigate("/pricing", { replace: true });
    } else {
      navigate("/dashboard", { replace: true });
    }
  }, [navigate, toast, redirectPath]);

  useEffect(() => {
    if (!isReady) {
      return;
    }

    if (!session) {
      handledSessionRef.current = null;
      return;
    }

    void handleAuthenticatedSession(session);
  }, [handleAuthenticatedSession, isReady, session]);

  const validatePassword = (password: string): { valid: boolean; message?: string } => {
    if (password.length < 8) {
      return { valid: false, message: "Le mot de passe doit contenir au moins 8 caractères" };
    }
    if (!/[a-z]/.test(password)) {
      return { valid: false, message: "Le mot de passe doit contenir au moins une lettre minuscule" };
    }
    if (!/[A-Z]/.test(password)) {
      return { valid: false, message: "Le mot de passe doit contenir au moins une lettre majuscule" };
    }
    if (!/[0-9]/.test(password)) {
      return { valid: false, message: "Le mot de passe doit contenir au moins un chiffre" };
    }
    if (!/[!@#$%^&*(),.?\":{}|<>]/.test(password)) {
      return { valid: false, message: "Le mot de passe doit contenir au moins un caractère spécial (!@#$%^&*...)" };
    }
    return { valid: true };
  };

  const handleResendConfirmationEmail = async (emailToResend?: string) => {
    const targetEmail = (emailToResend || signInEmail || signUpEmail).trim().toLowerCase();
    if (!targetEmail) {
      toast({
        title: "Email requis",
        description: "Veuillez entrer votre adresse email pour recevoir un nouveau lien de confirmation.",
        variant: "destructive",
      });
      return;
    }

    setIsLoading(true);
    try {
      const redirectUrl = `${window.location.origin}/auth?type=signup&confirmed=true`;
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: targetEmail,
        options: {
          emailRedirectTo: redirectUrl,
        },
      });

      if (error) throw error;

      toast({
        title: "Email de confirmation renvoyé ! 📧",
        description: `Un nouveau lien de confirmation a été envoyé à ${targetEmail}. Veuillez vérifier votre boîte de réception et vos spams.`,
      });
    } catch (error) {
      console.error("Erreur renvoi email confirmation:", error);
      toast({
        title: "Erreur lors du renvoi",
        description: error instanceof Error ? error.message : "Impossible de renvoyer l'email de confirmation",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const validateRealEmail = (email: string): { valid: boolean; message?: string } => {
    const trimmed = email.trim().toLowerCase();
    
    if (!trimmed) {
      return { valid: false, message: "L'adresse email est obligatoire." };
    }

    // 1. Format RFC 5322 strict
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(trimmed)) {
      return { 
        valid: false, 
        message: "Format d'adresse email invalide. Veuillez entrer une adresse email réelle (ex: nom@gmail.com)." 
      };
    }

    const parts = trimmed.split("@");
    if (parts.length !== 2) {
      return { valid: false, message: "L'adresse email saisie est incorrecte." };
    }

    const [localPart, domainPart] = parts;

    // 2. Longueur minimale du nom d'utilisateur
    if (localPart.length < 2) {
      return { valid: false, message: "L'adresse email saisie est trop courte." };
    }

    // Détection des adresses factices/génériques (test@..., admin@..., aaaa@...)
    const repetitiveCharRegex = /^(.)\1{3,}@/;
    if (repetitiveCharRegex.test(trimmed) || /^(test|admin|asdf|qwerty|123456|user|fake|temp|null|undefined)@/i.test(trimmed)) {
      return { 
        valid: false, 
        message: "Veuillez entrer une adresse email personnelle ou professionnelle valide et existante." 
      };
    }

    // 3. Domaine et TLD
    const domainParts = domainPart.split(".");
    if (domainParts.length < 2 || domainParts.some(p => p.length === 0)) {
      return { valid: false, message: "Le nom de domaine de l'email est incomplet (ex: @gmail.com)." };
    }

    const tld = domainParts[domainParts.length - 1];
    if (tld.length < 2 || !/^[a-z]+$/i.test(tld)) {
      return { valid: false, message: "L'extension de l'email est invalide (ex: .com, .fr, .ci)." };
    }

    // 4. Domaines jetables/temporaires interdits
    const DISPOSABLE_DOMAINS = [
      "test.com", "test.fr", "example.com", "mailinator.com", "yopmail.com", 
      "yopmail.fr", "tempmail.com", "guerrillamail.com", "dispostable.com", 
      "10minutemail.com", "trashmail.com", "getairmail.com", "throwawaymail.com",
      "sharklasers.com", "maildrop.cc"
    ];
    if (DISPOSABLE_DOMAINS.includes(domainPart)) {
      return { 
        valid: false, 
        message: "Les adresses emails temporaires ou jetables ne sont pas autorisées sur Ecomfy. Veuillez utiliser votre adresse email." 
      };
    }

    // 5. Faute de frappe détectée sur les grands fournisseurs
    const TYPO_MAP: Record<string, string> = {
      "gmaill.com": "gmail.com",
      "gmal.com": "gmail.com",
      "gamil.com": "gmail.com",
      "gmall.com": "gmail.com",
      "gmai.com": "gmail.com",
      "yaho.com": "yahoo.com",
      "yahooo.com": "yahoo.com",
      "yaho.fr": "yahoo.fr",
      "hotmai.com": "hotmail.com",
      "hotmial.com": "hotmail.com",
      "outlok.com": "outlook.com",
    };

    if (TYPO_MAP[domainPart]) {
      return {
        valid: false,
        message: `Faute de frappe détectée dans l'adresse. Vouliez-vous dire @${TYPO_MAP[domainPart]} ?`
      };
    }

    return { valid: true };
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!signUpEmail || !signUpPassword || !signUpFullName || !signUpPhone || !signUpCountry) {
      toast({
        title: "Erreur",
        description: "Veuillez remplir tous les champs obligatoires",
        variant: "destructive",
      });
      return;
    }

    // 1. Validation de l'adresse email réelle et valide
    const emailValidation = validateRealEmail(signUpEmail);
    if (!emailValidation.valid) {
      triggerErrorShake();
      toast({
        title: "Adresse email invalide 🛑",
        description: emailValidation.message,
        variant: "destructive",
      });
      return;
    }

    // 2. Validation de la force du mot de passe
    const passwordCheck = validatePassword(signUpPassword);
    if (!passwordCheck.valid) {
      triggerErrorShake();
      toast({
        title: "Mot de passe faible",
        description: passwordCheck.message,
        variant: "destructive",
      });
      return;
    }

    setIsLoading(true);

    try {
      const trimmedEmail = signUpEmail.trim().toLowerCase();
      const rawPhoneDigits = signUpPhone.replace(/\D/g, "");

      // 3. Pré-vérification d'unicité de l'email dans la base de données
      const { data: existingEmailProfiles } = await supabase
        .from("profiles")
        .select("id, email")
        .eq("email", trimmedEmail)
        .limit(1);

      if (existingEmailProfiles && existingEmailProfiles.length > 0) {
        triggerErrorShake();
        setIsLoading(false);
        toast({
          title: "Adresse email déjà enregistrée 🛑",
          description: `L'adresse email "${trimmedEmail}" est déjà associée à un compte Ecomfy. Chaque compte doit posséder son propre email unique. Veuillez vous connecter ou utiliser une autre adresse.`,
          variant: "destructive",
        });
        return;
      }

      // 4. Pré-vérification d'unicité du numéro de téléphone dans la base de données
      if (rawPhoneDigits.length >= 6) {
        const { data: existingPhoneProfiles } = await supabase
          .from("profiles")
          .select("id, phone")
          .or(`phone.eq.${signUpPhone},phone.ilike.%${rawPhoneDigits}%`)
          .limit(1);

        if (existingPhoneProfiles && existingPhoneProfiles.length > 0) {
          triggerErrorShake();
          setIsLoading(false);
          toast({
            title: "Numéro de téléphone déjà utilisé 🛑",
            description: `Le numéro de téléphone "${signUpPhone}" est déjà associé à un autre compte Ecomfy. Chaque utilisateur doit avoir son propre numéro unique. Veuillez utiliser un autre numéro.`,
            variant: "destructive",
          });
          return;
        }
      }

      const redirectUrl = `${window.location.origin}/auth?type=signup&confirmed=true`;

      const typedReferralCode = referralCode.trim().toUpperCase();
      if (typedReferralCode) {
        localStorage.setItem(`referral_${trimmedEmail}`, typedReferralCode);
        // The code typed in the form wins over the one of an older link kept in this browser.
        localStorage.setItem("ecomfy_affiliate_ref", typedReferralCode);
      }

      const { error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password: signUpPassword,
        options: {
          emailRedirectTo: redirectUrl,
          data: {
            full_name: signUpFullName,
            phone: signUpPhone,
            country: signUpCountry,
            // Lets the referral survive a confirmation link opened on another device or browser.
            ...(typedReferralCode ? { referral_code: typedReferralCode } : {}),
          },
        },
      });

      if (error) throw error;

      toast({
        title: "Compte créé avec succès ! 🎉",
        description: "Un email de confirmation contenant un lien d'activation vous a été envoyé. Veuillez cliquer dessus pour activer votre compte.",
      });

      setSignUpEmail("");
      setSignUpPassword("");
      setSignUpFullName("");
      setSignUpPhone("");
      setSignUpCountry("");
      setReferralCode("");
    } catch (error) {
      triggerErrorShake();
      console.error("Erreur lors de l'inscription:", error);
      
      let errMsg = error instanceof Error ? error.message : "Une erreur est survenue lors de l'inscription";
      const lowerMsg = errMsg.toLowerCase();
      
      if (lowerMsg.includes("password is known to be weak")) {
        errMsg = "Le mot de passe est trop faible ou facile à deviner. Veuillez en choisir un autre plus complexe.";
      } else if (lowerMsg.includes("user already registered") || lowerMsg.includes("already exists") || lowerMsg.includes("already registered")) {
        errMsg = "🛑 Un compte existe déjà avec cette adresse email. Chaque utilisateur doit posséder son propre email unique.";
      } else if (lowerMsg.includes("invalid") && lowerMsg.includes("email")) {
        errMsg = "L'adresse email saisie n'est pas reconnue ou invalide.";
      }

      toast({
        title: "Erreur d'inscription",
        description: errMsg,
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    const trimmedEmail = signInEmail.trim().toLowerCase();

    if (!trimmedEmail) {
      toast({
        title: "Email requis",
        description: "Veuillez entrer votre email pour réinitialiser votre mot de passe",
        variant: "destructive",
      });
      return;
    }

    setIsLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo: `${window.location.origin}/reset-password`,
      });

      if (error) throw error;

      toast({
        title: "Email envoyé ! 📧",
        description: "Un email contenant un lien de réinitialisation vous a été envoyé. Cliquez sur ce lien pour créer un nouveau mot de passe.",
      });
    } catch (error) {
      console.error("Erreur réinitialisation:", error);
      toast({
        title: "Erreur",
        description: error instanceof Error ? error.message : "Une erreur est survenue",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!signInEmail || !signInPassword) {
      toast({
        title: "Erreur",
        description: "Veuillez remplir tous les champs",
        variant: "destructive",
      });
      return;
    }

    setIsLoading(true);

    try {
      const trimmedEmail = signInEmail.trim().toLowerCase();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password: signInPassword,
      });

      if (error) throw error;

      toast({
        title: "Connexion réussie ! 🎉",
        description: "Redirection vers votre espace Ecomfy…",
      });
    } catch (error) {
      triggerErrorShake();
      console.error("Erreur lors de la connexion:", error);
      const errorMessage = error instanceof Error ? error.message : "";

      if (errorMessage.toLowerCase().includes("email not confirmed")) {
        toast({
          title: "Email non vérifié",
          description: "Veuillez vérifier votre boîte mail et cliquer sur le lien de confirmation avant de vous connecter.",
          variant: "destructive",
        });
      } else if (errorMessage.toLowerCase().includes("invalid") || errorMessage.toLowerCase().includes("credentials")) {
        toast({
          title: "Connexion refusée",
          description: "Le serveur n'a pas pu valider ces identifiants. Vérifiez l'email exact, la casse du mot de passe et l'absence d'espaces cachés.",
          variant: "destructive",
        });
      } else {
        toast({
          title: "Erreur",
          description: errorMessage || "Une erreur est survenue lors de la connexion",
          variant: "destructive",
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSocialLogin = async (provider: "google") => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      toast({
        title: "Pas de connexion internet 📶",
        description: "Veuillez vérifier votre réseau wifi ou données mobiles avant de tenter la connexion Google.",
        variant: "destructive",
      });
      return;
    }

    setIsLoading(true);
    try {
      const redirectUrl = `${window.location.origin}/dashboard`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: redirectUrl,
          queryParams: {
            prompt: "select_account",
          },
        },
      });
      if (error) throw error;
    } catch (error) {
      console.error(`Erreur connexion ${provider}:`, error);
      toast({
        title: "Erreur de connexion Google",
        description: "Impossible d'initier l'authentification Google. Veuillez réessayer.",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
    <SEO
      title="Connexion & Inscription — Ecomfy"
      description="Connectez-vous à Ecomfy ou créez votre compte gratuit pour générer vos visuels, vidéos et lancer votre boutique e-commerce IA."
      path="/auth"
      noIndex={false}
    />
    <div className="min-h-screen w-full md:grid md:grid-cols-2 bg-background">

      {/* Left: form column */}
      <div className="flex min-h-full flex-col justify-center px-4 py-8 sm:px-12 lg:px-20 xl:px-24 bg-gradient-to-br from-[#0E7C66]/5 via-white to-[#0E7C66]/10 z-10 relative">
        <div className="w-full max-w-md mx-auto">
          <div className="mb-6 flex items-center justify-between">
            <h1 className="text-3xl font-extrabold text-slate-900 flex items-center tracking-tight">
              Ecom<span className="text-[#0E7C66]">fy</span>
            </h1>
            <Badge variant="secondary" className="rounded-full bg-[#0E7C66]/10 text-[#0E7C66] text-[10px] font-bold tracking-wider ml-3 border-0 px-3 py-1">
              V5 · Nouvelle version
            </Badge>
          </div>

          <div className="mb-6 md:mb-8">
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-2 text-slate-900">Bienvenue</h2>
            
            {/* Mobile Premium Banner */}
            <div className="mb-6 mt-4 relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0E7C66] to-[#0A5C4C] p-5 shadow-lg shadow-[#0E7C66]/20 md:hidden">
              <div className="absolute top-0 right-0 -mt-4 -mr-4 h-24 w-24 rounded-full bg-white/10 blur-xl"></div>
              <div className="absolute bottom-0 left-0 -mb-4 -ml-4 h-16 w-16 rounded-full bg-white/10 blur-lg"></div>
              
              <div className="relative z-10 flex flex-col gap-2">
                <div className="flex items-center gap-3 mb-1">
                  <span className="h-px w-6 bg-white/50" />
                  <span className="text-[10px] font-bold uppercase tracking-widest text-white/90">
                    Ecomfy V5
                  </span>
                </div>
                <p className="text-xl font-bold leading-tight text-white drop-shadow-sm">
                  Plateforme pour tout vendre simplement.
                </p>
              </div>
            </div>

            <p className="text-slate-500 text-sm md:text-base hidden md:block">
              Créez un compte ou connectez-vous pour commencer
            </p>
            
            <div className="mt-2 md:mt-4 inline-flex items-center gap-2.5 rounded-full bg-emerald-50 px-3.5 py-2 border border-emerald-100 shadow-sm">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
              </span>
              <span className="text-xs font-semibold text-emerald-800">
                {referralCode ? '5' : '3'} générations gratuites à l'inscription
              </span>
            </div>
          </div>

        <Card className={cn("border-slate-100 bg-white/80 backdrop-blur-sm shadow-xl md:shadow-2xl shadow-slate-200/50 transition-transform rounded-3xl overflow-hidden", hasError && "shake-error")}>
          <CardHeader className="bg-slate-50/50 border-b border-slate-100/50 pb-6 md:pb-6">
            <CardTitle className="text-xl font-bold text-slate-800 md:hidden">Connexion</CardTitle>
            <CardDescription className="text-slate-500 font-medium mt-1">
              Connectez-vous ou créez un compte pour continuer
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-6">
            {isInvite && prefillEmail && (
              <div className="mb-4 rounded-md border bg-primary/5 p-3 text-sm">
                Vous êtes invité(e) à rejoindre une boutique avec <strong>{prefillEmail}</strong>. Connectez-vous ou créez votre compte pour y accéder.
              </div>
            )}
            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="signin">Connexion</TabsTrigger>
                <TabsTrigger value="signup">Inscription</TabsTrigger>
              </TabsList>

              <TabsContent value="signin">
                <form onSubmit={handleSignIn} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="signin-email">Email</Label>
                    <Input
                      id="signin-email"
                      type="email"
                      placeholder="votre@email.com"
                      value={signInEmail}
                      onChange={(e) => setSignInEmail(e.target.value)}
                      required
                    />
                  </div>
                    <div className="space-y-2">
                      <Label htmlFor="signin-password">Mot de passe</Label>
                      <div className="relative">
                        <Input
                          id="signin-password"
                          type={showSignInPassword ? "text" : "password"}
                          placeholder="••••••••"
                          value={signInPassword}
                          onChange={(e) => setSignInPassword(e.target.value)}
                          required
                          className="pr-10"
                          autoComplete="current-password"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignInPassword((s) => !s)}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          aria-label={showSignInPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                        >
                          {showSignInPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  <Button type="submit" className="w-full bg-[#0E7C66] hover:bg-[#0A5C4C] text-white" disabled={isLoading}>
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Connexion...
                      </>
                    ) : (
                      "Se connecter"
                    )}
                  </Button>
                  <div className="mt-4 flex flex-col items-center gap-1.5 text-center">
                    <Button 
                      type="button"
                      variant="link" 
                      className="text-sm font-semibold text-[#0E7C66] hover:underline"
                      onClick={() => navigate("/reset-password", { state: { email: signInEmail } })}
                    >
                      Mot de passe oublié ?
                    </Button>
                    <button
                      type="button"
                      className="text-xs text-muted-foreground hover:text-[#0E7C66] hover:underline transition-colors"
                      onClick={() => handleResendConfirmationEmail(signInEmail)}
                    >
                      📧 Pas reçu le mail de confirmation ? Renvoyer le lien
                    </button>
                  </div>

                  <div className="relative my-4">
                    <Separator />
                    <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap bg-card px-2 text-xs text-muted-foreground">
                      ou continuer avec
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleSocialLogin("google")}
                      disabled={isLoading}
                      className="w-full"
                    >
                      <svg className="h-4 w-4 mr-2" viewBox="0 0 24 24">
                        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
                        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                      </svg>
                      Continuer avec Google
                    </Button>
                  </div>
                </form>
              </TabsContent>

              <TabsContent value="signup">
                <form onSubmit={handleSignUp} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="signup-name">Nom complet *</Label>
                    <Input
                      id="signup-name"
                      type="text"
                      placeholder="Jean Dupont"
                      value={signUpFullName}
                      onChange={(e) => setSignUpFullName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="signup-email">Email *</Label>
                    <Input
                      id="signup-email"
                      type="email"
                      placeholder="votre@email.com"
                      value={signUpEmail}
                      onChange={(e) => setSignUpEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="signup-phone">Numéro de téléphone *</Label>
                    <Input
                      id="signup-phone"
                      type="tel"
                      placeholder="+225 XX XX XX XX XX"
                      value={signUpPhone}
                      onChange={(e) => setSignUpPhone(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="signup-country">Pays *</Label>
                    <select
                      id="signup-country"
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                      value={signUpCountry}
                      onChange={(e) => setSignUpCountry(e.target.value)}
                      required
                    >
                      <option value="">Sélectionnez votre pays</option>
                      <option value="benin">Bénin</option>
                      <option value="burkina">Burkina Faso</option>
                      <option value="cameroun">Cameroun</option>
                      <option value="cote_ivoire">Côte d'Ivoire</option>
                      <option value="gabon">Gabon</option>
                      <option value="guinee">Guinée</option>
                      <option value="mali">Mali</option>
                      <option value="niger">Niger</option>
                      <option value="senegal">Sénégal</option>
                      <option value="togo">Togo</option>
                      <option value="rdc">République Démocratique du Congo</option>
                      <option value="congo">République du Congo</option>
                      <option value="tchad">Tchad</option>
                      <option value="autre">Autre</option>
                    </select>
                   </div>
                   <div className="space-y-2">
                     <Label htmlFor="signup-password">Mot de passe *</Label>
                     <div className="relative">
                       <Input
                         id="signup-password"
                         type={showSignUpPassword ? "text" : "password"}
                         placeholder="••••••••"
                         value={signUpPassword}
                         onChange={(e) => setSignUpPassword(e.target.value)}
                         required
                         minLength={8}
                         className="pr-10"
                         autoComplete="new-password"
                       />
                       <button
                         type="button"
                         onClick={() => setShowSignUpPassword((s) => !s)}
                         className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                         aria-label={showSignUpPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                       >
                         {showSignUpPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                       </button>
                     </div>
                     <p className="text-xs text-muted-foreground">
                       Min. 8 caractères avec majuscules, minuscules, chiffres et caractères spéciaux
                     </p>
                   </div>
                   <div className="space-y-2">
                     <Label htmlFor="referral-code">Code de parrainage (optionnel)</Label>
                     <div className="relative">
                       <Input
                         id="referral-code"
                         type="text"
                         placeholder="Entrez un code"
                         value={referralCode}
                         onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                         className="pr-10"
                       />
                       {referralCode && (
                         <Gift className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-primary" />
                       )}
                     </div>
                     {referralCode && (
                       <Badge variant="secondary" className="gap-1 text-xs">
                         <Gift className="h-3 w-3" />
                         +5 générations gratuites au total
                       </Badge>
                     )}
                   </div>
                   <Button type="submit" className="w-full bg-[#0E7C66] hover:bg-[#0A5C4C] text-white" disabled={isLoading}>
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Création du compte...
                      </>
                    ) : (
                      <>
                        <UserPlus className="mr-2 h-4 w-4" />
                        Créer mon compte
                      </>
                    )}
                  </Button>

                  <div className="relative my-4">
                    <Separator />
                    <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap bg-card px-2 text-xs text-muted-foreground">
                      ou s'inscrire avec
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleSocialLogin("google")}
                      disabled={isLoading}
                      className="w-full"
                    >
                      <svg className="h-4 w-4 mr-2" viewBox="0 0 24 24">
                        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
                        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                      </svg>
                      Continuer avec Google
                    </Button>
                  </div>
                </form>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>

          <div className="mt-4 text-center">
            <Button variant="link" onClick={() => navigate("/")}>
              ← Retour à l'accueil
            </Button>
          </div>
        </div>
      </div>

      {/* Right: presentation video column */}
      <div className="relative hidden md:flex flex-col justify-between h-full w-full min-h-screen overflow-hidden bg-slate-950">
        {/* Background poster fallback while video loads */}
        <img
          src={authHeroV5}
          alt="Créateur Ecomfy"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-30"
        />

        {/* Embedded Clean Vimeo Video (Background mode: no Vimeo logo, no title overlay, auto-looping) */}
        <div className="absolute inset-0 w-full h-full overflow-hidden pointer-events-none">
          <iframe
            ref={vimeoIframeRef}
            src="https://player.vimeo.com/video/1233651989?h=7f9d1d1563&autoplay=1&muted=1&loop=1&autopause=0&playsinline=1&dnt=1&transparent=0&title=0&byline=0&portrait=0&badge=0&controls=0&api=1"
            className="absolute top-1/2 left-1/2 w-[300%] h-[300%] min-w-full min-h-full -translate-x-1/2 -translate-y-1/2 object-cover"
            allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            title="Présentation Ecomfy V5"
          />
        </div>

        {/* Subtle top gradient for header elements readability only */}
        <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-slate-950/60 to-transparent pointer-events-none" />

        {/* Top bar over video: Version tag & Mute/Unmute toggle */}
        <div className="relative z-10 p-6 flex items-center justify-between">
          <div className="rounded-full bg-white/10 backdrop-blur-md border border-white/20 px-3 py-1.5 text-xs font-medium text-white flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>v5</span>
          </div>

          <button
            type="button"
            onClick={toggleSound}
            className="rounded-full bg-slate-900/60 hover:bg-slate-900/90 backdrop-blur-md border border-white/20 px-3.5 py-1.5 text-white transition-all hover:scale-105 active:scale-95 flex items-center gap-2 text-xs font-medium cursor-pointer shadow-lg"
            title={isMuted ? "Activer le son" : "Désactiver le son"}
          >
            {isMuted ? (
              <>
                <VolumeX className="h-4 w-4 text-white/80" />
                <span className="hidden sm:inline">Activer le son</span>
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4 text-emerald-400 animate-pulse" />
                <span className="hidden sm:inline">Son activé</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
    </>
  );
};

export default Auth;