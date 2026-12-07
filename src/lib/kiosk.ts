import "server-only";
import { cookies, headers } from "next/headers";

export const KIOSK_COOKIE = "bohemia_kiosk";
const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Windows Phone|webOS|BlackBerry/i;

export async function getKioskToken(): Promise<string | null> {
  const c = await cookies();
  return c.get(KIOSK_COOKIE)?.value ?? null;
}

/** Réseau de la personne : adresse IPv4, ou pour l'IPv6 le préfixe /64 du réseau (chaque téléphone a sa propre
 *  adresse IPv6 qui change souvent, mais tous les appareils du même wifi partagent le même préfixe). */
export function networkKey(raw: string | null | undefined): string | null {
  let ip = (raw ?? "").trim().replace(/^\[|\]$/g, "");
  if (!ip) return null;
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) ip = mapped[1];
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const a = head ? head.split(":") : [];
  const b = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...a, ...Array(Math.max(8 - a.length - b.length, 0)).fill("0"), ...b] : a;
  return full.slice(0, 4).map((g) => g.padStart(4, "0")).join(":") + "::/64";
}

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  const fwd = h.get("x-forwarded-for");
  return networkKey(fwd ? fwd.split(",")[0] : h.get("x-real-ip"));
}

export async function isMobileRequest(): Promise<boolean> {
  const h = await headers();
  return MOBILE_UA.test(h.get("user-agent") ?? "");
}
