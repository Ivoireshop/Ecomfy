import { useState, useEffect, useRef } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { activateShopManually, recordManualCommissionPayment, SHOP_ACTIVATION_FEE_FCFA } from "@/lib/founderBilling";
import { 
  Loader2, 
  Users, 
  Ticket, 
  TrendingUp, 
  DollarSign, 
  Calendar,
  CheckCircle2,
  XCircle,
  Store,
  GraduationCap,
  Globe,
  Bug,
  Search,
  RefreshCw,
  Sparkles,
  ShieldCheck,
  Zap,
  CreditCard,
  Building2,
  ExternalLink,
  MessageSquare,
  BarChart3,
  Crown,
  AlertTriangle,
  Coins,
  Megaphone
} from "lucide-react";
import PromoCodeManager from "./PromoCodeManager";
import { FounderManager } from "@/components/founder/FounderManager";
import { FounderAffiliateAdmin } from "@/components/founder/FounderAffiliateAdmin";
import { FounderWithdrawalsPanel } from "@/components/founder/FounderWithdrawalsPanel";
import { FounderAnnouncementsPanel } from "@/components/founder/FounderAnnouncementsPanel";
import { FounderCurrenciesPanel } from "@/components/founder/FounderCurrenciesPanel";
import { FounderAcademyPanel } from "@/components/founder/FounderAcademyPanel";
import { Session } from "@supabase/supabase-js";
import { ListPagination } from "@/components/ListPagination";
import { useDebounced, usePagedList } from "@/hooks/usePagedList";
import { fetchFounderFeedback, fetchFounderShops, fetchFounderUsers, findShopByIdOrSlug, type ShopItem } from "@/lib/founderLists";
import { FinancialMetricsService, FinancialMetrics, TimeRangeFilter, TransactionDetail } from "@/services/financialMetricsService";
import { RevenueAuditModal } from "@/components/founder/RevenueAuditModal";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";


interface RecentPayment {
  id: string;
  amount: number;
  status: string;
  payment_method: string;
  created_at: string;
  user_email: string;
  description?: string;
}




interface CourseItem {
  id: string;
  title: string;
  category: string | null;
  price: number | null;
  currency: string | null;
  is_published: boolean | null;
  created_at: string;
  user_id: string | null;
  owner_email?: string;
}

interface ShowcaseItem {
  id: string;
  business_name: string;
  subdomain: string | null;
  custom_domain: string | null;
  whatsapp_number: string | null;
  phone_number: string | null;
  is_published: boolean | null;
  created_at: string;
  user_id: string;
  owner_email?: string;
}

interface ChartDataPoint {
  date: string;
  value: number;
  label?: string;
}

interface PaymentMethodData {
  name: string;
  value: number;
  color: string;
}

