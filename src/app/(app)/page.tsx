import { redirect } from "next/navigation";

/** L'accueil, pour tout le monde : l'agenda des événements. */
export default async function Home({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const sp = await searchParams;
  if (sp.code) redirect(`/auth/retour?code=${encodeURIComponent(sp.code)}`);
  redirect("/semaine");
}
