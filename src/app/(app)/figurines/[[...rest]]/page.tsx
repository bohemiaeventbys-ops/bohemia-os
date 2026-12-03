import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// Les figurines sont rangées dans le stock, catégorie « Figurines polypro » (thèmes, Prénoms, Pancartes stands).
export default async function FigurinesRedirect() {
  const supabase = await createClient();
  const { data } = await supabase.from("stock_categories").select("id").eq("name", "Figurines polypro").maybeSingle();
  redirect(data?.id ? `/stock?cat=${data.id}` : "/stock");
}
