// @ts-nocheck
declare const Deno: any;

import { serveCors } from "../_shared/http.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { GENIUSPAY_API_URL } from "../_shared/geniuspayConfig.ts";
import { APP_URL } from "../_shared/email-sender.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

/**
 * Filet de sécurité : appelé depuis la page de succès pour vérifier
 * le statut d'un paiement GeniusPay par sa référence et créditer
 * l'utilisateur si le webhook n'a pas (encore) été reçu.
 */
serveCors("public", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ success: false, error: "Non autorisé" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData?.user?.id) {
      return new Response(JSON.stringify({ success: false, error: "Token invalide" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const authUserId: string = userData.user.id;

    const { reference } = await req.json().catch(() => ({}));
    if (!reference) {
      return new Response(JSON.stringify({ success: false, error: "reference manquante" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Retrouver le paiement local
    let { data: payment } = await supabase
      .from("payments")
      .select("id, user_id, status, amount, currency, transaction_id, metadata")
      .eq("transaction_id", reference)
      .maybeSingle();

    if (!payment) {
      const { data: paymentByOrderId } = await supabase
        .from("payments")
        .select("id, user_id, status, amount, currency, transaction_id, metadata")
        .contains("metadata", { order_id: reference })
        .maybeSingle();
      payment = paymentByOrderId;
    }

    if (!payment) {
      return new Response(JSON.stringify({ success: false, error: "Paiement introuvable" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (payment.user_id !== authUserId) {
      return new Response(JSON.stringify({ success: false, error: "Accès refusé" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const meta = (payment.metadata || {}) as Record<string, unknown>;
    const paymentType = (meta.payment_type as string) || "subscription";
    const shopId = typeof meta.shop_id === "string" ? meta.shop_id : null;

    // Commission d'affiliation (H6) : idempotente, aussi rattrapée quand le webhook a déjà validé le paiement.
    const awardAffiliateCommission = async () => {
      try {
        if (payment?.id) {
          await supabase.rpc("process_affiliate_commission_for_payment", { p_payment_id: payment.id });
        }
      } catch (affErr) {
        console.warn("Affiliate commission process error (non-fatal):", affErr);
      }
    };

    // Formation : apply_course_purchase n'agit qu'une fois, on peut l'appeler à chaque vérification.
    const applyCourse = async (status: string) => {
      const { data: result, error: applyError } = await supabase.rpc("apply_course_purchase", { p_payment_id: payment.id });
      const applied = !applyError && result?.success === true;
      if (!applied) console.error("apply_course_purchase failed (verify-payment):", { applyError, result });
      return new Response(JSON.stringify({ success: applied, status, applied, course_id: meta.course_id ?? null }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    };
    if (payment.status === "completed" && paymentType === "course_purchase") {
      return await applyCourse("completed");
    }

    if (payment.status === "completed" && paymentType !== "shop_activation" && paymentType !== "commission_payment" && paymentType !== "shop_subscription") {
      await awardAffiliateCommission();
      return new Response(JSON.stringify({ success: true, status: "completed", alreadyApplied: true }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (payment.status === "completed" && paymentType === "shop_activation" && shopId) {
      await supabase.rpc("apply_shop_activation", {
        p_shop_id: shopId,
        p_user_id: payment.user_id,
        p_amount: Number(payment.amount) || 0,
        p_transaction_reference: payment.transaction_id || reference,
        p_payment_method: "geniuspay",
      });
      return new Response(JSON.stringify({ success: true, status: "completed", applied: true, shop_id: shopId }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (payment.status === "completed" && paymentType === "commission_payment" && shopId) {
      await supabase.rpc("apply_commission_payment", {
        p_shop_id: shopId,
        p_amount: Number(payment.amount) || 0,
        p_transaction_reference: payment.transaction_id || reference,
        p_created_by: payment.user_id,
        p_payment_method: payment.payment_method || "geniuspay",
        p_notes: "Paiement en ligne via GeniusPay",
      });
      return new Response(JSON.stringify({ success: true, status: "completed", applied: true, shop_id: shopId }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (payment.status === "completed" && paymentType === "shop_subscription" && shopId) {
      const plan = (meta.plan as string) || "starter";
      const { data: subResult, error: subError } = await supabase.rpc("apply_shop_subscription", {
        p_shop_id: shopId,
        p_user_id: payment.user_id,
        p_plan: plan,
        p_amount: Number(payment.amount) || 0,
        p_transaction_reference: payment.transaction_id || reference,
        p_payment_method: payment.payment_method || "geniuspay",
        p_billing_cycle: (meta.billing_cycle as string) || null,
      });
      if (subError || subResult?.success === false) {
        // Payé mais non appliqué : ne pas annoncer un succès (l'écran réessaiera, l'appel est idempotent)
        console.error("apply_shop_subscription failed (verify-payment):", { subError, subResult });
        return new Response(JSON.stringify({ success: false, status: "completed", applied: false, error: "subscription_not_applied" }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      await awardAffiliateCommission();
      return new Response(JSON.stringify({ success: true, status: "completed", applied: true, shop_id: shopId }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Interroger GeniusPay
    const apiKey = Deno.env.get("GENIUSPAY_API_KEY");
    const apiSecret = Deno.env.get("GENIUSPAY_API_SECRET");
    if (!apiKey || !apiSecret) {
      return new Response(JSON.stringify({ success: false, error: "Passerelle non configurée" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const gatewayReference = payment.transaction_id || reference;
    const resp = await fetch(`${GENIUSPAY_API_URL}/payments/${gatewayReference}`, {
      method: "GET",
      headers: { "X-API-Key": apiKey, "X-API-Secret": apiSecret },
    });
    const json: any = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      console.error("GeniusPay verify error:", resp.status, json);
      return new Response(JSON.stringify({ success: false, status: payment.status, error: "Vérification échouée" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const remote = json.data || json;
    const remoteStatus = remote?.status;
    console.log("verify-payment", { reference, gatewayReference, remoteStatus });

    if (remoteStatus !== "completed" && remoteStatus !== "paid") {
      return new Response(JSON.stringify({ success: true, status: remoteStatus || payment.status }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Marquer payé + créditer (mêmes règles que le webhook)
    // Réservation atomique : seul l'appel qui fait passer le paiement à « completed » peut
    // créditer les packs et activer l'abonnement utilisateur (course avec le webhook GeniusPay).
    const { data: claimedRows, error: claimError } = await supabase.from("payments").update({
      status: "completed",
      payment_method: remote?.payment_method || remote?.provider || "geniuspay",
    }).eq("id", payment.id).neq("status", "completed").select("id");
    if (claimError) console.error("verify-payment claim error:", claimError);
    const paymentClaimed = (claimedRows?.length ?? 0) > 0;

    if (paymentType === "course_purchase") {
      return await applyCourse("completed");
    }

    const userId = payment.user_id;
    const creditsSize = Number(meta.credits_size || 0);

    if (paymentType === "shop_activation") {
      if (!shopId) {
        return new Response(JSON.stringify({ success: false, error: "Boutique manquante pour l'activation" }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: activationResult, error: activationError } = await supabase.rpc("apply_shop_activation", {
        p_shop_id: shopId,
        p_user_id: userId,
        p_amount: Number(payment.amount) || 0,
        p_transaction_reference: payment.transaction_id || reference,
        p_payment_method: remote?.payment_method || remote?.provider || "geniuspay",
      });
      if (activationError || activationResult?.success === false) {
        console.error("verify-payment activation failed:", { activationError, activationResult });
        return new Response(JSON.stringify({ success: false, error: "Activation échouée" }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // Notification email (best-effort, idempotent par shop)
      try {
        const { data: shopRow } = await supabase
          .from("shops").select("name, slug").eq("id", shopId).maybeSingle();
        const { data: profileRow } = await supabase
          .from("profiles").select("email").eq("id", userId).maybeSingle();
        if (profileRow?.email) {
          const shopUrl = shopRow?.slug ? `${APP_URL}/shop/${shopRow.slug}` : undefined;
          await supabase.functions.invoke("send-transactional-email", {
            body: {
              templateName: "shop-activation",
              recipientEmail: profileRow.email,
              idempotencyKey: `shop-activation-success-${shopId}`,
              templateData: { mode: "activated", shopName: shopRow?.name || "votre boutique", shopUrl },
            },
          });
        }
      } catch (e) {
        console.warn("shop-activation email (verify-payment) failed:", e);
      }
    } else if (paymentType === "commission_payment" && shopId) {
      await supabase.rpc("apply_commission_payment", {
        p_shop_id: shopId,
        p_amount: Number(payment.amount) || 0,
        p_transaction_reference: payment.transaction_id || reference,
        p_created_by: userId,
        p_payment_method: remote?.payment_method || remote?.provider || "geniuspay",
        p_notes: "Paiement en ligne via GeniusPay",
      });
      try {
        const { data: shopRow } = await supabase
          .from("shops").select("business_name, slug, shop_payment_status, commission_balance_due").eq("id", shopId).maybeSingle();
        const { data: profileRow } = await supabase
          .from("profiles").select("email").eq("id", userId).maybeSingle();
        if (profileRow?.email) {
          const unlocked = !shopRow || shopRow.shop_payment_status === "active" || shopRow.shop_payment_status === "STORE_ACTIVE" || Number(shopRow.commission_balance_due || 0) <= 0;
          const shopUrl = shopRow?.slug ? `${APP_URL}/shop/${shopRow.slug}` : undefined;
          await supabase.functions.invoke("send-transactional-email", {
            body: {
              templateName: "commission-payment",
              recipientEmail: profileRow.email,
              idempotencyKey: `commission-payment-${payment.transaction_id || reference}-${Math.round(Number(payment.amount) || 0)}`,
              templateData: {
                shopName: shopRow?.business_name || "votre boutique",
                amount: Number(payment.amount) || 0,
                shopUrl,
                unlocked,
              },
            },
          });
        }
      } catch (e) {
        console.warn("commission-payment email (verify-payment) failed:", e);
      }
    } else if (paymentType === "shop_subscription" && shopId) {
      const plan = (meta.plan as string) || "starter";
      const { data: subResult, error: subError } = await supabase.rpc("apply_shop_subscription", {
        p_shop_id: shopId,
        p_user_id: userId,
        p_plan: plan,
        p_amount: Number(payment.amount) || 0,
        p_transaction_reference: payment.transaction_id || reference,
        p_payment_method: remote?.payment_method || remote?.provider || "geniuspay",
        p_billing_cycle: (meta.billing_cycle as string) || null,
      });
      if (subError || subResult?.success === false) {
        console.error("apply_shop_subscription failed (verify-payment):", { subError, subResult });
        return new Response(JSON.stringify({ success: false, status: "completed", applied: false, error: "subscription_not_applied" }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    } else if (paymentType === "credits" && creditsSize > 0) {
      if (!paymentClaimed) {
        return new Response(JSON.stringify({ success: true, status: "completed", alreadyApplied: true }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: profile } = await supabase
        .from("profiles").select("purchased_credits, has_showcase_access").eq("id", userId).single();
      const newTotal = (profile?.purchased_credits || 0) + creditsSize;
      const enableShowcase = creditsSize >= 50 || profile?.has_showcase_access;
      await supabase.from("profiles").update({
        purchased_credits: newTotal, has_showcase_access: enableShowcase,
      }).eq("id", userId);
      await supabase.from("credit_purchases").insert({
        user_id: userId, pack_size: creditsSize,
        pack_price: Number(payment.amount) || 0, credits_added: creditsSize,
      });
    } else {
      // Abonnement : appliqué AVANT la réservation du paiement (idempotent par référence), pour qu'une tentative
      // échouée soit rejouée au lieu d'être écartée parce que le paiement est déjà « completed ».
      const plan = (meta.plan as string) || "pro_monthly";
      const { data: subResult, error: subError } = await supabase.rpc("apply_shop_subscription", {
        p_shop_id: shopId,
        p_user_id: userId,
        p_plan: plan,
        p_amount: Number(payment.amount) || 0,
        p_transaction_reference: payment.transaction_id || reference,
        p_payment_method: remote?.payment_method || remote?.provider || "geniuspay",
        p_billing_cycle: (meta.billing_cycle as string) || null,
      });
      if (subError || subResult?.success === false) {
        console.error("apply_shop_subscription failed (verify-payment):", { subError, subResult });
        return new Response(JSON.stringify({ success: false, status: "completed", applied: false, error: "subscription_not_applied" }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      // apply_shop_subscription a déjà écrit la ligne `subscriptions` avec la vraie échéance (30 ou 365 jours)
      if (!paymentClaimed) {
        await awardAffiliateCommission();
        return new Response(JSON.stringify({ success: true, status: "completed", alreadyApplied: true }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    await awardAffiliateCommission();

    return new Response(JSON.stringify({ success: true, status: "completed", applied: true, shop_id: shopId }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("verify-payment error:", err);
    return new Response(JSON.stringify({ success: false, error: "Erreur lors de la vérification du paiement." }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});