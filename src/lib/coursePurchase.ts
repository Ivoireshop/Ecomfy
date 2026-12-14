import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { readFunctionError } from "@/lib/functionError";

// RPC de la migration 20261210120000, absente des types générés.
const db = supabase as unknown as SupabaseClient;

export interface CourseCheckoutInfo {
  online: boolean;
  reason: "not_found" | "already_access" | "free" | "not_platform" | "currency" | "min_amount" | null;
  title?: string;
  price?: number;
  currency?: string;
}

/** Dit si la formation s'achète en ligne par le compte courant, et à quel prix. */
export async function courseCheckoutInfo(courseId: string): Promise<CourseCheckoutInfo> {
  const { data, error } = await db.rpc("course_checkout_info", { p_course_id: courseId });
  if (error) throw error;
  return data as CourseCheckoutInfo;
}

/** Ouvre un paiement Ecomfy Pay et renvoie l'adresse de la page de paiement. Le prix est revérifié côté serveur. */
export async function startCoursePurchase(courseId: string, userId: string, price: number): Promise<string> {
  const { data, error } = await supabase.functions.invoke("process-payment", {
    body: { amount: price, user_id: userId, payment_type: "course_purchase", course_id: courseId },
  });
  if (error) throw new Error(await readFunctionError(error, data, "Le paiement n'a pas pu être lancé."));
  const url = data?.checkout_url || data?.payment_url;
  if (!data?.success || !url) throw new Error(data?.error || "Le paiement n'a pas pu être lancé.");
  return url as string;
}
