// Rozwija krótki link pin.it (z „Udostępnij” w aplikacji Pinterest) do pełnego adresu pina lub tablicy.
const ok = h => h === "pin.it" || /^([a-z-]+\.)?pinterest\.(com|co\.uk|[a-z]{2})$/.test(h);
export default async req => {
  const json = (o, status = 200) => Response.json(o, { status });
  let u; try { u = new URL(new URL(req.url).searchParams.get("u")); } catch { return json({ error: "adres" }, 400); }
  if (u.hostname !== "pin.it") return json({ error: "adres" }, 400);
  u.protocol = "https:"; u.port = "";
  try {
    for (let i = 0; i < 6; i++) {
      if (u.protocol !== "https:" || !ok(u.hostname)) break;
      if (u.hostname !== "pin.it" && !u.hostname.startsWith("api.")) return json({ url: "https://www.pinterest.com" + u.pathname });
      const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(6000) });
      const l = r.headers.get("location"); if (!l) break;
      u = new URL(l, u);
    }
  } catch { }
  return json({ error: "link" }, 422);
};
export const config = { path: "/slub/pin" };
