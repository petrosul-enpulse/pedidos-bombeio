import { redirect } from "next/navigation";
import { platformConfigured } from "@/lib/platform/config";

export default function HomePage() {
  redirect(platformConfigured() ? "/acesso" : "/demo");
}
