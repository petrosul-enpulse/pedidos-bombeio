import type { SupabaseClient } from "@supabase/supabase-js";
import { PLATFORM_SCHEMA } from "./config";

/** Fails closed if the schema or RPC is unavailable. */
export async function internalCodeVerified(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.schema(PLATFORM_SCHEMA)
    .rpc("codigo_interno_verificado");
  if (error) throw new Error("Não foi possível verificar o código da Central.");
  return data === true;
}

export async function revokeInternalCode(supabase: SupabaseClient): Promise<void> {
  const { error } = await supabase.schema(PLATFORM_SCHEMA)
    .rpc("revogar_codigo_interno");
  if (error) throw new Error("Não foi possível encerrar o acesso à Central.");
}
