import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from "react-router-dom";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { ThemeProvider } from "next-themes";
import { SupportButton } from "@/components/SupportButton";
import { MobileBottomNav } from "@/components/MobileBottomNav";
import { Suspense, useEffect } from "react";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { isCustomShopHostname } from "@/lib/leanShopPath";
import { useCommunityNotifications } from "@/hooks/useCommunityNotifications";
import { useOrderNotifications } from "@/hooks/useOrderNotifications";
import { useNativePush } from "@/hooks/useNativePush";
import { useWebPush } from "@/hooks/useWebPush";
import { useAffiliateReferralSync } from "@/hooks/useAffiliateReferralSync";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";

// Eager load: landing only (critical path)
import Index from "./pages/Index";

// Lazy load all other pages
const Auth = lazyWithRetry(() => import("./pages/Auth"));
const Studio = lazyWithRetry(() => import("./pages/Studio"));
const Library = lazyWithRetry(() => import("./pages/Library"));
const Subscription = lazyWithRetry(() => import("./pages/Subscription"));
const Feedback = lazyWithRetry(() => import("./pages/Feedback"));
const NotFound = lazyWithRetry(() => import("./pages/NotFound"));
const ResetPassword = lazyWithRetry(() => import("./pages/ResetPassword"));
const VerifyEmail = lazyWithRetry(() => import("./pages/VerifyEmail"));
const OAuthConsent = lazyWithRetry(() => import("./pages/OAuthConsent"));
const AcceptShopInvite = lazyWithRetry(() => import("./pages/AcceptShopInvite"));
const PaymentHistory = lazyWithRetry(() => import("./pages/PaymentHistory"));
const PromoCodeManager = lazyWithRetry(() => import("./pages/PromoCodeManager"));
const FounderDashboard = lazyWithRetry(() => import("./pages/FounderDashboard"));
const FounderTroubleshooting = lazyWithRetry(() => import("./pages/FounderTroubleshooting"));
const CorporateGovernance = lazyWithRetry(() => import("./pages/CorporateGovernance"));
const CorporateOnboardingPage = lazyWithRetry(() => import("./pages/CorporateOnboardingPage"));
const GovernanceDocumentPage = lazyWithRetry(() => import("./pages/GovernanceDocumentPage"));
const AssociateSpace = lazyWithRetry(() => import("./pages/AssociateSpace"));
const SeoIntelligencePage = lazyWithRetry(() => import("./pages/SeoIntelligencePage"));
const Referral = lazyWithRetry(() => import("./pages/Referral"));
const Tutorial = lazyWithRetry(() => import("./pages/Tutorial"));
const Academy = lazyWithRetry(() => import("./pages/Academy"));
const Demo = lazyWithRetry(() => import("./pages/Demo"));
const StudentDashboard = lazyWithRetry(() => import("./pages/StudentDashboard"));
const StudentCourse = lazyWithRetry(() => import("./pages/StudentCourse"));
const StudentCertificates = lazyWithRetry(() => import("./pages/StudentCertificates"));
const EnrollmentCheckout = lazyWithRetry(() => import("./pages/EnrollmentCheckout"));
const PaymentSuccess = lazyWithRetry(() => import("./pages/PaymentSuccess"));
const VerifyCertificate = lazyWithRetry(() => import("./pages/VerifyCertificate"));
const CertificateView = lazyWithRetry(() => import("./pages/CertificateView"));
const PrivacyPolicy = lazyWithRetry(() => import("./pages/PrivacyPolicy"));
const TermsOfService = lazyWithRetry(() => import("./pages/TermsOfService"));
const CookiesPolicy = lazyWithRetry(() => import("./pages/CookiesPolicy"));
const ApiDocumentation = lazyWithRetry(() => import("./pages/ApiDocumentation"));
const LegalNotice = lazyWithRetry(() => import("./pages/LegalNotice"));
const ShopManager = lazyWithRetry(() => import("./pages/ShopManager"));
const ShopBuilder = lazyWithRetry(() => import("./pages/ShopBuilder"));
const ShopEditor = lazyWithRetry(() => import("./pages/ShopEditor"));
const MetaAdsCallback = lazyWithRetry(() => import("./pages/MetaAdsCallback"));
const ShopView = lazyWithRetry(() => import("./pages/ShopView"));
const ProductView = lazyWithRetry(() => import("./pages/ProductView"));
const ProtectedRoute = lazyWithRetry(() => import("./components/ProtectedRoute"));
const OrderConfirmed = lazyWithRetry(() => import("./pages/OrderConfirmed"));
const DigitalDownload = lazyWithRetry(() => import("./pages/DigitalDownload"));
const Unsubscribe = lazyWithRetry(() => import("./pages/Unsubscribe"));
const VisuelsPublicitaires = lazyWithRetry(() => import("./pages/VisuelsPublicitaires"));
const VideosPublicitaires = lazyWithRetry(() => import("./pages/VideosPublicitaires"));
const BoutiquesEcommerce = lazyWithRetry(() => import("./pages/BoutiquesEcommerce"));
const Community = lazyWithRetry(() => import("./pages/Community"));
const Dashboard = lazyWithRetry(() => import("./pages/Dashboard"));
const Documentation = lazyWithRetry(() => import("./pages/Documentation"));
const Health = lazyWithRetry(() => import("./pages/Health"));
const AiQuota = lazyWithRetry(() => import("./pages/AiQuota"));
const Profile = lazyWithRetry(() => import("./pages/Profile"));
const DeliverySignup = lazyWithRetry(() => import("./pages/DeliverySignup"));
const DeliveryDashboard = lazyWithRetry(() => import("./pages/DeliveryDashboard"));
const FounderRoute = lazyWithRetry(() => import("./components/FounderRoute"));
const ConnectUsPage = lazyWithRetry(() => import("./pages/ConnectUsPage"));
const SeoPreview = lazyWithRetry(() => import("./pages/founder/SeoPreview"));
const ShopPaymentControl = lazyWithRetry(() => import("./pages/founder/ShopPaymentControl"));
const KycReview = lazyWithRetry(() => import("./pages/founder/KycReview"));
const SubscriptionPlansAdmin = lazyWithRetry(() => import("./pages/founder/SubscriptionPlansAdmin"));
const PricingDashboard = lazyWithRetry(() => import("./pages/PricingDashboard"));
const DriverApp = lazyWithRetry(() => import("./pages/driver/DriverApp"));
const DriverHome = lazyWithRetry(() => import("./pages/driver/DriverHome"));
const DriverScanner = lazyWithRetry(() => import("./pages/driver/DriverScanner"));
const DriverMission = lazyWithRetry(() => import("./pages/driver/DriverMission"));
const DeliveryRegisterPage = lazyWithRetry(() => import("./pages/DeliveryRegisterPage"));
const DeliveryStatusPage = lazyWithRetry(() => import("./pages/DeliveryStatusPage"));
const DeliveryAdminPage = lazyWithRetry(() => import("./pages/DeliveryAdminPage"));
const DeliveryPartnerDashboard = lazyWithRetry(() => import("./pages/DeliveryPartnerDashboard"));
const DeliveryDirectoryPage = lazyWithRetry(() => import("./pages/DeliveryDirectoryPage"));
const DeliveryFieldVisitsPage = lazyWithRetry(() => import("./pages/DeliveryFieldVisitsPage"));
const DeliveryFeesPage = lazyWithRetry(() => import("./pages/DeliveryFeesPage"));
const DeliveryPremiumPage = lazyWithRetry(() => import("./pages/DeliveryPremiumPage"));
const DeliveryAdminFeesPage = lazyWithRetry(() => import("./pages/DeliveryAdminFeesPage"));
const DeliveryAdminFinancePage = lazyWithRetry(() => import("./pages/DeliveryAdminFinancePage"));
const DeliveryAgentPage = lazyWithRetry(() => import("./pages/DeliveryAgentPage"));
const DeliveryResubmissionPage = lazyWithRetry(() => import("./pages/DeliveryResubmissionPage"));
const DeliveryJoinPage = lazyWithRetry(() => import("./pages/DeliveryJoinPage"));
const DeliveryOperationsPage = lazyWithRetry(() => import("./pages/DeliveryOperationsPage"));
const EcomfyPay = lazyWithRetry(() => import("./pages/EcomfyPay"));
const EcomfyPayCheckout = lazyWithRetry(() => import("./pages/EcomfyPayCheckout"));
const EcomfyPaySandboxCheckout = lazyWithRetry(() => import("./pages/EcomfyPaySandboxCheckout"));
const EcomfyPayApiDocs = lazyWithRetry(() => import("./pages/EcomfyPayApiDocs"));
const AffiliateSpace = lazyWithRetry(() => import("./pages/AffiliateSpace"));
const CompleteProfile = lazyWithRetry(() => import("./pages/CompleteProfile"));


