// @ts-nocheck
declare const Deno: any;

import { serveCors } from "../_shared/http.ts";
import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { GENIUSPAY_API_URL } from "../_shared/geniuspayConfig.ts";
import { checkAmount, planPricesFromRows, type PlanPrices } from "../_shared/pricing.ts";
import { APP_URL } from "../_shared/email-sender.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const isPaidStatus = (status?: string | null) => {
  const normalized = String(status || "").toLowerCase();
  return normalized === "completed" || normalized === "paid" || normalized === "success" || normalized === "successful";
};

const reconcilePendingShopActivation = async (
  supabase: ReturnType<typeof createClient>,
  apiKey: string | undefined,
  apiSecret: string | undefined,
  shopId: string,
  userId: string,
) => {
  if (!apiKey || !apiSecret) return null;

  const { data: pendingPayments, error } = await supabase
    .from("payments")
    .select("id, amount, currency, payment_method, transaction_id, status, metadata")
    .eq("user_id", userId)
    .eq("status", "pending")
    .eq("metadata->>payment_type", "shop_activation")
    .eq("metadata->>shop_id", shopId)
    .order("created_at", { ascending: false })
    .limit(10);

  if (error) {
    console.warn("Could not list pending shop activation payments:", error);
    return null;
  }

  for (const payment of pendingPayments || []) {
    const reference = payment.transaction_id || (payment.metadata as Record<string, unknown> | null)?.gateway_reference as string | undefined;
    if (!reference) continue;

    try {
      const resp = await fetch(`${GENIUSPAY_API_URL}/payments/${reference}`, {
        method: "GET",
        headers: { "X-API-Key": apiKey, "X-API-Secret": apiSecret },
      });
      const json: any = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        console.warn("GeniusPay reconciliation lookup failed:", { reference, status: resp.status, json });
        continue;
      }

      const remote = json.data || json;
      const remoteStatus = remote?.status;
      if (!isPaidStatus(remoteStatus)) {
        if (["failed", "cancelled", "canceled", "expired", "refunded"].includes(String(remoteStatus || "").toLowerCase())) {
          await supabase.from("payments").update({ status: String(remoteStatus).toLowerCase() }).eq("id", payment.id);
        }
        continue;
      }

      await supabase.from("payments").update({
        status: "completed",
        payment_method: remote?.payment_method || remote?.provider || payment.payment_method || "geniuspay",
        metadata: {
          ...((payment.metadata || {}) as Record<string, unknown>),
          reconciled_at: new Date().toISOString(),
          remote_status: remoteStatus,
        },
      }).eq("id", payment.id);

      const { data: activationResult, error: activationError } = await supabase.rpc("apply_shop_activation", {
        p_shop_id: shopId,
        p_user_id: userId,
        p_amount: Number(payment.amount) || 0,
        p_transaction_reference: reference,
        p_payment_method: remote?.payment_method || remote?.provider || payment.payment_method || "geniuspay",
      });

      if (activationError || activationResult?.success === false) {
        console.error("Reconciled payment but shop activation failed:", { activationError, activationResult, shopId, userId, reference });
        continue;
      }

      return { payment, reference, activationResult };
    } catch (e) {
      console.warn("Shop activation reconciliation failed:", { reference, error: e instanceof Error ? e.message : String(e) });
    }
  }

  return null;
};

// Zod validation schema
const PaymentSchema = z.object({
  amount: z.number(),
  payment_method: z.string().nullable().optional(),
  user_id: z.string({
    required_error: "ID utilisateur invalide"
  }),
  provider: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  promo_code: z.string().nullable().optional(),
  payment_type: z.enum(["subscription", "credits", "shop_activation", "commission_payment", "shop_subscription", "course_purchase"]).default("subscription"),
  shop_id: z.string().nullable().optional(),
  course_id: z.string().uuid().nullable().optional(),
  plan: z.string().nullable().optional(),
  billing_cycle: z.string().nullable().optional(),
  credits_pack: z.object({
    size: z.number(),
    price: z.number()
  }).optional()
}).passthrough();

