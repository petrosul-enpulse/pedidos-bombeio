import "server-only";
import { cache } from "react";
import { createPlatformServerClient } from "./server";
import { resolveIdentity } from "./identity";

// React cache is scoped to a single server render. Layouts and pages share
// the same verified Auth response and membership checks during navigation.
export const getRequestClient = cache(createPlatformServerClient);

export const getRequestUser = cache(async () => {
  const supabase = await getRequestClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const user = !error && claims?.sub
    ? { id: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined }
    : null;
  return { supabase, user, error };
});

export const getRequestIdentity = cache(async () => {
  const { supabase, user } = await getRequestUser();
  return user ? resolveIdentity(supabase, user.id) : null;
});