// Detect when the visitor arrives via a custom shop domain. In that case the
// root path "/" should render the shop (resolved by hostname inside ShopView)
// instead of the marketing landing page.
const isCustomShopHost = typeof window !== "undefined" && isCustomShopHostname(window.location.hostname, import.meta.env.DEV);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Conservative caching: avoids redundant refetches across the dashboard
      // without changing any UI or business logic. Pages still refetch on mount
      // when stale (60s) and keep data in memory for 5 min.
      staleTime: 60 * 1000,
      gcTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const PageLoader = () => (
  <div className="flex items-center justify-center min-h-screen">
    <div className="flex flex-col items-center gap-4">
      <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      <p className="text-sm text-muted-foreground">Chargement...</p>
    </div>
  </div>
);

const AppContent = () => {
  const location = useLocation();
  useCommunityNotifications();
  useOrderNotifications();
  useNativePush();
  useWebPush();
    const isShopView = location.pathname.startsWith("/shop/") || location.pathname.startsWith("/shop-preview/") || (isCustomShopHost && location.pathname === "/");
  const isOrderConfirmed = location.pathname.startsWith("/order-confirmed") || location.pathname.startsWith("/telechargement");
  const isPayCheckout = location.pathname.startsWith("/pay/");
  const isPublicPage = PUBLIC_PAGES.includes(location.pathname) || isOrderConfirmed || isPayCheckout;
  const isDriverApp = location.pathname.startsWith("/delivery/driver");
  const showSidebar = !isPublicPage && !isShopView && !isDriverApp;
  const showSupport = !isPublicPage && !isShopView && !isDriverApp;
  const hideChrome = isShopView || isOrderConfirmed || isDriverApp;

  return (
    <div className={hideChrome ? "" : "pb-16 md:pb-0"}>
      {showSupport && <SupportButton />}
      {!isOrderConfirmed && <MobileBottomNav />}
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={isCustomShopHost ? <ShopView /> : <Index />} />
          <Route path="/auth" element={<Auth />} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <Dashboard />
              </ProtectedRoute>
            }
          />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/oauth/consent" element={<OAuthConsent />} />
          <Route path="/accept-shop-invite" element={<AcceptShopInvite />} />
          <Route path="/unsubscribe" element={<Unsubscribe />} />
          <Route path="/visuels-publicitaires" element={<VisuelsPublicitaires />} />
          <Route path="/videos-publicitaires" element={<VideosPublicitaires />} />
          <Route path="/boutiques-ecommerce" element={<BoutiquesEcommerce />} />
          <Route
            path="/subscription" 
            element={
              <ProtectedRoute>
                <Subscription />
              </ProtectedRoute>
            } 
          />
          <Route
            path="/pricing" 
            element={
              <ProtectedRoute>
                <PricingDashboard />
              </ProtectedRoute>
            } 
          />
          <Route path="/generator" element={<Navigate to="/studio" replace />} />
          <Route path="/video-creator" element={<Navigate to="/studio" replace />} />
          <Route 
            path="/library" 
            element={
              <ProtectedRoute>
                <Library />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/feedback" 
            element={
              <ProtectedRoute>
                <Feedback />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/payment-history" 
            element={
              <ProtectedRoute>
                <PaymentHistory />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/promo-codes" 
            element={
              <ProtectedRoute>
                <PromoCodeManager />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/founder-dashboard" 
            element={
              <ProtectedRoute>
                <FounderDashboard />
              </ProtectedRoute>
            } 
          />
          <Route path="/founder" element={<Navigate to="/founder-dashboard" replace />} />
          <Route path="/admin" element={<Navigate to="/founder-dashboard" replace />} />
          <Route
            path="/corporate-governance"
            element={
              <FounderRoute>
                <CorporateGovernance />
              </FounderRoute>
            }
          />
          <Route
            path="/governance/onboarding"
            element={<CorporateOnboardingPage />}
          />
          <Route
            path="/governance/invitation/:token"
            element={<CorporateOnboardingPage />}
          />
          <Route
            path="/governance/documents/:documentId"
            element={
              <FounderRoute>
                <GovernanceDocumentPage />
              </FounderRoute>
            }
          />
          <Route
            path="/associate-space"
            element={
              <FounderRoute>
                <AssociateSpace />
              </FounderRoute>
            }
          />
          <Route
            path="/seo"
            element={
              <ProtectedRoute>
                <SeoIntelligencePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/seo/*"
            element={
              <ProtectedRoute>
                <SeoIntelligencePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/ecomfy-pay"
            element={
              <ProtectedRoute>
                <EcomfyPay />
              </ProtectedRoute>
            }
          />
          <Route path="/pay/sandbox/:paymentId" element={<EcomfyPaySandboxCheckout />} />
          <Route path="/pay/:linkKey" element={<EcomfyPayCheckout />} />
          <Route path="/developers/ecomfy-pay" element={<EcomfyPayApiDocs />} />
          <Route
            path="/founder-troubleshooting"
            element={
              <ProtectedRoute>
                <FounderTroubleshooting />
              </ProtectedRoute>
            }
          />
          <Route
            path="/founder/seo-preview"
            element={
              <FounderRoute>
                <SeoPreview />
              </FounderRoute>
            }
          />
          <Route
            path="/founder/shop-payment-control"
            element={
              <FounderRoute>
                <ShopPaymentControl />
              </FounderRoute>
            }
          />
          <Route
            path="/founder/kyc-review"
            element={
              <FounderRoute>
                <KycReview />
              </FounderRoute>
            }
          />
          <Route
            path="/founder/subscription-plans"
            element={
              <FounderRoute>
                <SubscriptionPlansAdmin />
              </FounderRoute>
            }
          />
          <Route path="/studio" element={
            <ProtectedRoute>
              <Studio />
            </ProtectedRoute>
          } />
          <Route path="/generator" element={<Navigate to="/studio" replace />} />
          <Route 
            path="/referral" 
            element={
              <ProtectedRoute>
                <Referral />
              </ProtectedRoute>
            } 
          />
          <Route
            path="/ai-quota"
            element={
              <ProtectedRoute>
                <AiQuota />
              </ProtectedRoute>
            }
          />
          <Route 
            path="/tutorial" 
            element={<Tutorial />} 
          />
          <Route 
            path="/academy" 
            element={
              <ProtectedRoute>
                <Academy />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/connectus" 
            element={
              <ProtectedRoute>
                <ConnectUsPage />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/connectus/*" 
            element={
              <ProtectedRoute>
                <ConnectUsPage />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/academie" 
            element={<Navigate to="/academy" replace />} 
          />
          <Route 
            path="/demo" 
            element={<Demo />} 
          />
                              <Route path="/enroll/:courseId" element={<EnrollmentCheckout />} />
          <Route path="/payment-success" element={<PaymentSuccess />} />
          <Route 
            path="/student" 
            element={
              <ProtectedRoute>
                <StudentDashboard />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/student-dashboard" 
            element={
              <ProtectedRoute>
                <StudentDashboard />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/student/course/:courseId" 
            element={
              <ProtectedRoute>
                <StudentCourse />
              </ProtectedRoute>
            } 
          />
          <Route 
            path="/student/certificates" 
            element={
              <ProtectedRoute>
                <StudentCertificates />
              </ProtectedRoute>
            } 
          />
          <Route path="/verify-certificate/:certificateNumber?" element={<VerifyCertificate />} />
          <Route path="/certificate/:certificateNumber" element={<CertificateView />} />
          <Route path="/privacy-policy" element={<PrivacyPolicy />} />
          <Route path="/terms-of-service" element={<TermsOfService />} />
          <Route path="/cookies-policy" element={<CookiesPolicy />} />
          <Route path="/api-documentation" element={<ProtectedRoute><ApiDocumentation /></ProtectedRoute>} />
          <Route path="/legal-notice" element={<LegalNotice />} />
          <Route path="/shop-manager" element={<ProtectedRoute><ShopManager /></ProtectedRoute>} />
          <Route path="/affiliate" element={<ProtectedRoute><AffiliateSpace /></ProtectedRoute>} />
          <Route path="/complete-profile" element={<CompleteProfile />} />
          {/* Ancien menu « Mes Formations » : déplacé dans le tableau de bord fondateur, onglet Académie. */}
          <Route path="/courses-manager" element={<Navigate to="/founder-dashboard?tab=academie" replace />} />
          <Route path="/shop-builder" element={<ProtectedRoute><ShopBuilder /></ProtectedRoute>} />
          <Route path="/shop-editor/:id" element={<ProtectedRoute><ShopEditor /></ProtectedRoute>} />
          <Route path="/meta-ads/callback" element={<MetaAdsCallback />} />
          <Route path="/shop-preview/:id" element={<ProtectedRoute><ShopView /></ProtectedRoute>} />
          <Route path="/shop/:slug" element={<ShopView />} />
          <Route path="/shop-preview/:id/product" element={<ProtectedRoute><ProductView /></ProtectedRoute>} />
          <Route path="/shop/:slug/product" element={<ProductView /> } />
          {/* Clean shareable product URLs (e.g. /shop/ma-boutique/p/mon-produit) */}
          <Route path="/shop-preview/:id/p/:productSlug" element={<ProtectedRoute><ProductView /></ProtectedRoute>} />
          <Route path="/shop/:slug/p/:productSlug" element={<ProductView /> } />
          <Route path="/order-confirmed" element={<OrderConfirmed />} />
          <Route path="/telechargement" element={<DigitalDownload />} />
          <Route path="/telechargement/:token" element={<DigitalDownload />} />
          <Route path="/accept-shop-invite" element={<AcceptShopInvite />} />
          <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
          <Route path="/community" element={<ProtectedRoute><Community /></ProtectedRoute>} />
          <Route path="/delivery-signup" element={<ProtectedRoute><DeliverySignup /></ProtectedRoute>} />
          <Route path="/delivery-dashboard" element={<ProtectedRoute><DeliveryDashboard /></ProtectedRoute>} />
          
          {/* Ecomfy Delivery Module Routes */}
          <Route path="/delivery/register" element={<ProtectedRoute><DeliveryRegisterPage /></ProtectedRoute>} />
          <Route path="/delivery/status" element={<ProtectedRoute><DeliveryStatusPage /></ProtectedRoute>} />
          <Route path="/delivery/resubmit" element={<ProtectedRoute><DeliveryResubmissionPage /></ProtectedRoute>} />
          <Route path="/delivery/join" element={<ProtectedRoute><DeliveryJoinPage /></ProtectedRoute>} />
          <Route path="/delivery-admin" element={<ProtectedRoute><DeliveryAdminPage /></ProtectedRoute>} />
          <Route path="/delivery-admin/operations" element={<ProtectedRoute><DeliveryOperationsPage /></ProtectedRoute>} />
          <Route path="/delivery-admin/visits" element={<ProtectedRoute><DeliveryFieldVisitsPage /></ProtectedRoute>} />
          <Route path="/delivery-admin/fees" element={<ProtectedRoute><DeliveryAdminFeesPage /></ProtectedRoute>} />
          <Route path="/delivery-admin/finance" element={<ProtectedRoute><DeliveryAdminFinancePage /></ProtectedRoute>} />
          <Route path="/delivery/fees" element={<ProtectedRoute><DeliveryFeesPage /></ProtectedRoute>} />
          <Route path="/delivery/premium" element={<ProtectedRoute><DeliveryPremiumPage /></ProtectedRoute>} />
          <Route path="/delivery-agent" element={<ProtectedRoute><DeliveryAgentPage /></ProtectedRoute>} />
          <Route path="/delivery/directory" element={<ProtectedRoute><DeliveryDirectoryPage /></ProtectedRoute>} />
          <Route path="/delivery/partner-dashboard" element={<ProtectedRoute><DeliveryPartnerDashboard /></ProtectedRoute>} />

          <Route path="/delivery/driver" element={<ProtectedRoute><DriverApp /></ProtectedRoute>}>
            <Route index element={<DriverHome />} />
            <Route path="scanner" element={<DriverScanner />} />
            <Route path="mission/:deliveryId" element={<DriverMission />} />
          </Route>
          <Route path="/docs" element={<Documentation />} />
          <Route path="/documentation" element={<Documentation />} />
          <Route path="/dashboard/billing" element={<Navigate to="/shop-manager" replace />} />
          <Route path="/billing" element={<Navigate to="/shop-manager" replace />} />
          <Route path="/health" element={<Health />} />
          <Route path="/healthz" element={<Health />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </div>
  );
};

const PUBLIC_PAGES = ["/", "/auth", "/reset-password", "/privacy-policy", "/terms-of-service", "/cookies-policy", "/api-documentation", "/developers/ecomfy-pay", "/docs", "/documentation", "/legal-notice", "/unsubscribe", "/accept-shop-invite", "/payment-success", "/visuels-publicitaires", "/videos-publicitaires", "/boutiques-ecommerce", "/demo", "/tutorial", "/health", "/healthz"];

// Prefetch heavy authenticated chunks during idle time so the first
// in-dashboard navigation is instant. No-op on slow connections / save-data.
const IdlePrefetcher = () => {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const conn = (navigator as any).connection;
    if (conn?.saveData) return;
    if (conn?.effectiveType && /^(2g|slow-2g)$/.test(conn.effectiveType)) return;
    // Don't prefetch the authenticated dashboard chunks on public e-commerce
    // landings — that traffic typically comes from ads and must stay light.
    const p = window.location.pathname;
    const onShop =
      p.startsWith("/shop/") ||
      p.startsWith("/shop-preview/") ||
      p.startsWith("/order-confirmed") ||
      p.startsWith("/telechargement") ||
      isCustomShopHost;
    if (onShop) return;

    const run = () => {
      import("./pages/Studio");
      import("./pages/Library");
      import("./pages/ShopManager");
      import("./components/ProtectedRoute");
    };
    const ric = (window as any).requestIdleCallback as
      | ((cb: () => void, opts?: { timeout: number }) => number)
      | undefined;
    if (ric) ric(run, { timeout: 3000 });
    else setTimeout(run, 2000);
  }, []);
  return null;
};

const AppWithSidebar = () => {
  const location = useLocation();
    const isShopView = location.pathname.startsWith("/shop/") || location.pathname.startsWith("/shop-preview/") || (isCustomShopHost && location.pathname === "/");
  const isOrderConfirmed = location.pathname.startsWith("/order-confirmed") || location.pathname.startsWith("/telechargement");
  const isPublicPage = PUBLIC_PAGES.includes(location.pathname) || isOrderConfirmed;
  
  const isShopManagement = location.pathname.startsWith("/shop-manager") || 
                           location.pathname.startsWith("/shop-editor") || 
                           location.pathname.startsWith("/shop-builder");
  const isDriverApp = location.pathname.startsWith("/delivery/driver");
  const isConnectUs = location.pathname.startsWith("/connectus");
  const isPayCheckout = location.pathname.startsWith("/pay/");
  const isCompleteProfile = location.pathname === "/complete-profile";
  // Le certificat est un document autonome (imprimable, consulté aussi par des tiers) : pas de barre latérale
  const isCertificate = location.pathname.startsWith("/certificate/");

  // Showcase/shop/public pages, complete-profile and ConnectUs dedicated layout: no sidebar at all
  if (isShopView || isPublicPage || isShopManagement || isDriverApp || isConnectUs || isPayCheckout || isCompleteProfile || isCertificate) {
    return (
      <main className="w-full">
        <AppContent />
      </main>
    );
  }

  // Authenticated dashboard pages: with sidebar
  return (
    <SidebarProvider defaultOpen={true}>
      <div className="flex min-h-screen w-full">
        <AppSidebar />
        <main className="flex-1 min-w-0">
          <AppContent />
        </main>
      </div>
    </SidebarProvider>
  );
};

const AuthCallbackHandler = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();

  useEffect(() => {
    const processCallback = async () => {
      // Retour OAuth Meta : ?code= / ?error= appartiennent à MetaAdsCallback, pas à Supabase Auth.
      if (location.pathname.startsWith("/meta-ads/")) return;
      const search = window.location.search;
      const hash = window.location.hash;
      const searchParams = new URLSearchParams(search);
      const hashParams = new URLSearchParams(hash.replace(/^#/, "?"));

      const code = searchParams.get("code");
      const type = searchParams.get("type") || hashParams.get("type");
      const error = searchParams.get("error") || hashParams.get("error");
      const errorDescription = searchParams.get("error_description") || hashParams.get("error_description");
      const isConfirmedFlag = searchParams.get("confirmed") === "true";
      const hasAccessToken = hashParams.has("access_token") || searchParams.has("access_token");

      if (error) {
        console.error("Erreur de callback auth:", error, errorDescription);
        if (errorDescription?.includes("expired") || errorDescription?.includes("invalid")) {
          toast({
            title: "Lien expiré ou invalide",
            description: "Votre lien de confirmation a expiré. Veuillez vous connecter pour recevoir un nouveau lien.",
            variant: "destructive",
          });
        }
        navigate("/auth", { replace: true });
        return;
      }

      if (type === "recovery" || hash.includes("type=recovery")) {
        if (location.pathname !== "/reset-password") {
          navigate(`/reset-password${search}${hash}`, { replace: true });
        }
        return;
      }

      // Échange du code PKCE Supabase (?code=...)
      if (code) {
        try {
          const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          if (!exchangeError && data?.session) {
            window.history.replaceState(null, "", "/dashboard");
            toast({
              title: "🎉 Email confirmé avec succès !",
              description: "Bienvenue sur Ecomfy ! Votre compte est activé, vous pouvez créer votre boutique immédiatement.",
            });
            navigate("/dashboard", { replace: true });
            return;
          }
        } catch (err) {
          console.error("Erreur échange de code PKCE:", err);
        }
      }

      // Confirmation via jeton hash (#access_token=...) ou type=signup/confirmed=true
      if (hasAccessToken || type === "signup" || isConfirmedFlag) {
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          if (location.pathname === "/" || location.pathname === "/auth") {
            window.history.replaceState(null, "", "/dashboard");
            toast({
              title: "🎉 Email confirmé avec succès !",
              description: "Bienvenue sur Ecomfy ! Votre compte est activé, vous pouvez créer votre boutique immédiatement.",
            });
            navigate("/dashboard", { replace: true });
          }
        }
      }
    };

    void processCallback();
  }, [location.pathname, navigate, toast]);

  return null;
};

const AffiliateReferralSync = () => {
  useAffiliateReferralSync();
  return null;
};

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      {/* Thème clair imposé : le mode sombre n'est pas terminé (menu, titres et cartes illisibles). */}
      <ThemeProvider attribute="class" defaultTheme="light" forcedTheme="light">
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <AuthCallbackHandler />
            <AffiliateReferralSync />
            <IdlePrefetcher />
            <AppWithSidebar />
          </BrowserRouter>
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
