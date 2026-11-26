import { redirect } from "next/navigation";
import { platformConfigured } from "@/lib/platform/config";

export default function HomePage() {
  redirect(process.env.NODE_ENV === "development" && !platformConfigured()
    ? "/demo"
    : "/acesso");
}
