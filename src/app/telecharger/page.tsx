import Image from "next/image";
import { InstallGuide } from "./install-guide";

export const metadata = { title: "Installer l'appli" };

const LINK = "https://bohemia-os.vercel.app/telecharger";

/** Page publique : installer Bohemia OS sur son téléphone (iPhone ou Android). */
export default function Telecharger() {
  return (
    <main className="mx-auto min-h-screen max-w-md bg-ivory px-4 py-8">
      <div className="mb-6 flex flex-col items-center text-center">
        <Image src="/icon-192.png" alt="Bohemia" width={88} height={88} className="rounded-3xl shadow-card" />
        <h1 className="mt-4 text-3xl font-bold">L&apos;appli Bohemia sur votre téléphone</h1>
        <p lang="ar" dir="rtl" className="mt-1 text-lg text-ink-500">تطبيق Bohemia فالتليفون ديالك</p>
      </div>
      <InstallGuide link={LINK} />
      <a href="/connexion" className="mt-6 block text-center text-base font-semibold underline">Se connecter · الدخول</a>
    </main>
  );
}
