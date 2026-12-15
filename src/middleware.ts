import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseAnonKey, supabaseUrl } from "@/lib/supabase/env";

const PUBLIC_PATHS = ["/connexion", "/telecharger", "/installation", "/kiosque", "/validation", "/suivi", "/newsletter", "/hors-ligne", "/sw-terrain.js", "/mot-de-passe-oublie", "/auth", "/api/commande-site"];
const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Windows Phone|webOS|BlackBerry/i;

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Le pointage n'est jamais accessible depuis un téléphone ou une tablette.
  if (pathname.startsWith("/kiosque") && MOBILE_UA.test(request.headers.get("user-agent") ?? "")) {
    const url = request.nextUrl.clone();
    url.pathname = "/pointage-ordinateur";
    return NextResponse.rewrite(url);
  }

  // Configuration incomplète : on l'explique clairement au lieu de planter.
  const missing = [
    !/^(https:\/\/.+\.supabase\.co|http:\/\/(127\.0\.0\.1|localhost):\d+)$/.test(supabaseUrl()) && "NEXT_PUBLIC_SUPABASE_URL",
    !supabaseAnonKey() && "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() && "SUPABASE_SERVICE_ROLE_KEY",
  ].filter(Boolean) as string[];
  if (missing.length) return configError(missing);

  let response = NextResponse.next({ request });
  const supabase = createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  let user: unknown = null;
  try {
    // getClaims : vérifie la connexion sur place quand c'est possible (clés de signature Supabase),
    // sinon demande à Supabase comme avant. Même sécurité, moins d'attente à chaque page.
    const { data } = await supabase.auth.getClaims();
    user = data?.claims?.sub ? data.claims : null;
  } catch {
    user = null; // Supabase injoignable : on traite comme « non connecté ».
  }

  // Lien « mot de passe oublié » renvoyé sur l'accueil : on le fait suivre
  if (pathname === "/" && request.nextUrl.searchParams.get("code")) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/retour";
    return NextResponse.redirect(url);
  }
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/")) || pathname === "/pointage-ordinateur";
  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/connexion";
    url.search = pathname !== "/" ? `?suite=${encodeURIComponent(pathname)}` : "";
    return NextResponse.redirect(url);
  }
  // Double vérification : un compte qui l'a activée doit taper son code (application d'authentification)
  // avant d'ouvrir quoi que ce soit, y compris les liens directs, PDF et exports.
  // (lu dans la session déjà présente : pas d'appel réseau en plus ; rien à faire si la session est déjà au niveau 2)
  if (user && !isPublic && (user as { aal?: string }).aal !== "aal2") {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
      if (pathname.startsWith("/api/")) return new NextResponse("Code de vérification requis", { status: 401 });
      const url = request.nextUrl.clone();
      url.pathname = "/connexion/verification";
      url.search = `?suite=${encodeURIComponent(pathname + request.nextUrl.search)}`;
      return NextResponse.redirect(url);
    }
  }
  return response;
}

function configError(missing: string[]) {
  const items = missing.map((m) => `<li><code>${m}</code></li>`).join("");
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BOHEMIA OS : configuration</title></head>
<body style="font-family:system-ui,sans-serif;background:#F7F2EB;color:#2b2420;padding:24px;max-width:560px;margin:auto">
<h1 style="font-size:22px">Configuration à compléter</h1>
<p>Le site ne trouve pas ces clés (ou elles sont mal copiées) :</p><ul>${items}</ul>
<p>Ajoutez-les dans l'hébergeur (Vercel : Settings → Environment Variables), puis relancez un déploiement (Deployments → ⋯ → Redeploy).</p>
</body></html>`;
  return new NextResponse(html, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
}

export const config = {
  matcher: ["/((?!anniversaires|_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)"],
};
