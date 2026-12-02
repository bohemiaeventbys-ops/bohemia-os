import { redirect } from "next/navigation";

/** L'accueil, pour tout le monde : l'agenda des événements de la semaine. */
export default function Home() {
  redirect("/semaine");
}
