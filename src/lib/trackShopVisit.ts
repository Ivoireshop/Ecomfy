// Enregistrement d'une visite de boutique. Le pays vient d'Apache (/geo.txt, voir geoCountry.ts) : l'Edge Function
// ne reçoit jamais d'en-tête de pays de la part de Supabase. Sans pays connu, le champ est omis (la fonction écrit
// « Unknown »). Tir et oubli : un échec ne gêne jamais l'affichage.

import { supabase } from "@/integrations/supabase/client";
import { fetchVisitorCountry } from "@/lib/geoCountry";

export interface ShopVisitBody {
  shop_id: string;
  product_id?: string;
  session_id: string;
  referrer: string;
  page_path: string;
  url_search: string;
}

export function trackShopVisit(body: ShopVisitBody): void {
  void fetchVisitorCountry()
    .then((visitor_country) =>
      supabase.functions.invoke("track-shop-visit", { body: visitor_country ? { ...body, visitor_country } : body }),
    )
    .then(() => {}, () => {});
}