const FounderDashboard = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Nombre réel d'images + vidéos générées ; null tant qu'il n'est pas lu (on n'affiche pas « 0 » à la place).
  const [aiGenerationsCount, setAiGenerationsCount] = useState<number | null>(null);
  // Vrai si les chiffres financiers n'ont pas pu être lus : les cartes affichent « — », jamais des zéros.
  const [metricsError, setMetricsError] = useState(false);
  // Les écouteurs temps réel appellent toujours la version courante du rechargement (pas celle du premier rendu,
  // qui aurait remis la période sur « Depuis le lancement »).
  const reloadRef = useRef<() => void>(() => {});
  const [promoCodeCount, setPromoCodeCount] = useState<number | null>(null);
  const [recentPayments, setRecentPayments] = useState<RecentPayment[]>([]);
  const [revenueChartData, setRevenueChartData] = useState<ChartDataPoint[]>([]);
  const [signupsChartData, setSignupsChartData] = useState<ChartDataPoint[]>([]);
  const [paymentMethodsData, setPaymentMethodsData] = useState<PaymentMethodData[]>([]);
  const [timeRange, setTimeRange] = useState<"7d" | "30d" | "90d">("30d");
  const [periodFilter, setPeriodFilter] = useState<TimeRangeFilter>("all");
  const [financialMetrics, setFinancialMetrics] = useState<FinancialMetrics | null>(null);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [auditModalTab, setAuditModalTab] = useState<"revenue" | "mrr" | "shops" | "clients">("revenue");
  const [auditModalFilter, setAuditModalFilter] = useState("");
  const [allCourses, setAllCourses] = useState<CourseItem[]>([]);
  const [allShowcases, setAllShowcases] = useState<ShowcaseItem[]>([]);

  // Search & Filter state
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [shopSearchQuery, setShopSearchQuery] = useState("");

  // Listes paginées par le serveur ; lues une fois le rôle vérifié (fin de `isLoading`).
  const users = usePagedList({ fetchPage: fetchFounderUsers, search: userSearchQuery, enabled: !isLoading && !!session });
  const shops = usePagedList({ fetchPage: fetchFounderShops, search: shopSearchQuery, enabled: !isLoading && !!session });

  const feedback = usePagedList({ fetchPage: fetchFounderFeedback, enabled: !isLoading && !!session });

  // Manual Shop Activation Modal State
  const [isManualPaymentModalOpen, setIsManualPaymentModalOpen] = useState(false);
  const [manualShopInput, setManualShopInput] = useState("");
  // Montant saisi, en texte. Jamais de montant « par défaut » arbitraire : 1 300 pour une activation (tarif réel),
  // le solde de commission dû de la boutique pour un règlement, sinon vide (le fondateur doit le saisir).
  const [manualAmount, setManualAmount] = useState("");
  const [manualAmountTouched, setManualAmountTouched] = useState(false);
  const [manualPaymentType, setManualPaymentType] = useState<"commission_payment" | "shop_activation">("commission_payment");
  const [manualMethod, setManualMethod] = useState("wave_direct");
  const [manualNotes, setManualNotes] = useState("");
  const [isSubmittingManualPay, setIsSubmittingManualPay] = useState(false);

  // Boutique désignée par l'ID ou le slug saisi (correspondance exacte seulement, pas de devinette sur le nom).
  const [manualShop, setManualShop] = useState<ShopItem | null>(null);
  const manualQuery = useDebounced(manualShopInput.trim().toLowerCase(), 300);
  useEffect(() => {
    let cancelled = false;
    setManualShop((current) =>
      current && (current.id.toLowerCase() === manualQuery || (current.slug || "").toLowerCase() === manualQuery) ? current : null);
    if (!isManualPaymentModalOpen || !manualQuery) return;
    findShopByIdOrSlug(manualQuery).then(
      (found) => { if (!cancelled) setManualShop(found); },
      (error) => console.error("Error finding shop:", error),
    );
    return () => { cancelled = true; };
  }, [isManualPaymentModalOpen, manualQuery]);
  const manualBalanceDue = manualShop && Number(manualShop.commission_balance_due) > 0
    ? Math.round(Number(manualShop.commission_balance_due))
    : null;

  const suggestedManualAmount = (type: "commission_payment" | "shop_activation"): string =>
    type === "shop_activation"
      ? String(SHOP_ACTIVATION_FEE_FCFA)
      : manualBalanceDue !== null ? String(manualBalanceDue) : "";

  // Tant que le fondateur n'a pas saisi de montant, on suit le type de règlement et la boutique désignée.
  useEffect(() => {
    if (!isManualPaymentModalOpen || manualAmountTouched) return;
    setManualAmount(suggestedManualAmount(manualPaymentType));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManualPaymentModalOpen, manualAmountTouched, manualPaymentType, manualShop?.id, manualBalanceDue]);

  const openManualPayment = (shop?: ShopItem) => {
    setManualShopInput(shop?.id ?? "");
    setManualShop(shop ?? null);
    // Une boutique non activée a d'abord besoin de ses frais d'activation ; sinon c'est un règlement de commission.
    setManualPaymentType(shop && !shop.is_activated ? "shop_activation" : "commission_payment");
    setManualAmountTouched(false);
    setManualAmount("");
    setIsManualPaymentModalOpen(true);
  };

  const handleExecuteManualPayment = async () => {
    const query = manualShopInput.trim();
    if (!query) {
      toast({ title: "Champ requis", description: "Saisissez l'ID, le slug ou le nom de la boutique.", variant: "destructive" });
      return;
    }
    const amountNum = Number(manualAmount.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      toast({ title: "Montant requis", description: "Saisissez le montant réellement encaissé, en FCFA.", variant: "destructive" });
      return;
    }

    setIsSubmittingManualPay(true);
    try {
      let targetShop: { id: string; business_name: string; user_id: string } | null = null;
      
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(query);
      if (isUuid) {
        const { data } = await supabase.from("shops").select("id, business_name, user_id").eq("id", query).maybeSingle();
        targetShop = data;
      }

      if (!targetShop) {
        const { data } = await supabase
          .from("shops")
          .select("id, business_name, user_id")
          .or(`slug.eq.${query},business_name.ilike.%${query}%`)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        targetShop = data;
      }

      if (!targetShop) {
        toast({ title: "Boutique introuvable", description: `Aucune boutique trouvée pour "${query}". Vérifiez l'ID ou le nom.`, variant: "destructive" });
        setIsSubmittingManualPay(false);
        return;
      }

      const ref = `MANUAL-${manualMethod.toUpperCase()}-${Date.now()}`;

      if (manualPaymentType === "shop_activation") {
        await activateShopManually({
          shopId: targetShop.id,
          amount: amountNum,
          paymentMethod: manualMethod,
        });
      } else {
        await recordManualCommissionPayment({
          shopId: targetShop.id,
          amount: amountNum,
          transactionReference: ref,
          paymentMethod: manualMethod,
          notes: manualNotes || `Règlement manuel encaisse via ${manualMethod}`,
        });
      }

      toast({
        title: "Paiement enregistré",
        description: manualPaymentType === "shop_activation"
          ? `Les frais d'activation de ${amountNum.toLocaleString("fr-FR")} FCFA pour "${targetShop.business_name}" ont été enregistrés.`
          : `Le règlement de ${amountNum.toLocaleString("fr-FR")} FCFA pour "${targetShop.business_name}" a été enregistré. La boutique est rouverte seulement si son solde dû est entièrement réglé.`,
      });

      setIsManualPaymentModalOpen(false);
      setManualShopInput("");
      setManualNotes("");
      setManualAmount("");
      setManualAmountTouched(false);
      loadDashboardData();
    } catch (err: any) {
      console.error("Manual payment execution failed:", err);
      toast({ title: "Erreur de validation", description: err?.message || "Impossible de réactiver la boutique.", variant: "destructive" });
    } finally {
      setIsSubmittingManualPay(false);
    }
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (!session) {
        navigate("/auth");
      } else {
        checkFounderRole(session.user.id);
      }
    });

    const { data: { subscription: authSubscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
        if (!session) {
          navigate("/auth");
        }
      }
    );

    return () => authSubscription.unsubscribe();
  }, [navigate]);

  // Realtime updates pour abonnements et paiements en direct
  useEffect(() => {
    if (!session) return;

    const subscriptionsChannel = supabase
      .channel('subscriptions-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'subscriptions' },
        () => { reloadRef.current(); }
      )
      .subscribe();

    const paymentsChannel = supabase
      .channel('payments-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payments' },
        () => { reloadRef.current(); }
      )
      .subscribe();

    const commissionChannel = supabase
      .channel('commission-payments-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'commission_payments' },
        () => { reloadRef.current(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(subscriptionsChannel);
      supabase.removeChannel(paymentsChannel);
      supabase.removeChannel(commissionChannel);
    };
  }, [session]);

  // Seul le rôle enregistré en base ouvre cette page. Aucun e-mail ne donne d'accès : un raccourci du type
  // « l'adresse contient … » est contournable par n'importe qui qui crée un compte avec une adresse approchante.
  // En cas d'échec de la vérification, l'accès reste fermé.
  const checkFounderRole = async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId)
        // @ts-ignore
        .in("role", ["founder", "co_founder", "shareholder", "admin"]);

      if (error) throw error;

      if (!data || data.length === 0) {
        toast({
          title: "Accès réservé aux Fondateurs",
          description: "Seuls les membres fondateurs d'Ecomfy peuvent consulter ce tableau de bord.",
          variant: "destructive",
        });
        navigate("/");
        return;
      }

      loadDashboardData();
    } catch (error) {
      console.error("Error checking founder role:", error);
      toast({
        title: "Vérification impossible",
        description: "Votre rôle n'a pas pu être vérifié. Réessayez dans un instant.",
        variant: "destructive",
      });
      navigate("/");
    }
  };

  const loadDashboardData = async () => {
    setIsRefreshing(true);
    // Rechargement explicite : on relit la base au lieu de réutiliser la lecture mise en cache.
    FinancialMetricsService.invalidate();
    users.reload();
    shops.reload();
    feedback.reload();
    try {
      await Promise.all([
        loadAiGenerationsCount(),
        loadPromoStats(),
        loadRevenueStats(),
        loadRecentPayments(),
        loadChartData(),
        loadAllCourses(),
        loadAllShowcases(),
      ]);
    } catch (error) {
      console.error("Error loading dashboard data:", error);
      toast({
        title: "Erreur de chargement",
        description: "Impossible de charger l'ensemble des données du tableau de bord",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  reloadRef.current = loadDashboardData;

  const attachOwnerEmails = async <T extends { user_id: string | null }>(items: T[]): Promise<(T & { owner_email?: string })[]> => {
    const ids = Array.from(new Set(items.map(i => i.user_id).filter(Boolean))) as string[];
    if (ids.length === 0) return items;
    const { data: profs } = await supabase.from("profiles").select("id, email").in("id", ids);
    const map = new Map((profs || []).map(p => [p.id, p.email]));
    return items.map(i => ({ ...i, owner_email: i.user_id ? map.get(i.user_id) || undefined : undefined }));
  };

  const loadAllCourses = async () => {
    try {
      const { data, error } = await supabase
        .from("courses")
        .select("id, title, category, price, currency, is_published, created_at, user_id")
        .order("created_at", { ascending: false });
      if (error) throw error;
      const enriched = await attachOwnerEmails((data || []) as any);
      setAllCourses(enriched as CourseItem[]);
    } catch (e) { console.error("Error loading courses:", e); }
  };

  const loadAllShowcases = async () => {
    try {
      const { data, error } = await supabase
        .from("showcase_sites")
        .select("id, business_name, subdomain, custom_domain, whatsapp_number, phone_number, is_published, created_at, user_id")
        .order("created_at", { ascending: false });
      if (error) throw error;
      const enriched = await attachOwnerEmails((data || []) as any);
      setAllShowcases(enriched as ShowcaseItem[]);
    } catch (e) { console.error("Error loading showcases:", e); }
  };

  // Nombre réel de générations IA = images + vidéos enregistrées. Aucune estimation de repli : si la lecture échoue,
  // on affiche « — ».
  const loadAiGenerationsCount = async () => {
    try {
      const [images, videos] = await Promise.all([
        supabase.from("generated_images" as any).select("*", { count: "exact", head: true }),
        supabase.from("generated_videos" as any).select("*", { count: "exact", head: true }),
      ]);
      if (images.error || videos.error || images.count === null || videos.count === null) {
        throw images.error || videos.error || new Error("Comptage indisponible");
      }
      setAiGenerationsCount(images.count + videos.count);
    } catch (error) {
      console.error("Error loading AI generations count:", error);
      setAiGenerationsCount(null);
    }
  };

  // Nombre de codes d'abonnement Ecomfy (ceux que liste l'onglet).
  const loadPromoStats = async () => {
    const { count, error } = await supabase
      .from("promo_codes")
      .select("id", { count: "exact", head: true })
      .is("shop_id", null);
    if (error) console.error("Error loading promo stats:", error);
    setPromoCodeCount(error ? null : count ?? 0);
  };

  const loadRevenueStats = async () => {
    try {
      const metrics = await FinancialMetricsService.fetchFinancialMetrics(periodFilter);
      setFinancialMetrics(metrics);
      setMetricsError(false);
    } catch (error) {
      console.error("Error loading revenue stats:", error);
      // On ne garde pas d'anciens chiffres à côté d'une erreur : les cartes passent sur « — ».
      setFinancialMetrics(null);
      setMetricsError(true);
    }
  };

  const loadRecentPayments = async () => {
    try {
      const metrics = await FinancialMetricsService.fetchFinancialMetrics("all");
      const recents: RecentPayment[] = (metrics?.validatedTransactions || []).slice(0, 10).map(tx => ({
        id: tx.id,
        amount: tx.amount,
        status: tx.status,
        payment_method: tx.payment_method,
        created_at: tx.created_at,
        user_id: tx.user_id,
        user_email: tx.user_email || "Compte inconnu",
        description: tx.description
      }));
      setRecentPayments(recents);
    } catch (error) {
      console.error("Error loading recent payments:", error);
    }
  };

  const loadChartData = async () => {
    try {
      const points = await FinancialMetricsService.fetchChartData(timeRange as TimeRangeFilter);
      
      const revData: ChartDataPoint[] = (points || []).map(p => ({
        date: p.date,
        value: p.revenue || 0
      }));

      const signupsData: ChartDataPoint[] = (points || []).map(p => ({
        date: p.date,
        value: p.signups || 0
      }));

      setRevenueChartData(revData);
      setSignupsChartData(signupsData);

      const metrics = await FinancialMetricsService.fetchFinancialMetrics(timeRange as TimeRangeFilter);
      const methodCounts = new Map<string, number>();
      (metrics?.validatedTransactions || []).forEach(tx => {
        methodCounts.set(tx.payment_method, (methodCounts.get(tx.payment_method) || 0) + 1);
      });

      if (methodCounts.size > 0) {
        const colors = ["#0E7C66", "#3B82F6", "#8B5CF6", "#F59E0B", "#EC4899"];
        const methodData: PaymentMethodData[] = Array.from(methodCounts.entries()).map(([name, value], i) => ({
          name,
          value,
          color: colors[i % colors.length]
        }));
        setPaymentMethodsData(methodData);
      } else {
        setPaymentMethodsData([]);
      }
    } catch (error) {
      console.error("Error loading chart data:", error);
    }
  };

  const handleChangeFeedbackStatus = async (feedbackId: string, newStatus: string) => {
    try {
      const { error } = await supabase
        .from("feedback")
        .update({ status: newStatus })
        .eq("id", feedbackId);

      if (error) throw error;

      toast({
        title: "Statut mis à jour",
        description: `L'avis client est maintenant marqué comme '${newStatus}'`,
      });

      feedback.reload();
    } catch (error) {
      console.error("Error updating feedback status:", error);
      toast({
        title: "Erreur",
        description: "Impossible de modifier le statut de l'avis",
        variant: "destructive",
      });
    }
  };

  useEffect(() => {
    if (!isLoading && session) {
      loadChartData();
    }
  }, [timeRange]);

  // La période du haut pilote les cartes ; le graphique a ses propres onglets (7 / 30 / 90 jours).
  useEffect(() => {
    if (!isLoading && session) {
      loadRevenueStats();
    }
  }, [periodFilter]);

  // Une donnée absente (erreur de lecture) s'affiche « — », jamais « 0 ».
  const fm = financialMetrics;
  const show = (value: number | null | undefined) =>
    value === null || value === undefined ? "—" : value.toLocaleString("fr-FR");

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center space-y-4">
        <Loader2 className="h-10 w-10 animate-spin text-[#0E7C66]" />
        <p className="text-sm font-semibold text-slate-400 font-inter animate-pulse">
          Chargement sécurisé du Tableau de Bord Fondateurs...
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100 p-4 md:p-8 font-inter [color-scheme:dark] selection:bg-[#0E7C66] selection:text-white">
      <div className="max-w-7xl mx-auto space-y-8">

        {/* Top Header Bar */}
        <div className="flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-4 p-6 rounded-3xl bg-slate-900/80 border border-slate-800 backdrop-blur-xl shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 w-96 h-96 bg-[#0E7C66]/10 rounded-full blur-3xl pointer-events-none" />
          
          <div className="space-y-1 z-10">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-[#0E7C66]/20 text-emerald-400 border border-[#0E7C66]/40 text-xs font-bold px-3 py-1 rounded-full gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" />
                Source de Vérité Financière • Ecomfy SaaS
              </Badge>
              <Badge variant="outline" className="border-emerald-500/30 text-emerald-300 text-[10px] font-mono">
                100% Transactions Réelles Validées
              </Badge>
            </div>
            <h1 className="text-2xl md:text-4xl font-space font-extrabold text-white tracking-tight">
              Console de Pilotage Financier & Fondateur
            </h1>
            <p className="text-xs md:text-sm text-slate-400">
              Métriques calculées dynamiquement à partir des encaissements et abonnements validés en base de données.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 z-10 shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400 font-semibold">Période:</span>
              <Select value={periodFilter} onValueChange={(val) => setPeriodFilter(val as TimeRangeFilter)}>
                <SelectTrigger className="w-44 h-9 bg-slate-950 border-slate-800 text-xs font-bold text-white rounded-full">
                  <SelectValue placeholder="Sélectionner période" />
                </SelectTrigger>
                <SelectContent className="bg-slate-900 border-slate-800 text-white text-xs">
                  <SelectItem value="today">Aujourd'hui</SelectItem>
                  <SelectItem value="7d">7 derniers jours</SelectItem>
                  <SelectItem value="30d">30 derniers jours</SelectItem>
                  <SelectItem value="this_month">Ce mois</SelectItem>
                  <SelectItem value="last_month">Mois précédent</SelectItem>
                  <SelectItem value="90d">3 derniers mois</SelectItem>
                  <SelectItem value="12m">12 derniers mois</SelectItem>
                  <SelectItem value="all">Depuis le lancement</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <Button
              size="sm"
              onClick={() => openManualPayment()}
              className="rounded-full bg-gradient-to-r from-[#0E7C66] to-emerald-500 hover:from-emerald-600 hover:to-teal-600 text-white text-xs font-bold gap-2 shadow-lg cursor-pointer shrink-0"
            >
              <Zap className="h-3.5 w-3.5 text-amber-300" />
              <span>Activer par ID Boutique</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => { setAuditModalTab("revenue"); setIsAuditModalOpen(true); }}
              className="rounded-full border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-xs font-bold gap-2 shadow-lg cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Audit Détail Transactions</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={loadDashboardData}
              disabled={isRefreshing}
              className="rounded-full border-slate-700 bg-slate-800/80 hover:bg-slate-800 text-slate-200 text-xs font-bold gap-2"
            >
              <RefreshCw className={`h-4 w-4 text-emerald-400 ${isRefreshing ? "animate-spin" : ""}`} />
              <span>Actualiser</span>
            </Button>
          </div>
        </div>

        {metricsError && (
          <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Impossible de lire les données financières.</p>
              <p className="text-red-300/90">Les indicateurs sont masqués plutôt que d'afficher des zéros. Cliquez sur « Actualiser » ou réessayez dans un instant.</p>
            </div>
          </div>
        )}
        {fm && fm.excludedPaymentsCount > 0 && (
          <div role="status" className="flex items-start gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
            <p>
              {fm.excludedPaymentsCount} paiement(s) validé(s) de la période ne sont pas comptés dans les revenus : devise sans parité fixe avec le FCFA, ou date absente. Aucun taux de change n'est deviné.
            </p>
          </div>
        )}

        {/* 6 Key Financial Metrics Cards Grid (Specification Section 16 Structure) */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          
          {/* Card 1: Revenus Cumulés Réels */}
          <Card 
            onClick={() => { setAuditModalTab("revenue"); setIsAuditModalOpen(true); }}
            className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 relative overflow-hidden shadow-xl hover:border-emerald-500/50 transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Revenus encaissés</span>
              <div className="h-10 w-10 rounded-2xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center font-bold">
                <TrendingUp className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-4 space-y-1">
              <div className="text-3xl font-space font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-teal-300 to-amber-300">
                {show(fm?.cumulativeRevenue)} <span className="text-lg text-emerald-400">FCFA</span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                <span>{show(fm?.completedPaymentsCount)} paiements validés sur la période</span>
                <span className="text-emerald-400 font-semibold group-hover:underline whitespace-nowrap pl-2">Voir l'audit ➔</span>
              </div>
            </div>
          </Card>

          {/* Card 2: MRR (Revenus Mensuels Récurrents) */}
          <Card 
            onClick={() => { setAuditModalTab("mrr"); setIsAuditModalOpen(true); }}
            className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 relative overflow-hidden shadow-xl hover:border-blue-500/50 transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">MRR (Abonnements Récurrents)</span>
              <div className="h-10 w-10 rounded-2xl bg-blue-500/10 text-blue-400 flex items-center justify-center font-bold">
                <DollarSign className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-4 space-y-1">
              <div className="text-3xl font-space font-extrabold text-white">
                {show(fm?.mrr)} <span className="text-lg text-blue-400">FCFA</span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                {fm && fm.unpricedSubscriptionsCount > 0 ? (
                  <span className="text-amber-300">
                    + {fm.unpricedSubscriptionsCount} abonnement(s) sans tarif connu, non valorisé(s)
                  </span>
                ) : (
                  <span>Abonnements en cours, au tarif actuel des plans</span>
                )}
                <span className="text-blue-400 font-semibold group-hover:underline whitespace-nowrap pl-2">Voir l'audit MRR ➔</span>
              </div>
            </div>
          </Card>

          {/* Card 3: Boutiques Activées (Paiement 1 300 FCFA) */}
          <Card 
            onClick={() => { setAuditModalTab("shops"); setIsAuditModalOpen(true); }}
            className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 relative overflow-hidden shadow-xl hover:border-amber-500/50 transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Boutiques Activées</span>
              <div className="h-10 w-10 rounded-2xl bg-amber-500/10 text-amber-400 flex items-center justify-center font-bold">
                <Store className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-4 space-y-1">
              <div className="text-3xl font-space font-extrabold text-white">
                {show(fm?.activatedStoresCount)}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                <span>Total depuis le lancement</span>
                <span className="text-amber-400 font-semibold group-hover:underline whitespace-nowrap pl-2">Voir boutiques ➔</span>
              </div>
            </div>
          </Card>

          {/* Card 4: Clients Payants */}
          <Card 
            onClick={() => { setAuditModalTab("clients"); setIsAuditModalOpen(true); }}
            className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 relative overflow-hidden shadow-xl hover:border-purple-500/50 transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Clients Payants</span>
              <div className="h-10 w-10 rounded-2xl bg-purple-500/10 text-purple-400 flex items-center justify-center font-bold">
                <CreditCard className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-4 space-y-1">
              <div className="text-3xl font-space font-extrabold text-white">
                {show(fm?.payingUsersCount)}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                <span>Au moins 1 paiement sur la période</span>
                <span className="text-purple-400 font-semibold group-hover:underline whitespace-nowrap pl-2">Voir clients ➔</span>
              </div>
            </div>
          </Card>

          {/* Card 5: Abonnements Actifs */}
          <Card 
            onClick={() => { setAuditModalTab("mrr"); setIsAuditModalOpen(true); }}
            className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 relative overflow-hidden shadow-xl hover:border-teal-500/50 transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Abonnements Actifs</span>
              <div className="h-10 w-10 rounded-2xl bg-teal-500/10 text-teal-400 flex items-center justify-center font-bold">
                <Zap className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-4 space-y-1">
              <div className="text-3xl font-space font-extrabold text-white">
                {show(fm?.activeSubscriptionsCount)}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                <span>Propriétaires abonnés en cours de validité</span>
                <span className="text-teal-400 font-semibold group-hover:underline whitespace-nowrap pl-2">Voir abonnés ➔</span>
              </div>
            </div>
          </Card>

          {/* Card 6: Inscrits & Générations IA */}
          <Card className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 relative overflow-hidden shadow-xl hover:border-slate-700 transition-all">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Inscrits & Générations IA</span>
              <div className="h-10 w-10 rounded-2xl bg-blue-500/10 text-blue-400 flex items-center justify-center font-bold">
                <Users className="h-5 w-5" />
              </div>
            </div>
            <div className="mt-4 space-y-1">
              <div className="text-3xl font-space font-extrabold text-white">
                {show(fm?.totalUsersCount)}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                <span>Comptes enregistrés</span>
                <span className="text-blue-400 font-semibold">{show(aiGenerationsCount)} générations IA</span>
              </div>
            </div>
          </Card>

        </div>

        {/* Real Performance Analytics Section */}
        <Card className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 shadow-2xl backdrop-blur-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h3 className="text-lg font-space font-bold text-white flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-[#0E7C66]" />
                <span>Courbes de Performance Réelle</span>
              </h3>
              <p className="text-xs text-slate-400">
                Données calculées à partir des dates réelles de transactions et d'inscriptions.
              </p>
            </div>

            <Tabs value={timeRange} onValueChange={(v) => setTimeRange(v as "7d" | "30d" | "90d")}>
              <TabsList className="text-slate-300 bg-slate-950 border border-slate-800 p-1 rounded-full">
                <TabsTrigger value="7d" className="rounded-full text-xs font-bold data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">7 jours</TabsTrigger>
                <TabsTrigger value="30d" className="rounded-full text-xs font-bold data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">30 jours</TabsTrigger>
                <TabsTrigger value="90d" className="rounded-full text-xs font-bold data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">90 jours</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <Tabs defaultValue="revenue" className="w-full">
            <TabsList className="bg-slate-950 border border-slate-800 rounded-2xl p-1 grid grid-cols-3 max-w-md">
              <TabsTrigger value="revenue" className="rounded-xl text-xs font-bold data-[state=active]:bg-slate-800 data-[state=active]:text-white text-slate-300">Revenus (FCFA)</TabsTrigger>
              <TabsTrigger value="signups" className="rounded-xl text-xs font-bold data-[state=active]:bg-slate-800 data-[state=active]:text-white text-slate-300">Inscriptions</TabsTrigger>
              <TabsTrigger value="methods" className="rounded-xl text-xs font-bold data-[state=active]:bg-slate-800 data-[state=active]:text-white text-slate-300">Paiements</TabsTrigger>
            </TabsList>

            <TabsContent value="revenue" className="mt-6">
              <div className="h-[320px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={revenueChartData}>
                    <defs>
                      <linearGradient id="revenueGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0E7C66" stopOpacity={0.4}/>
                        <stop offset="95%" stopColor="#0E7C66" stopOpacity={0.0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="date" stroke="#64748b" tick={{ fontSize: 11 }} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 11 }} tickFormatter={(val) => `${(Number(val) || 0).toLocaleString()}`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "1rem", color: "#fff" }}
                      formatter={(val: any) => [`${(Number(val) || 0).toLocaleString()} FCFA`, "Revenus"]}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="value" 
                      stroke="#0E7C66" 
                      strokeWidth={3} 
                      fillOpacity={1} 
                      fill="url(#revenueGrad)" 
                      dot={{ r: 4, fill: "#0E7C66", stroke: "#ffffff", strokeWidth: 1.5 }}
                      activeDot={{ r: 7, fill: "#0E7C66", stroke: "#ffffff", strokeWidth: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </TabsContent>

            <TabsContent value="signups" className="mt-6">
              <div className="h-[320px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={signupsChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="date" stroke="#64748b" tick={{ fontSize: 11 }} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "1rem", color: "#fff" }}
                      formatter={(val: number) => [val, "Nouveaux inscrits"]}
                    />
                    <Bar dataKey="value" fill="#3B82F6" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </TabsContent>

            <TabsContent value="methods" className="mt-6">
              <div className="h-[320px] w-full flex items-center justify-center">
                <ResponsiveContainer width="100%" height={300}>
                  <PieChart>
                    <Pie
                      data={paymentMethodsData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={100}
                      paddingAngle={5}
                      dataKey="value"
                      label={({ name, percent }) => `${name} (${(percent * 100).toFixed(0)}%)`}
                    >
                      {paymentMethodsData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "1rem", color: "#fff" }} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </TabsContent>
          </Tabs>
        </Card>

        {/* Main Operational Tabs: Users, Governance, Shops, Payments, Promos, Feedback */}
        <Tabs defaultValue={new URLSearchParams(window.location.search).get("tab") === "academie" ? "academy" : "users"} className="w-full">
          <TabsList className="text-slate-300 bg-slate-900 border border-slate-800 rounded-2xl p-1.5 flex flex-wrap gap-1 h-auto w-full">
            <TabsTrigger value="users" className="rounded-xl text-xs font-bold gap-1.5 data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">
              <Users className="h-4 w-4" />
              <span>Utilisateurs{userSearchQuery.trim() || users.loading || users.error ? "" : ` (${users.total.toLocaleString("fr-FR")})`}</span>
            </TabsTrigger>
            <TabsTrigger value="affiliates" className="rounded-xl text-xs font-bold gap-1.5 data-[state=active]:bg-emerald-600 data-[state=active]:text-white">
              <Sparkles className="h-4 w-4 text-emerald-300" />
              <span>Affiliation & Ambassadeurs 🤝</span>
            </TabsTrigger>
            <TabsTrigger value="governance" className="rounded-xl text-xs font-bold gap-1.5 data-[state=active]:bg-amber-600 data-[state=active]:text-white">
              <Crown className="h-4 w-4 text-amber-400" />
              <span>Gouvernance & Fondateurs</span>
            </TabsTrigger>
            <TabsTrigger value="shops" className="rounded-xl text-xs font-bold gap-1.5 data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">
              <Store className="h-4 w-4" />
              <span>Boutiques & Vitrines{shopSearchQuery.trim() || shops.loading || shops.error ? "" : ` (${shops.total.toLocaleString("fr-FR")})`}</span>
            </TabsTrigger>
            <TabsTrigger value="payments" className="rounded-xl text-xs font-bold gap-1.5 data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">
              <CreditCard className="h-4 w-4" />
              <span>Paiements</span>
            </TabsTrigger>
            <TabsTrigger value="withdrawals" className="rounded-xl text-xs font-bold gap-1.5 data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">
              <CreditCard className="h-4 w-4" />
              <span>Retraits</span>
            </TabsTrigger>
            <TabsTrigger value="currencies" className="rounded-xl text-xs font-bold gap-1.5 data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">
              <Coins className="h-4 w-4" />
              <span>Devises</span>
            </TabsTrigger>
            <TabsTrigger value="announcements" className="rounded-xl text-xs font-bold gap-1.5 data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">
              <Megaphone className="h-4 w-4" />
              <span>Annonces</span>
            </TabsTrigger>
            <TabsTrigger value="academy" className="rounded-xl text-xs font-bold gap-1.5 data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">
              <GraduationCap className="h-4 w-4" />
              <span>Académie</span>
            </TabsTrigger>
            <TabsTrigger value="promos" className="rounded-xl text-xs font-bold gap-1.5 data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">
              <Ticket className="h-4 w-4" />
              <span>Codes Promo{promoCodeCount === null ? "" : ` (${promoCodeCount})`}</span>
            </TabsTrigger>
            <TabsTrigger value="feedback" className="rounded-xl text-xs font-bold gap-1.5 data-[state=active]:bg-[#0E7C66] data-[state=active]:text-white">
              <MessageSquare className="h-4 w-4" />
              <span>Avis Clients{feedback.loading || feedback.error ? "" : ` (${feedback.total.toLocaleString("fr-FR")})`}</span>
            </TabsTrigger>
          </TabsList>

          {/* TAB AFFILIATION & AMBASSADEURS */}
          <TabsContent value="affiliates" className="mt-6">
            <FounderAffiliateAdmin />
          </TabsContent>

          {/* TAB 0: GOVERNANCE & FOUNDERS MANAGER */}
          <TabsContent value="governance" className="mt-6 space-y-6">
            <div className="bg-gradient-to-r from-emerald-500/20 via-slate-900 to-slate-900 border border-emerald-500/30 rounded-2xl p-6 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 shadow-xl">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold mb-2">
                  <Crown className="w-3.5 h-3.5 text-amber-400" /> Module Officiel Startup SaaS
                </div>
                <h3 className="text-xl font-bold text-white">Ecomfy Corporate & Governance Center</h3>
                <p className="text-xs text-slate-300 mt-1 max-w-xl">
                  Accédez au module complet de gestion du Cap Table, moteurs de vesting (48m/12m cliff), proposals de capital, documents juridiques, et traçabilité des décisions.
                </p>
              </div>
              <Button asChild className="bg-[#0E7C66] hover:bg-[#0A6352] text-white font-bold rounded-xl px-6 shrink-0 shadow-lg shadow-[#0E7C66]/20">
                <Link to="/corporate-governance">
                  <Crown className="w-4 h-4 mr-2 text-amber-400" /> Ouvrir Corporate & Governance
                </Link>
              </Button>
            </div>
            <FounderManager />
          </TabsContent>

          {/* TAB 1: ALL USERS LIST */}
          <TabsContent value="users" className="mt-6">
            <Card className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                  <h3 className="text-lg font-space font-bold text-white">Membres et Utilisateurs Inscrits</h3>
                  <p className="text-xs text-slate-400">Recherchez et gérez les comptes réels enregistrés en base de données.</p>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    placeholder="Chercher par nom, email, tél..."
                    value={userSearchQuery}
                    onChange={(e) => setUserSearchQuery(e.target.value)}
                    className="pl-9 bg-slate-950 border-slate-800 text-xs rounded-full text-white placeholder:text-slate-500"
                  />
                </div>
              </div>

              <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
                {users.loading ? (
                  <div className="flex items-center justify-center h-[500px]"><Loader2 className="h-6 w-6 animate-spin text-[#0E7C66]" aria-label="Chargement" /></div>
                ) : users.error ? (
                  <div role="alert" className="text-center py-12 text-rose-400 text-xs font-semibold space-y-3">
                    <p>Impossible de charger les utilisateurs.</p>
                    <Button size="sm" variant="outline" onClick={users.reload} className="border-slate-700 bg-transparent text-slate-200">Réessayer</Button>
                  </div>
                ) : users.rows.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 text-xs font-semibold">
                    Aucun utilisateur correspondant trouvé.
                  </div>
                ) : (
                  users.rows.map((user) => (
                    <div key={user.id} className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 hover:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-10 w-10 rounded-2xl bg-[#0E7C66]/20 text-emerald-400 font-bold flex items-center justify-center shrink-0 border border-[#0E7C66]/30">
                          {(user.full_name || user.email || "U")[0]?.toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-xs text-white truncate">{user.full_name || "Membre Sans Nom"}</p>
                          <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
                          <p className="text-[10px] text-slate-500 truncate mt-0.5">
                            📍 {user.country || "Non renseigné"} • 📱 {user.phone || "Non renseigné"}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-4 text-right shrink-0">
                        <div>
                          <Badge variant="outline" className="border-purple-500/30 text-purple-300 text-[10px]">
                            ⚡ {user.free_generations_remaining} générations IA restantes
                          </Badge>
                          <p className="text-[10px] text-slate-500 mt-1">
                            Inscrit le {new Date(user.created_at).toLocaleDateString("fr-FR")}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
              <ListPagination page={users.page} pageSize={users.pageSize} total={users.total} onPageChange={users.setPage} disabled={users.loading} tone="dark" />
            </Card>
          </TabsContent>

          {/* TAB 2: SHOPS & SHOWCASES */}
          <TabsContent value="shops" className="mt-6">
            <Card className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                <div>
                  <h3 className="text-lg font-space font-bold text-white">Boutiques et Vitrines Marchandes</h3>
                  <p className="text-xs text-slate-400">Consultez les boutiques réelles créées par vos marchands.</p>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <Input
                    placeholder="Chercher une boutique..."
                    value={shopSearchQuery}
                    onChange={(e) => setShopSearchQuery(e.target.value)}
                    className="pl-9 bg-slate-950 border-slate-800 text-xs rounded-full text-white placeholder:text-slate-500"
                  />
                </div>
              </div>

              <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
                {shops.loading ? (
                  <div className="flex items-center justify-center h-[500px]"><Loader2 className="h-6 w-6 animate-spin text-[#0E7C66]" aria-label="Chargement" /></div>
                ) : shops.error ? (
                  <div role="alert" className="text-center py-12 text-rose-400 text-xs font-semibold space-y-3">
                    <p>Impossible de charger les boutiques.</p>
                    <Button size="sm" variant="outline" onClick={shops.reload} className="border-slate-700 bg-transparent text-slate-200">Réessayer</Button>
                  </div>
                ) : shops.rows.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 text-xs font-semibold">
                    Aucune boutique trouvée.
                  </div>
                ) : (
                  shops.rows.map((shop) => (
                    <div key={shop.id} className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 hover:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-bold text-xs text-white truncate">{shop.business_name || "Boutique"}</h4>
                          {shop.is_published ? (
                            <Badge className="bg-emerald-500/20 text-emerald-400 border-0 text-[10px]">Publiée</Badge>
                          ) : (
                            <Badge variant="outline" className="border-slate-700 text-slate-400 text-[10px]">Brouillon</Badge>
                          )}
                          {shop.is_activated && (
                            <Badge className="bg-blue-500/20 text-blue-400 border-0 text-[10px]">Activée (Payée)</Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 truncate">Propriétaire : {shop.owner_email || "—"}</p>
                        {shop.slug && (
                          <a
                            href={`https://${shop.slug}.ecomfy.cloud`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-emerald-400 hover:underline inline-flex items-center gap-1 font-mono"
                          >
                            <span>{shop.slug}.ecomfy.cloud</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      <div className="text-left sm:text-right shrink-0 space-y-1">
                        <p className="text-xs font-bold text-white">{(shop.total_orders || 0)} commande{(shop.total_orders || 0) > 1 ? "s" : ""}</p>
                        <p className="text-[11px] text-emerald-400 font-semibold">{(shop.total_sales || 0).toLocaleString()} FCFA reçus</p>
                        <p className="text-[10px] text-slate-500">Créée le {new Date(shop.created_at).toLocaleDateString("fr-FR")}</p>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openManualPayment(shop)}
                          className="mt-1 h-7 bg-transparent border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 hover:text-emerald-300 text-[11px] font-bold gap-1 rounded-xl"
                        >
                          <Zap className="h-3 w-3 text-amber-300" />
                          <span>Valider Paiement</span>
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
              <ListPagination page={shops.page} pageSize={shops.pageSize} total={shops.total} onPageChange={shops.setPage} disabled={shops.loading} tone="dark" />
            </Card>
          </TabsContent>

          {/* TAB 3: PAYMENTS & BILLING */}
          <TabsContent value="withdrawals" className="mt-6">
            <FounderWithdrawalsPanel />
          </TabsContent>

          <TabsContent value="currencies" className="mt-6">
            <FounderCurrenciesPanel />
          </TabsContent>

          <TabsContent value="announcements" className="mt-6">
            <FounderAnnouncementsPanel />
          </TabsContent>

          <TabsContent value="academy" className="mt-6">
            <FounderAcademyPanel />
          </TabsContent>

          <TabsContent value="payments" className="mt-6">
            <Card className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 shadow-xl">
              <div className="mb-6">
                <h3 className="text-lg font-space font-bold text-white">Historique Réel des Transactions</h3>
                <p className="text-xs text-slate-400">Les 10 derniers règlements validés enregistrés sur Ecomfy (toutes périodes). Le détail complet est dans « Audit Détail Transactions ».</p>
              </div>

              <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
                {recentPayments.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 text-xs font-semibold">
                    Aucune transaction récente enregistrée en base.
                  </div>
                ) : (
                  recentPayments.map((payment) => (
                    <div key={payment.id} className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p className="font-bold text-xs text-white truncate">{payment.user_email}</p>
                        <p className="text-[11px] text-slate-400 truncate">{payment.description || "Paiement Ecomfy"}</p>
                        <p className="text-[10px] text-slate-500">
                          {payment.payment_method} • {new Date(payment.created_at).toLocaleString("fr-FR")}
                        </p>
                      </div>

                      <div className="text-right shrink-0 space-y-1">
                        <p className="text-sm font-extrabold text-emerald-400 font-mono">
                          +{payment.amount.toLocaleString()} FCFA
                        </p>
                        <Badge className={`text-[10px] ${
                          payment.status === "completed" || payment.status === "success" || payment.status === "paid"
                            ? "bg-emerald-500/20 text-emerald-400 border-0"
                            : payment.status === "pending"
                            ? "bg-amber-500/20 text-amber-400 border-0"
                            : "bg-rose-500/20 text-rose-400 border-0"
                        }`}>
                          {payment.status}
                        </Badge>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </TabsContent>

          {/* TAB 4: PROMO CODES */}
          <TabsContent value="promos" className="mt-6">
            <Card className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 shadow-xl text-white">
              <div className="mb-6">
                <h3 className="text-lg font-space font-bold text-white flex items-center gap-2">
                  <Ticket className="h-5 w-5 text-emerald-400" />
                  <span>Centre de Contrôle des Codes Promo Ecomfy (Fondateur)</span>
                </h3>
                <p className="text-xs text-slate-400">
                  Générez et attribuez des réductions pour les abonnements SaaS Ecomfy (Pass VIP, Formations, Crédits IA) ou pour des marchands ciblés.
                </p>
              </div>

              <PromoCodeManager mode="founder" isEmbedded={true} />
            </Card>
          </TabsContent>

          {/* TAB 5: CUSTOMER FEEDBACK */}
          <TabsContent value="feedback" className="mt-6">
            <Card className="bg-slate-900/90 border-slate-800 rounded-3xl p-6 shadow-xl">
              <div className="mb-6">
                <h3 className="text-lg font-space font-bold text-white">Avis et Retours Clients</h3>
                <p className="text-xs text-slate-400">Modérez les avis soumis par les marchands pour la page d'accueil.</p>
              </div>

              <div className="space-y-4">
                {feedback.loading ? (
                  <div className="flex items-center justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-[#0E7C66]" aria-label="Chargement" /></div>
                ) : feedback.error ? (
                  <div role="alert" className="text-center py-12 text-rose-400 text-xs font-semibold space-y-3">
                    <p>Impossible de charger les avis.</p>
                    <Button size="sm" variant="outline" onClick={feedback.reload} className="border-slate-700 bg-transparent text-slate-200">Réessayer</Button>
                  </div>
                ) : feedback.rows.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 text-xs font-semibold">
                    Aucun avis client soumis.
                  </div>
                ) : (
                  feedback.rows.map((fb) => (
                    <div key={fb.id} className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 flex flex-col sm:flex-row items-start justify-between gap-4">
                      <div className="space-y-2 flex-1">
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold text-xs text-white">{fb.full_name}</h4>
                          <span className="text-[10px] text-slate-400">📍 {fb.country}</span>
                          <Badge className={`text-[10px] ${
                            fb.status === "published" ? "bg-emerald-500/20 text-emerald-400 border-0" : "bg-amber-500/20 text-amber-400 border-0"
                          }`}>
                            {fb.status === "published" ? "Publié" : "En attente"}
                          </Badge>
                        </div>
                        <div className="flex text-amber-400 text-xs">
                          {"⭐".repeat(fb.rating)}
                        </div>
                        {fb.comment && (
                          <p className="text-xs text-slate-300 italic">"{fb.comment}"</p>
                        )}
                        <p className="text-[10px] text-slate-500">Soumis le {new Date(fb.created_at).toLocaleDateString("fr-FR")}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {fb.status !== "published" ? (
                          <Button
                            size="sm"
                            onClick={() => handleChangeFeedbackStatus(fb.id, "published")}
                            className="rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 h-8"
                          >
                            Publier
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleChangeFeedbackStatus(fb.id, "pending")}
                            className="rounded-full border-slate-700 text-slate-300 text-xs font-bold px-3 h-8 bg-slate-900 hover:bg-slate-800 hover:text-white"
                          >
                            Masquer
                          </Button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
              <ListPagination page={feedback.page} pageSize={feedback.pageSize} total={feedback.total} onPageChange={feedback.setPage} disabled={feedback.loading} tone="dark" />
            </Card>
          </TabsContent>
        </Tabs>

      </div>
      
      {/* Interactive Revenue & Subscriptions Audit Modal */}
      <RevenueAuditModal
        open={isAuditModalOpen}
        onOpenChange={setIsAuditModalOpen}
        financialMetrics={financialMetrics}
        initialTab={auditModalTab}
        onRefresh={loadDashboardData}
      />

      {/* Modal de Validation Manuelle / Activation par ID */}
      <Dialog open={isManualPaymentModalOpen} onOpenChange={setIsManualPaymentModalOpen}>
        <DialogContent className="max-w-md bg-slate-900 border-2 border-emerald-500/50 text-white shadow-2xl rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold text-white">
              <Zap className="w-5 h-5 text-emerald-400" /> Validation & Réactivation Manuelle Boutique
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-300">
              Collez l'ID de la boutique (ou son nom/slug) transmis par le vendeur après avoir reçu son paiement direct par Wave ou Orange Money.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div>
              <Label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                ID de la Boutique (ou Slug / Nom)
              </Label>
              <Input
                value={manualShopInput}
                onChange={(e) => setManualShopInput(e.target.value)}
                placeholder="Ex: e8a7192f-1234... ou ma-boutique"
                className="mt-1 font-mono text-xs bg-slate-950 border-slate-800 text-white placeholder:text-slate-600"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Copiez l'ID fourni par le marchand dans WhatsApp et collez-le ici.
              </p>
            </div>

            <div>
              <Label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                Type de Règlement
              </Label>
              <Select
                value={manualPaymentType}
                onValueChange={(val: "commission_payment" | "shop_activation") => {
                  // Changer de type change de contexte : on repart du montant proposé pour ce type.
                  setManualPaymentType(val);
                  setManualAmountTouched(false);
                }}
              >
                <SelectTrigger className="mt-1 bg-slate-950 border-slate-800 text-xs text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-slate-900 border-slate-800 text-white text-xs">
                  <SelectItem value="commission_payment">Règlement de commission</SelectItem>
                  <SelectItem value="shop_activation">{`Frais d'activation boutique (${SHOP_ACTIVATION_FEE_FCFA.toLocaleString("fr-FR")} FCFA)`}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                Montant Réglé (FCFA)
              </Label>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                value={manualAmount}
                placeholder="Montant réellement encaissé"
                onChange={(e) => { setManualAmount(e.target.value); setManualAmountTouched(true); }}
                className="mt-1 font-mono text-sm bg-slate-950 border-slate-800 text-emerald-400 font-bold"
              />
              {manualPaymentType === "commission_payment" && manualShop && (
                manualBalanceDue !== null ? (
                  <p className="text-[11px] text-slate-400 mt-1">
                    Solde de commission dû : <span className="font-semibold text-slate-200">{manualBalanceDue.toLocaleString("fr-FR")} FCFA</span>
                    {manualAmount !== String(manualBalanceDue) && (
                      <button
                        type="button"
                        onClick={() => { setManualAmount(String(manualBalanceDue)); setManualAmountTouched(true); }}
                        className="ml-2 text-emerald-400 hover:underline"
                      >
                        Utiliser ce montant
                      </button>
                    )}
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-400 mt-1">Cette boutique n'a aucune commission due : saisissez le montant exact reçu.</p>
                )
              )}
              {manualPaymentType === "shop_activation" && manualShop?.is_activated && (
                <p className="text-[11px] text-amber-300 mt-1">Cette boutique est déjà activée : aucun paiement ne sera enregistré.</p>
              )}
            </div>

            <div>
              <Label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                Canal de Réception du Paiement
              </Label>
              <Select value={manualMethod} onValueChange={setManualMethod}>
                <SelectTrigger className="mt-1 bg-slate-950 border-slate-800 text-xs text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-slate-900 border-slate-800 text-white text-xs">
                  <SelectItem value="wave_direct">Wave Direct (Marchand)</SelectItem>
                  <SelectItem value="orange_direct">Orange Money Direct</SelectItem>
                  <SelectItem value="mtn_direct">MTN Mobile Money Direct</SelectItem>
                  <SelectItem value="moov_direct">Moov Money Direct</SelectItem>
                  <SelectItem value="cash_direct">Espèces / Encaissé direct</SelectItem>
                  <SelectItem value="bank_transfer">Virement Bancaire</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                Note / Référence (Facultatif)
              </Label>
              <Input
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
                placeholder="Ex: Reçu par Wave sur 0758152761"
                className="mt-1 text-xs bg-slate-950 border-slate-800 text-white"
              />
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setIsManualPaymentModalOpen(false)}
              className="w-full sm:w-1/3 text-xs border-slate-700 bg-slate-950 text-slate-300"
            >
              Annuler
            </Button>
            <Button
              onClick={handleExecuteManualPayment}
              disabled={isSubmittingManualPay || !manualShopInput.trim() || !manualAmount.trim()}
              className="w-full sm:w-2/3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black shadow-lg shadow-emerald-950/50 flex items-center justify-center gap-2"
            >
              {isSubmittingManualPay ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Validation...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>VALIDER & RÉACTIVER LA BOUTIQUE</span>
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default FounderDashboard;
