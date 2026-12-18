import "server-only";
import { cache } from "react";
import { createPlatformServerClient } from "./server";
import { resolveIdentity } from "./identity";

// React cache is scoped to a single server render. Layouts and pages share
// the same verified Auth response and membership checks during navigation.
export const getRequestClient = cache(createPlatformServerClient);

export const getRequestUser = cache(async () => {
  const supabase = await getRequestClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  return { supabase, user: error ? null : user, error };
});

export const getRequestIdentity = cache(async () => {
  const { supabase, user } = await getRequestUser();
  return user ? resolveIdentity(supabase, user.id) : null;
});
