import type { Config } from "@netlify/functions";
import { countCV } from "../../lib/cv.js";

// Mesure anonyme de l'aile CV : salle visitée, visite express commencée ou terminée, arrivée par le lien direct
export default async (req: Request) => {
  const b = await req.json().catch(() => null);
  if (b && typeof b.ev === "string") await countCV(b.ev).catch(() => {});
  return new Response(null, { status: 204 });
};

export const config: Config = { path: "/api/cvstat", method: "POST" };
