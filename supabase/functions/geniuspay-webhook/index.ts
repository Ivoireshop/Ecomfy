import { serveCors } from "../_shared/http.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { APP_URL } from "../_shared/email-sender.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-signature, x-webhook-timestamp, x-webhook-event, x-webhook-environment, x-webhook-delivery",
};

// HMAC-SHA256(timestamp + "." + json_payload) -> hex
async function computeSignature(secret: string, data: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

serveCors("server", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Always return 200 with JSON body to acknowledge receipt — GeniusPay won't retry on 4xx repeatedly
  const ack = (body: Record<string, unknown>, log = false, status = 200) => {
    if (log) console.log("Webhook ack:", body);
    return new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  };

  try {
    const secret = Deno.env.get("GENIUSPAY_WEBHOOK_SECRET");
    if (!secret) {
      // 500 (comme ecomfy-pay-webhook) : panne de configuration de notre côté, le fournisseur réessaiera
      // une fois le secret défini au lieu de considérer l'événement livré.
      console.error("GENIUSPAY_WEBHOOK_SECRET not configured");
      return ack({ success: false, error: "Webhook secret not configured" }, false, 500);
    }

    const rawBody = await req.text();
    const signature = req.headers.get("X-Webhook-Signature") || req.headers.get("x-webhook-signature") || "";
    const timestamp = req.headers.get("X-Webhook-Timestamp") || req.headers.get("x-webhook-timestamp") || "";
    const eventHeader = req.headers.get("X-Webhook-Event") || req.headers.get("x-webhook-event") || "";

    if (!signature || !timestamp) {
      console.warn("Missing webhook signature/timestamp headers");
      return ack({ success: false, error: "Missing signature headers" });
    }

    // Replay protection (5 min window)
    const tsNum = parseInt(timestamp, 10);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
      console.warn("Webhook timestamp outside tolerance:", timestamp);
      return ack({ success: false, error: "Timestamp out of range" });
    }

    const expected = await computeSignature(secret, `${timestamp}.${rawBody}`);
    if (!timingSafeEqual(expected, signature)) {
      console.warn("Invalid webhook signature", {
        received: signature.slice(0, 12) + "...",
        expected: expected.slice(0, 12) + "...",
      });
      return ack({ success: false, error: "Invalid signature" });
    }

    let payload: any;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return ack({ success: false, error: "Invalid JSON" });
    }

    const event = payload?.event || eventHeader;
    const data = payload?.data || {};
    const reference: string | undefined = data?.reference;
    const status: string | undefined = data?.status;
    const metadata = data?.metadata || {};

    // GeniusPay n'a qu'une URL de webhook par compte : les paiements clients d'Ecomfy Pay (table ecomfy_payments)
    // sont transmis tels quels (corps brut + en-têtes signés) à ecomfy-pay-webhook, qui vérifie la signature,
    // confirme auprès de l'opérateur et crédite le portefeuille. Cette fonction ne les traite pas.
    // Les retraits (payout.*, withdrawal.*, transfer.*) suivent le même chemin : ecomfy-pay-webhook clôture le retrait
    // (finalize_withdrawal). Même motif que GeniusPayConnector.parseWebhook, qui décide de ce qui est un retrait.
    const isWithdrawalEvent = /^(payout|withdrawal|transfer)\./.test(String(event || "").toLowerCase());
    if (
      isWithdrawalEvent ||
      metadata?.type === "ecomfy_pay_customer_order" ||
      String(metadata?.internal_reference || "").startsWith("ECM-PAY-")
    ) {
      try {
        const fwd = await fetch(
          `${Deno.env.get("SUPABASE_URL")}/functions/v1/ecomfy-pay-webhook?provider=geniuspay`,
          {
            method: "POST",
            headers: {
              "Content-Type": req.headers.get("content-type") || "application/json",
              "X-Webhook-Signature": signature,
              "X-Webhook-Timestamp": timestamp,
              "X-Webhook-Event": eventHeader,
              ...(req.headers.get("x-webhook-delivery") ? { "X-Webhook-Delivery": req.headers.get("x-webhook-delivery")! } : {}),
            },
            body: rawBody,
          },
        );
        const fwdBody = await fwd.text();
        console.log("Forwarded to ecomfy-pay-webhook:", { reference, status: fwd.status });
        // Le code de retour est repris tel quel : un 5xx fait réessayer GeniusPay.
        return new Response(fwdBody, {
          status: fwd.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } catch (e) {
        console.error("Forward to ecomfy-pay-webhook failed:", e);
        return ack({ success: false, error: "Forward failed" }, false, 502);
      }
    }
    const amountPaid = Number(data?.amount) || 0;
    const currency: string = (data?.currency || "XOF").toUpperCase();
    const deliveryId =
      req.headers.get("X-Webhook-Delivery") ||
      req.headers.get("x-webhook-delivery") ||
      payload?.id ||
      data?.id ||
      `${reference || "noref"}:${event || "noevt"}:${timestamp}`;

    // Déclaré au niveau du handler : utilisé après le bloc d'upsert du paiement (H7)
    const isConfirmedPayment = event === "payment.success" || status === "completed" || status === "paid";
    // Vrai uniquement si un paiement local existe et a passé les contrôles anti-fraude
    let isCoursePurchase = false;
    let localPaymentValidated = false;
    // Vrai si CET appel a fait passer le paiement à « completed » (premier à le confirmer)
    let paymentClaimed = false;
    // Id du paiement local retrouvé et contrôlé : sert à générer la commission d'affiliation (H6)
    let validatedPaymentId: string | null = null;

    // Commission d'affiliation : idempotente et réservée au serveur. Appelée ici et non seulement
    // depuis verify-payment, qui n'est joué que si le client revient sur le site.
    const awardAffiliateCommission = async () => {
      if (!validatedPaymentId) return;
      try {
        const { error: affErr } = await supabase.rpc("process_affiliate_commission_for_payment", {
          p_payment_id: validatedPaymentId,
        });
        if (affErr) console.warn("Affiliate commission error (non-fatal):", affErr);
      } catch (e) {
        console.warn("Affiliate commission failed (non-fatal):", e);
      }
    };

    console.log("GeniusPay webhook:", { event, reference, status, environment: payload?.environment });

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // ───── IDEMPOTENCE: refuse same (provider, event_id) twice ─────
    try {
      const { error: dupErr } = await supabase.from("webhook_events").insert({
        provider: "geniuspay",
        event_id: String(deliveryId),
        event_type: event,
        reference: reference || null,
        amount: amountPaid,
        currency,
        payload,
      });
      if (dupErr) {
        // 23505 = unique_violation → already processed
        if ((dupErr as any).code === "23505") {
          console.log("Duplicate webhook ignored:", { deliveryId, reference, event });
          return ack({ success: true, duplicate: true, event, reference }, true);
        }
        console.warn("webhook_events insert error (non-blocking):", dupErr);
      }
    } catch (e) {
      console.warn("Idempotence check failed (non-blocking):", e);
    }

    // Remboursement : annule la commission d'affiliation non versée de ce paiement (H6).
    // Fait avant les contrôles ci-dessous, qui renvoient tôt pour un paiement déjà « completed ».
    if (event === "payment.refunded" && reference) {
      try {
        const { data: refundedPayment } = await supabase
          .from("payments")
          .select("id")
          .eq("transaction_id", reference)
          .maybeSingle();
        if (refundedPayment?.id) {
          const { error: reverseErr } = await supabase.rpc("reverse_affiliate_commission_for_payment", {
            p_payment_id: refundedPayment.id,
          });
          if (reverseErr) console.warn("Affiliate commission reversal error (non-fatal):", reverseErr);
          const { error: courseReverseErr } = await supabase.rpc("reverse_course_purchase", { p_payment_id: refundedPayment.id });
          if (courseReverseErr) console.error("reverse_course_purchase failed:", courseReverseErr);
        }
      } catch (e) {
        console.warn("Affiliate commission reversal failed (non-fatal):", e);
      }
    }

    // Always upsert/log the payment record by reference
    if (reference) {
      try {
        const { data: existing } = await supabase
          .from("payments")
          .select("id, status, amount, currency, user_id, metadata")
          .eq("transaction_id", reference)
          .maybeSingle();

        let paymentToUpdate = existing;
        if (!paymentToUpdate && metadata?.order_id) {
          const { data: existingByOrderId } = await supabase
            .from("payments")
            .select("id, status, amount, currency, user_id, metadata")
            .contains("metadata", { order_id: metadata.order_id })
            .maybeSingle();
          paymentToUpdate = existingByOrderId;
        }

        // ───── ANTI-FRAUDE: vérifier la cohérence avec le paiement initial ─────
        if (paymentToUpdate) {
          // 1) Déjà completed → ne pas recréditer
          if (paymentToUpdate.status === "completed") {
            const existingMeta = (paymentToUpdate.metadata || {}) as Record<string, unknown>;
            const exemptType = existingMeta.payment_type === "shop_activation"
              || existingMeta.payment_type === "commission_payment"
              || existingMeta.payment_type === "shop_subscription"
              || existingMeta.payment_type === "course_purchase";
            if (!exemptType) {
              console.log("Payment already completed, skipping re-credit:", reference);
              // Rattrape une commission manquée lors d'un passage précédent (idempotent)
              if (isConfirmedPayment) {
                validatedPaymentId = paymentToUpdate.id;
                await awardAffiliateCommission();
              }
              return ack({ success: true, alreadyCompleted: true, reference }, true);
            }
          }
          // 2) Montant doit correspondre (tolérance 1 unité pour arrondi)
          if (
            (isConfirmedPayment || status === "success") &&
            paymentToUpdate.amount != null &&
            Math.abs(Number(paymentToUpdate.amount) - amountPaid) > 1
          ) {
            console.error("Amount mismatch — possible fraud:", {
              reference,
              expected: paymentToUpdate.amount,
              received: amountPaid,
            });
            return ack({ success: false, error: "Amount mismatch", reference }, true);
          }
          // 3) Devise doit correspondre
          if (
            paymentToUpdate.currency &&
            paymentToUpdate.currency.toUpperCase() !== currency
          ) {
            console.error("Currency mismatch — possible fraud:", {
              reference,
              expected: paymentToUpdate.currency,
              received: currency,
            });
            return ack({ success: false, error: "Currency mismatch", reference }, true);
          }
          // 4) user_id metadata doit correspondre au paiement initial
          if (
            metadata?.user_id &&
            paymentToUpdate.user_id &&
            paymentToUpdate.user_id !== metadata.user_id
          ) {
            console.error("User mismatch — possible fraud:", {
              reference,
              expected: paymentToUpdate.user_id,
              received: metadata.user_id,
            });
            return ack({ success: false, error: "User mismatch", reference }, true);
          }
          localPaymentValidated = true;
          // Formation : le type vient de NOTRE ligne (jamais du seul retour passerelle), et ses métadonnées sont
          // conservées, dont course_applied_at qui empêche d'ouvrir deux fois l'accès.
          const localMeta = (paymentToUpdate.metadata || {}) as Record<string, unknown>;
          if (localMeta.payment_type === "course_purchase") isCoursePurchase = true;
          validatedPaymentId = paymentToUpdate.id;
        }

        const paymentRow = {
          user_id: metadata.user_id || null,
          payment_method: data?.payment_method || data?.provider || "geniuspay",
          amount: amountPaid,
          currency,
          transaction_id: reference,
          status: isConfirmedPayment ? "completed" :
                  event === "payment.failed" ? "failed" :
                  event === "payment.cancelled" ? "cancelled" :
                  event === "payment.expired" ? "expired" :
                  event === "payment.refunded" ? "refunded" : (status || "pending"),
          metadata: isCoursePurchase
            ? { ...(metadata || {}), ...((paymentToUpdate?.metadata || {}) as Record<string, unknown>) }
            : metadata,
        };

        if (paymentToUpdate) {
          // Réservation atomique : seul l'appel qui fait passer le paiement à « completed »
          // peut créditer les packs et activer l'abonnement utilisateur (verify-payment et
          // reconcile-pending-payments appliquent la même règle).
          let paymentUpdate = supabase.from("payments").update(paymentRow).eq("id", paymentToUpdate.id);
          if (isConfirmedPayment) paymentUpdate = paymentUpdate.neq("status", "completed");
          const { data: updatedRows, error: updateErr } = await paymentUpdate.select("id");
          if (updateErr) console.error("Failed to update payment row:", updateErr);
          paymentClaimed = isConfirmedPayment && (updatedRows?.length ?? 0) > 0;
        } else if (paymentRow.user_id) {
          await supabase.from("payments").insert(paymentRow);
        }
      } catch (e) {
        console.error("Failed to upsert payment row:", e);
      }
    }

    // Helper: Envoi CAPI Meta Serveur lors d'un paiement de commande validé
    const triggerServerSidePurchaseCapi = async (ordId: string, shpId: string) => {
      try {
        // Ici on n'écrit plus dans `orders` : l'ancienne écriture visait une colonne « status » qui n'existe pas (elle échouait
        // sans bruit) et le montant n'est pas comparé à la commande dans cette branche. Les paiements clients d'Ecomfy Pay
        // passent par ecomfy-pay-webhook (confirm_ecomfy_payment), seul à marquer une commande payée.
        const effectiveOrderId = metadata?.order_number || ordId;
        await supabase.functions.invoke("track-conversion", {
          body: {
            shop_id: shpId,
            event: "Purchase",
            event_id: `ord_${String(effectiveOrderId).replace(/[^a-zA-Z0-9_-]/g, "_")}`,
            event_source_url: "https://ecomfy.cloud/pay-webhook",
            user_agent: "GeniusPay-Webhook/Server",
            payload: {
              value: amountPaid,
              currency,
              order_id: String(effectiveOrderId),
              email: metadata?.customer_email || metadata?.email,
              phone: metadata?.customer_phone || metadata?.phone,
              first_name: metadata?.customer_name || metadata?.name,
              fbp: metadata?.fbp,
              fbc: metadata?.fbc,
            },
          },
        });
        console.log("CAPI Purchase event triggered server-side for order:", effectiveOrderId);
      } catch (e) {
        console.warn("triggerServerSidePurchaseCapi non-blocking error:", e);
      }
    };

    if (isConfirmedPayment && (metadata?.order_id || metadata?.order_number) && metadata?.shop_id) {
      void triggerServerSidePurchaseCapi(metadata.order_id || metadata.order_number, metadata.shop_id);
    }

    // Attributions (activation, abonnement, crédits, commissions) : uniquement pour un succès avéré
    // et un paiement local retrouvé dont montant, devise et utilisateur ont été vérifiés.
    if (!isConfirmedPayment) {
      return ack({ success: true, ignored: "not_a_success_event", event, status, reference }, true);
    }
    if (!localPaymentValidated) {
      console.warn("Confirmed webhook without matching local payment, nothing credited", { reference });
      return ack({ success: false, error: "no_matching_local_payment", reference }, true);
    }

    if (isCoursePurchase) {
      const { data: courseResult, error: courseError } = await supabase.rpc("apply_course_purchase", {
        p_payment_id: validatedPaymentId,
      });
      if (courseError || courseResult?.success === false) {
        // Payé mais accès non ouvert : verify-payment et la réconciliation le rejouent.
        console.error("apply_course_purchase failed:", { courseError, courseResult, reference });
        return ack({ success: false, error: "course_access_failed", reference }, true, 500);
      }
      return ack({ success: true, applied: true, reference }, true);
    }

    const userId = metadata?.user_id;
    const paymentType = metadata?.payment_type || "subscription";
    const creditsSize = Number(metadata?.credits_size || 0);
    const promoCodeId = metadata?.promo_code_id;
    const discountPct = Number(metadata?.discount_percentage || 0);

    if (!userId) {
      console.warn("No user_id in metadata, cannot credit user", { reference });
      return ack({ success: true, warning: "no user_id in metadata" });
    }

    if (paymentType === "shop_activation") {
      const shopId = metadata?.shop_id;
      if (!shopId) {
        console.warn("shop_activation without shop_id metadata", { reference });
        return ack({ success: false, error: "missing shop_id", reference }, true);
      }
      const { data: activationResult, error: activationError } = await supabase.rpc("apply_shop_activation", {
        p_shop_id: shopId,
        p_user_id: userId,
        p_amount: amountPaid,
        p_transaction_reference: reference || null,
        p_payment_method: data?.payment_method || data?.provider || "geniuspay",
      });
      if (activationError || activationResult?.success === false) {
        console.error("Shop activation failed", { activationError, activationResult, shopId, userId, reference });
        return ack({ success: false, error: "activation_failed", reference }, true);
      }
      console.log("Shop activated for", userId, activationResult);
      // Notification email (best-effort)
      try {
        const { data: shopRow } = await supabase
          .from("shops")
          .select("name, slug")
          .eq("id", shopId)
          .maybeSingle();
        const { data: profileRow } = await supabase
          .from("profiles")
          .select("email")
          .eq("id", userId)
          .maybeSingle();
        if (profileRow?.email) {
          const shopUrl = shopRow?.slug
            ? `${APP_URL}/shop/${shopRow.slug}`
            : undefined;
          await supabase.functions.invoke("send-transactional-email", {
            body: {
              templateName: "shop-activation",
              recipientEmail: profileRow.email,
              idempotencyKey: `shop-activation-success-${shopId}`,
              templateData: {
                mode: "activated",
                shopName: shopRow?.name || "votre boutique",
                shopUrl,
              },
            },
          });
        }
      } catch (e) {
        console.warn("shop-activation success email failed:", e);
      }
    } else if (paymentType === "commission_payment") {
      const shopId = metadata?.shop_id;
      if (shopId) {
        const { data: commissionResult, error: commissionError } = await supabase.rpc("apply_commission_payment", {
          p_shop_id: shopId,
          p_amount: amountPaid,
          p_transaction_reference: reference || null,
          p_created_by: userId,
          p_payment_method: data?.payment_method || data?.provider || "geniuspay",
          p_notes: "Paiement en ligne via GeniusPay",
        });
        if (commissionError) {
          console.error("apply_commission_payment failed:", commissionError);
        } else {
          console.log(`Commission paid ${amountPaid} for shop ${shopId}`, commissionResult);
          // Best-effort unlock confirmation email
          try {
            const { data: shopRow } = await supabase
              .from("shops")
              .select("business_name, slug, shop_payment_status, commission_balance_due")
              .eq("id", shopId)
              .maybeSingle();
            const { data: profileRow } = await supabase
              .from("profiles").select("email").eq("id", userId).maybeSingle();
            if (profileRow?.email) {
              const unlocked = !shopRow || shopRow.shop_payment_status === "active" || shopRow.shop_payment_status === "STORE_ACTIVE" || Number(shopRow.commission_balance_due || 0) <= 0;
              const shopUrl = shopRow?.slug ? `${APP_URL}/shop/${shopRow.slug}` : undefined;
              await supabase.functions.invoke("send-transactional-email", {
                body: {
                  templateName: "commission-payment",
                  recipientEmail: profileRow.email,
                  idempotencyKey: `commission-payment-${reference || shopId}-${Math.round(amountPaid)}`,
                  templateData: {
                    shopName: shopRow?.business_name || "votre boutique",
                    amount: amountPaid,
                    shopUrl,
                    unlocked,
                  },
                },
              });
            }
          } catch (e) {
            console.warn("commission-payment email failed:", e);
          }
        }
      } else {
        console.warn("commission_payment without shop_id metadata", { reference });
      }
    } else if (paymentType === "shop_subscription") {
      const shopId = metadata?.shop_id;
      const plan = (metadata?.plan as string) || "starter";
      if (!shopId) {
        console.warn("shop_subscription without shop_id metadata", { reference });
        return ack({ success: false, error: "missing shop_id", reference }, true);
      }
      const { data: subResult, error: subError } = await supabase.rpc("apply_shop_subscription", {
        p_shop_id: shopId,
        p_user_id: userId,
        p_plan: plan,
        p_amount: amountPaid,
        p_transaction_reference: reference || null,
        p_payment_method: data?.payment_method || data?.provider || "geniuspay",
        p_billing_cycle: (metadata?.billing_cycle as string) || null,
      });
      if (subError || subResult?.success === false) {
        console.error("apply_shop_subscription failed:", { subError, subResult });
        // 500 : l'abonnement est payé mais pas appliqué à la boutique, le fournisseur doit réessayer
        // (apply_shop_subscription est idempotente par référence).
        return ack({ success: false, error: "subscription_failed", reference }, true, 500);
      }
      console.log(`Shop subscription ${plan} activated for shop ${shopId}`, subResult);
    } else if (paymentType === "credits" && creditsSize > 0) {
      if (!paymentClaimed) {
        console.log("Credits already applied by another handler, skipping:", reference);
        return ack({ success: true, alreadyCompleted: true, reference }, true);
      }
      const { data: profile } = await supabase
        .from("profiles")
        .select("purchased_credits, has_showcase_access")
        .eq("id", userId)
        .single();

      const newTotal = (profile?.purchased_credits || 0) + creditsSize;
      const enableShowcase = creditsSize >= 50 || profile?.has_showcase_access;

      await supabase.from("profiles").update({
        purchased_credits: newTotal,
        has_showcase_access: enableShowcase,
      }).eq("id", userId);

      await supabase.from("credit_purchases").insert({
        user_id: userId,
        pack_size: creditsSize,
        pack_price: amountPaid,
        credits_added: creditsSize,
      });
      console.log(`Credited ${creditsSize} credits to`, userId, "total:", newTotal);
    } else {
      // Abonnement de la boutique : appliqué AVANT la réservation du paiement. Idempotent par référence, il peut donc
      // être rejoué à chaque nouvelle livraison du webhook ; si une tentative a échoué, la suivante ne doit pas être
      // écartée sous prétexte que le paiement est déjà « completed ».
      const plan = (metadata?.plan as string) || "pro_monthly";
      const { data: subResult, error: subError } = await supabase.rpc("apply_shop_subscription", {
        p_shop_id: metadata?.shop_id || null,
        p_user_id: userId,
        p_plan: plan,
        p_amount: amountPaid,
        p_transaction_reference: reference || null,
        p_payment_method: data?.payment_method || data?.provider || "geniuspay",
        p_billing_cycle: (metadata?.billing_cycle as string) || null,
      });
      if (subError || subResult?.success === false) {
        console.error("apply_shop_subscription failed:", { subError, subResult });
        return ack({ success: false, error: "subscription_failed", reference }, true, 500);
      }

      if (!paymentClaimed) {
        console.log("Subscription already applied by another handler, skipping:", reference);
        await awardAffiliateCommission();
        return ack({ success: true, alreadyCompleted: true, reference }, true);
      }
      // Subscription : apply_shop_subscription a déjà écrit la ligne `subscriptions` avec la vraie échéance (30 ou 365 jours)
      const startDate = new Date();
      const endDate = subResult?.active_until ? new Date(subResult.active_until) : new Date(startDate.getTime() + 30 * 86400000);

      // Send confirmation email
      try {
        const { data: profile } = await supabase
          .from("profiles")
          .select("email, full_name")
          .eq("id", userId)
          .single();
        if (profile?.email) {
          await supabase.functions.invoke("send-subscription-email", {
            body: {
              email: profile.email,
              full_name: profile.full_name || "Cher utilisateur",
              amount: amountPaid,
              start_date: startDate.toISOString(),
              end_date: endDate.toISOString(),
            },
          });
        }
      } catch (e) {
        console.warn("Could not send subscription email:", e);
      }
      console.log("Subscription activated for", userId);
    }

    // Increment promo usage
    if (promoCodeId) {
      try {
        const { data: promo } = await supabase
          .from("promo_codes")
          .select("code")
          .eq("id", promoCodeId)
          .single();
        if (promo?.code) {
          await supabase.rpc("increment_promo_usage", { promo_code: promo.code });
        }
      } catch (e) {
        console.warn("Promo increment failed:", e);
      }
    }

    await awardAffiliateCommission();

    return ack({ success: true, event, reference }, true);
  } catch (err) {
    console.error("Webhook handler error:", err);
    return new Response(
      JSON.stringify({ success: false, error: "Webhook error" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});