serveCors("app", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Extract and verify authenticated user from JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ 
          success: false,
          error: "Non autorisé. Veuillez vous connecter." 
        }),
        { 
          status: 401, 
          headers: { ...corsHeaders, "Content-Type": "application/json" } 
        }
      );
    }

    let authUserId: string;
    try {
      const token = authHeader.replace("Bearer ", "");
      const { data: userData, error: userError } = await supabase.auth.getUser(token);
      if (userError || !userData.user?.id) throw userError || new Error("Invalid token");
      authUserId = userData.user.id;
    } catch (e) {
      console.error("JWT verification error:", e);
      return new Response(
        JSON.stringify({ 
          success: false,
          error: "Token d'authentification invalide" 
        }),
        { 
          status: 401, 
          headers: { ...corsHeaders, "Content-Type": "application/json" } 
        }
      );
    }

    // Parse and validate request body
    const requestBody = await req.json();

    // Rate limit per user: 10 payment attempts per minute
    const { data: rl } = await supabase.rpc('check_rate_limit', {
      _bucket: 'process-payment', _key: authUserId, _max: 10, _window_seconds: 60,
    });
    if (rl && (rl as any).allowed === false) {
      return new Response(JSON.stringify({ success: false, error: "Trop de tentatives de paiement, patientez un instant." }), {
        status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    
    let validatedData;
    try {
      validatedData = PaymentSchema.parse(requestBody);
    } catch (e: any) {
      if (e instanceof z.ZodError) {
        console.error("Validation error:", e.errors);
        return new Response(
          JSON.stringify({ 
            success: false,
            error: "Données de paiement invalides",
            details: e.errors.map((err: any) => ({
              field: err.path.join("."),
              message: err.message
            }))
          }),
          { 
            status: 400, 
            headers: { ...corsHeaders, "Content-Type": "application/json" } 
          }
        );
      }
      throw e;
    }

    // Verify authenticated user matches the user_id in payment request
    if (authUserId !== validatedData.user_id) {
      console.warn("User ID mismatch:", { authUserId, requestUserId: validatedData.user_id });
      return new Response(
        JSON.stringify({ 
          success: false,
          error: "Vous ne pouvez initier un paiement que pour votre propre compte" 
        }),
        { 
          status: 403, 
          headers: { ...corsHeaders, "Content-Type": "application/json" } 
        }
      );
    }

    const { amount, payment_method, user_id, provider, phone, promo_code, payment_type, credits_pack, shop_id, plan, billing_cycle, course_id } = validatedData;

    // Achat d'une formation : la base dit si elle est en vente en ligne, à quel prix, et si le compte l'a déjà.
    let course: { title: string; price: number } | null = null;
    if (payment_type === "course_purchase") {
      const { data: info, error: infoError } = course_id
        ? await supabase.rpc("course_checkout_info", { p_course_id: course_id, p_user_id: user_id })
        : { data: null, error: null };
      if (infoError) {
        console.error("course_checkout_info failed:", infoError);
        return new Response(
          JSON.stringify({ success: false, error: "Vérification de la formation impossible. Réessayez dans un instant." }),
          { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (!info?.online) {
        return new Response(
          JSON.stringify({
            success: false,
            error: info?.reason === "already_access"
              ? "Vous avez déjà accès à cette formation."
              : "Cette formation n'est pas en vente en ligne.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      course = { title: String(info.title), price: Number(info.price) };
    }

    // C6 : le montant et les crédits viennent des tarifs serveur (_shared/pricing.ts), jamais du navigateur.
    let commissionBalanceDue: number | null = null;
    let commissionRequireFull = false;
    if (payment_type === "commission_payment") {
      const { data: commissionShop } = shop_id
        ? await supabase.from("shops").select("commission_balance_due, shop_payment_status, is_suspended").eq("id", shop_id).eq("user_id", user_id).maybeSingle()
        : { data: null };
      if (!commissionShop) {
        return new Response(
          JSON.stringify({ success: false, error: "Boutique introuvable pour ce compte." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      commissionBalanceDue = Number(commissionShop.commission_balance_due) || 0;
      // Même définition que public.is_shop_restricted() et que RESTRICTED_SHOP_STATUSES côté interface.
      commissionRequireFull = !!commissionShop.is_suspended
        || ["STORE_RESTRICTED", "locked", "PAYMENT_OVERDUE", "final_suspension"].includes(commissionShop.shop_payment_status || "");
    }

    // Prix des plans réglés par le fondateur (table subscription_plans, plans actifs). Table absente (migration pas
    // encore appliquée) : repli sur les tarifs de _shared/pricing.ts. Toute autre erreur : on refuse plutôt que de
    // valider un montant contre des tarifs peut-être périmés.
    let planPrices: PlanPrices | null = null;
    let planName: string | null = null;
    if (payment_type === "shop_subscription" || payment_type === "subscription") {
      const { data: planRows, error: planRowsError } = await supabase
        .from("subscription_plans")
        .select("code, name, price_monthly, price_annual")
        .eq("is_active", true);
      if (planRowsError) {
        const missingTable = planRowsError.code === "42P01" || planRowsError.code === "PGRST205";
        if (!missingTable) {
          console.error("subscription_plans unreadable:", planRowsError);
          return new Response(
            JSON.stringify({ success: false, error: "Tarifs momentanément indisponibles. Réessayez dans un instant." }),
            { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      } else {
        planPrices = planPricesFromRows(planRows);
        const wanted = plan || (payment_type === "subscription" ? "pro_monthly" : "starter");
        planName = (planRows || []).find((p: { code?: string; name?: string }) => p.code === wanted)?.name ?? null;
      }
    }

    const priceCheck = checkAmount(
      { paymentType: payment_type, plan, billingCycle: billing_cycle, planPrices, creditsPack: credits_pack, commissionBalanceDue, commissionRequireFull, coursePrice: course?.price },
      amount,
    );
    if (!priceCheck.ok) {
      console.warn("Payment amount rejected (C6):", { user_id, payment_type, plan, billing_cycle, amount, credits_pack, error: priceCheck.error });
      return new Response(
        JSON.stringify({ success: false, error: priceCheck.error }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // === GeniusPay integration ===
    const GENIUSPAY_API_KEY = Deno.env.get("GENIUSPAY_API_KEY");
    const GENIUSPAY_API_SECRET = Deno.env.get("GENIUSPAY_API_SECRET");

    let targetShopId = shop_id;
    if (payment_type === "shop_subscription") {
      if (!targetShopId) {
        const { data: firstShop } = await supabase
          .from("shops")
          .select("id")
          .eq("user_id", user_id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (firstShop?.id) {
          targetShopId = firstShop.id;
        }
      }

      // If user has a shop, verify ownership
      if (targetShopId) {
        const { data: ownedShop } = await supabase
          .from("shops").select("id").eq("id", targetShopId).eq("user_id", user_id).maybeSingle();
        if (!ownedShop) {
          targetShopId = undefined;
        }
      }
    }

    if (payment_type === "shop_activation") {
      if (!shop_id) {
        return new Response(
          JSON.stringify({ success: false, error: "Sélectionnez la boutique à activer." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const reconciledActivation = await reconcilePendingShopActivation(
        supabase,
        GENIUSPAY_API_KEY,
        GENIUSPAY_API_SECRET,
        shop_id,
        user_id,
      );

      if (reconciledActivation) {
        console.log("Pending shop activation reconciled before new charge:", {
          shop_id,
          user_id,
          reference: reconciledActivation.reference,
        });
        return new Response(
          JSON.stringify({
            success: true,
            already_activated: true,
            already_paid: true,
            applied: true,
            shop_id,
            reference: reconciledActivation.reference,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: activationGate, error: activationGateError } = await supabase.rpc(
        "prepare_shop_activation_payment",
        {
          p_shop_id: shop_id,
          p_user_id: user_id,
        },
      );

      if (activationGateError) {
        console.error("Activation payment gate failed:", activationGateError);
        return new Response(
          JSON.stringify({ success: false, error: "Vérification d'activation impossible. Réessayez." }),
          { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!activationGate?.success) {
        return new Response(
          JSON.stringify({ success: false, error: activationGate?.error || "Boutique introuvable pour ce compte." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (activationGate.should_charge === false) {
        console.log("GeniusPay charge blocked for shop activation:", {
          shop_id,
          user_id,
          already_activated: activationGate.already_activated,
          already_paid: activationGate.already_paid,
        });
        // Notification email (best-effort) : informer l'utilisateur qu'aucun nouveau prélèvement n'a été fait
        try {
          const { data: shopRow } = await supabase
            .from("shops")
            .select("name, slug")
            .eq("id", shop_id)
            .maybeSingle();
          const { data: profileRow } = await supabase
            .from("profiles")
            .select("email")
            .eq("id", user_id)
            .maybeSingle();
          if (profileRow?.email) {
            const shopUrl = shopRow?.slug
              ? `${APP_URL}/shop/${shopRow.slug}`
              : undefined;
            await supabase.functions.invoke("send-transactional-email", {
              body: {
                templateName: "shop-activation",
                recipientEmail: profileRow.email,
                idempotencyKey: `shop-activation-blocked-${shop_id}-${Date.now().toString().slice(0, -4)}`,
                templateData: {
                  mode: "already_activated",
                  shopName: shopRow?.name || "votre boutique",
                  shopUrl,
                },
              },
            });
          }
        } catch (e) {
          console.warn("shop-activation already_activated email failed:", e);
        }
        return new Response(
          JSON.stringify({
            success: true,
            already_activated: true,
            already_paid: !!activationGate.already_paid,
            applied: !!activationGate.applied,
            shop_id,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // Validate and apply promo code if provided
    let finalAmount: number = amount;
    let discountPercentage = 0;
    let promoCodeId: string | null = null;

    // Les codes promo de la plateforme visent les abonnements et crédits, pas les formations.
    if (promo_code && !course) {
      console.log("Validating promo code:", promo_code);
      
      const { data: promoValidation, error: promoError } = await supabase
        .rpc('validate_promo_code', { promo_code });

      if (promoError) {
        console.error("Promo code validation error:", promoError);
        return new Response(
          JSON.stringify({ 
            success: false,
            error: "Erreur lors de la validation du code promo" 
          }),
          { 
            status: 500, 
            headers: { ...corsHeaders, "Content-Type": "application/json" } 
          }
        );
      }

      if (!promoValidation || promoValidation.length === 0) {
        return new Response(
          JSON.stringify({ 
            success: false,
            error: "Code promo invalide" 
          }),
          { 
            status: 400, 
            headers: { ...corsHeaders, "Content-Type": "application/json" } 
          }
        );
      }

      const validationResult = promoValidation[0];
      if (!validationResult.is_valid) {
        return new Response(
          JSON.stringify({ 
            success: false,
            error: validationResult.message 
          }),
          { 
            status: 400, 
            headers: { ...corsHeaders, "Content-Type": "application/json" } 
          }
        );
      }

      // Apply discount
      promoCodeId = validationResult.id;
      discountPercentage = validationResult.discount_percentage;
      finalAmount = Math.round(amount * (1 - discountPercentage / 100));
      
      console.log("Promo code applied:", { 
        code: promo_code, 
        discount: discountPercentage, 
        originalAmount: amount,
        finalAmount 
      });
    }

    if (!GENIUSPAY_API_KEY || !GENIUSPAY_API_SECRET) {
      console.error("GeniusPay credentials not configured");
      return new Response(
        JSON.stringify({
          success: false,
          error: "La passerelle de paiement n'est pas configurée. Contactez l'administrateur."
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const origin = req.headers.get("origin");
    const baseReturnUrl = origin && !origin.includes("lovable.app") ? origin : "https://ecomfy.cloud";
    const typePrefix = payment_type === 'credits' ? 'credits'
      : payment_type === 'shop_activation' ? 'shop'
      : payment_type === 'commission_payment' ? 'commission'
      : payment_type === 'shop_subscription' ? 'shopsub'
      : payment_type === 'course_purchase' ? 'course'
      : 'sub';
    const orderId = `${typePrefix}_${user_id}_${Date.now()}`;

    const description = course
      ? `Formation : ${course.title}`.slice(0, 200)
      : payment_type === 'shop_activation'
      ? "Activation Boutique E-commerce - Ecomfy"
      : payment_type === 'commission_payment'
        ? "Règlement commission Ecomfy"
        : payment_type === 'shop_subscription'
          ? `Abonnement Boutique ${planName ?? (plan === 'business' ? 'Business' : plan === 'premium' ? 'Premium' : 'Starter')} - Ecomfy`
          : payment_type === 'credits' && credits_pack
            ? `Achat de ${credits_pack.size} crédits - Ecomfy`
            : "Abonnement Ecomfy";

    // Fetch user profile (name, email, phone) for the customer object
    const { data: userProfile } = await supabase
      .from('profiles')
      .select('full_name, email, phone')
      .eq('id', user_id)
      .single();

    const customerName = userProfile?.full_name?.trim() || "Marchand Ecomfy";
    const customerEmail = userProfile?.email?.trim() || "contact@ecomfy.cloud";
    const customerObj: Record<string, string> = {
      name: customerName,
      email: customerEmail,
    };

    const customerPhone = phone || userProfile?.phone;
    if (customerPhone) {
      let v = String(customerPhone).trim().replace(/[^\d+]/g, "");
      if (!v.startsWith("+")) {
        if (v.startsWith("225")) v = `+${v}`;
        else if (v.length === 10 && v.startsWith("0")) v = `+225${v.slice(1)}`;
        else if (v.length === 10 || v.length === 8) v = `+225${v}`;
        else v = `+225${v}`;
      }
      if (v.replace(/\D/g, "").length >= 10) {
        customerObj.phone = v;
      }
    }

    // Metadata embedded in the payment for the webhook to credit the user
    const metadata: Record<string, unknown> = {
      user_id,
      order_id: orderId,
      payment_type,
      original_amount: amount,
    };
    if (credits_pack?.size) metadata.credits_size = credits_pack.size;
    // C6 : jamais un shop_id du navigateur non vérifié. Abonnement : boutique du demandeur (targetShopId) ;
    // commission : appartenance contrôlée plus haut ; activation : contrôlée par prepare_shop_activation_payment.
    const verifiedShopId = payment_type === "shop_subscription" ? targetShopId : shop_id;
    if (verifiedShopId) metadata.shop_id = verifiedShopId;
    if (plan) metadata.plan = plan;
    if (course) metadata.course_id = course_id;
    // Cycle de facturation (mensuel/annuel) : apply_shop_subscription s'en sert pour la durée, plutôt que de la
    // deviner d'après le montant (les prix sont désormais modifiables).
    if (billing_cycle === "monthly" || billing_cycle === "annual") metadata.billing_cycle = billing_cycle;
    else if (payment_type === "shop_subscription" || payment_type === "subscription") metadata.billing_cycle = "monthly";
    if (promoCodeId) metadata.promo_code_id = promoCodeId;
    if (discountPercentage) metadata.discount_percentage = discountPercentage;

    let pendingPaymentId: string | null = null;
    const { data: pendingPayment, error: pendingPaymentError } = await supabase.from("payments").insert({
      user_id,
      payment_method: "geniuspay",
      amount: finalAmount,
      currency: "XOF",
      transaction_id: orderId,
      status: "pending",
      metadata,
    }).select("id").maybeSingle();

    if (pendingPaymentError || !pendingPayment?.id) {
      console.error("Could not initialize local payment before GeniusPay:", pendingPaymentError);
      return new Response(
        JSON.stringify({
          success: false,
          error: "Paiement non initialisé. Aucun prélèvement n'a été lancé, veuillez réessayer."
        }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    pendingPaymentId = pendingPayment.id;

    // Hosted checkout -> client picks Wave/Orange/MTN/Moov/Card on GeniusPay
    const geniusPayload: Record<string, unknown> = {
      amount: finalAmount,
      currency: "XOF",
      description,
      customer: customerObj,
      metadata,
      success_url: course
        ? `${baseReturnUrl}/payment-success?ref=${orderId}&type=course_purchase&course_id=${course_id}`
        : payment_type === "shop_activation" && shop_id
        ? `${baseReturnUrl}/payment-success?ref=${orderId}&shop_id=${shop_id}&type=shop_activation`
        : payment_type === "shop_subscription" && shop_id
          ? `${baseReturnUrl}/payment-success?ref=${orderId}&shop_id=${shop_id}&type=shop_subscription`
          : `${baseReturnUrl}/payment-success?ref=${orderId}`,
      error_url: course
        ? `${baseReturnUrl}/enroll/${course_id}?payment=failed`
        : `${baseReturnUrl}/subscription?payment=failed`,
    };

    console.log("Calling GeniusPay:", { ...geniusPayload, customer: { ...customerObj, phone: customerObj.phone ? `${customerObj.phone.slice(0, 4)}****` : undefined } });

    let paymentData: any = null;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);

      const resp = await fetch(`${GENIUSPAY_API_URL}/payments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": GENIUSPAY_API_KEY,
          "X-API-Secret": GENIUSPAY_API_SECRET,
        },
        body: JSON.stringify(geniusPayload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || json?.success === false || json?.status === "error") {
        const is504 = resp.status === 504 || json?.status === 504;
        let errMsg = "Erreur du serveur de paiement GeniusPay";
        if (is504) {
          errMsg = "Le serveur GeniusPay est temporairement surchargé (Erreur 504 Timeout). Veuillez réinstruire votre paiement dans 2 minutes.";
        } else if (typeof json?.error === "string") {
          errMsg = json.error;
        } else if (json?.error?.message) {
          errMsg = json.error.message;
        } else if (json?.message) {
          errMsg = json.message;
        } else if (json?.errors && typeof json.errors === "object") {
          errMsg = Object.values(json.errors).flat().join(", ");
        } else {
          errMsg = `GeniusPay HTTP ${resp.status}`;
        }

        console.error("GeniusPay API error:", resp.status, json);
        await supabase.from("payments").update({
          status: "failed",
          metadata: { ...metadata, gateway_error: errMsg },
        }).eq("id", pendingPaymentId);
        return new Response(
          JSON.stringify({ success: false, error: errMsg }),
          { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      paymentData = json.data || json.result || json;
      console.log("GeniusPay response:", { reference: paymentData?.reference, status: paymentData?.status });
    } catch (err) {
      const isAbort = err instanceof Error && (err.name === "AbortError" || err.message.includes("aborted"));
      const msg = isAbort
        ? "Le service de paiement GeniusPay n'a pas répondu à temps (Timeout 504). Veuillez réessayer dans 2 minutes."
        : err instanceof Error ? err.message : String(err);
      console.error("GeniusPay request failed:", msg);
      await supabase.from("payments").update({
        status: "failed",
        metadata: { ...metadata, gateway_error: msg },
      }).eq("id", pendingPaymentId);
      return new Response(
        JSON.stringify({
          success: false,
          error: isAbort
            ? "Le serveur GeniusPay est temporairement surchargé (Timeout 504). Veuillez réinstruire votre paiement dans 2 minutes."
            : "Le service de paiement GeniusPay est temporairement indisponible. Veuillez réinstruire votre paiement."
        }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const gatewayReference = paymentData.reference || paymentData.id || orderId;
    const checkoutUrl =
      paymentData?.checkout_url ||
      paymentData?.payment_url ||
      paymentData?.redirect_url ||
      paymentData?.url ||
      paymentData?.link;

    if (!checkoutUrl) {
      console.error("GeniusPay response missing checkout URL:", paymentData);
      return new Response(
        JSON.stringify({
          success: false,
          error: "GeniusPay n'a pas retourné de lien de redirection de paiement valide. Veuillez réessayer.",
        }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { error: paymentUpdateError } = await supabase.from("payments").update({
      transaction_id: gatewayReference,
      metadata: { ...metadata, order_id: orderId, gateway_reference: gatewayReference },
    }).eq("id", pendingPaymentId);
    if (paymentUpdateError) {
      console.warn("Could not attach GeniusPay reference to pending payment:", paymentUpdateError);
    }

    // Send notification email to founders if promo code was used
    if (promo_code && promoCodeId) {
      try {
        if (userProfile) {
          await supabase.functions.invoke('send-promo-notification', {
            body: {
              userName: userProfile.full_name || 'Utilisateur',
              userEmail: userProfile.email || '',
              promoCode: promo_code,
              discountPercentage,
              originalAmount: amount,
              discountedAmount: finalAmount
            }
          });
          console.log('Promo notification sent to founders');
        }
      } catch (notifError) {
        console.error('Error sending promo notification:', notifError);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        payment_url: checkoutUrl,
        checkout_url: checkoutUrl,
        transaction_id: gatewayReference,
        reference: gatewayReference,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );

  } catch (error) {
    console.error("Error in process-payment function:", error);
    return new Response(
      JSON.stringify({ 
        success: false,
        error: "Une erreur est survenue. Réessayez dans un instant." 
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});