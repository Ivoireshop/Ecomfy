// Tables des devises, absentes des types Supabase générés.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type CurrencyRow = {
  code: string;
  label: string;
  xof_per_unit: number | null;
  is_active: boolean;
  rate_updated_at: string;
};

type Table<Row> = { Row: Row; Insert: Partial<Row>; Update: Partial<Row>; Relationships: [] };

type CurrencyDatabase = {
  public: {
    Tables: {
      currency_settings: Table<{ id: boolean; enabled: boolean }>;
      display_currencies: Table<CurrencyRow>;
    };
    Views: Record<never, never>;
    Functions: Record<never, never>;
  };
};

export const currencyDb = supabase as unknown as SupabaseClient<CurrencyDatabase>;
