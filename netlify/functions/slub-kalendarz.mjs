// Kalendarz ślubny do subskrypcji w telefonie (iCal). Adres z tajnym kluczem jest w Ustawieniach strony /slub/.
const URL_ = "https://isricwfsexdabgqlpadc.supabase.co", KEY = "sb_publishable_SmBbYZ94M86Ipe2UcdjBIg_sj0g43VV"; // klucz publiczny, jak w config.js
const KIND = { spotkanie: "Spotkanie", targi: "Targi, wydarzenie", zadanie: "Do zrobienia", platnosc: "Płatność", inne: "" };
const esc = s => String(s ?? "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/[,;]/g, m => "\\" + m);
const utc = d => new Date(d).toISOString().replace(/[-:]|\.\d+/g, "");
const day = (s, add = 0) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + add); return d.toISOString().slice(0, 10).replace(/-/g, ""); };
// linie iCal: najwyżej 75 bajtów, nie w środku znaku
function fold(line) {
  const out = []; let cur = "", n = 0;
  for (const ch of line) { const b = Buffer.byteLength(ch); if (n + b > 73) { out.push(cur); cur = " "; n = 1; } cur += ch; n += b; }
  return [...out, cur].join("\r\n");
}
export function toIcs(c) {
  const now = utc(Date.now());
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//slub//PL", "CALSCALE:GREGORIAN", "X-WR-CALNAME:" + esc(c.name), "X-WR-TIMEZONE:Europe/Warsaw", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  const ev = (uid, title, d, x = {}) => {
    L.push("BEGIN:VEVENT", "UID:" + uid + "@slub", "DTSTAMP:" + now, "SUMMARY:" + esc(title));
    if (x.start) {
      const end = x.finish && new Date(x.finish) > new Date(x.start) ? x.finish : new Date(+new Date(x.start) + 36e5);
      L.push("DTSTART:" + utc(x.start), "DTEND:" + utc(end));
    } else L.push("DTSTART;VALUE=DATE:" + day(d), "DTEND;VALUE=DATE:" + day(d, 1), "TRANSP:TRANSPARENT");
    if (x.place) L.push("LOCATION:" + esc(x.place));
    if (x.desc) L.push("DESCRIPTION:" + esc(x.desc));
    L.push("END:VEVENT");
  };
  if (c.day) ev(c.id, c.name, c.day);
  for (const e of c.events) ev(e.id, e.title, e.day, { start: e.start, finish: e.finish, place: e.place, desc: [KIND[e.kind], e.categories, e.proposal, e.phone, e.notes].filter(Boolean).join("\n") });
  return [...L, "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
export default async req => {
  const t = new URL(req.url).searchParams.get("k") || "";
  if (!/^[0-9a-f-]{36}$/i.test(t)) return new Response("Brak klucza kalendarza", { status: 400 });
  const r = await fetch(URL_ + "/rest/v1/rpc/wesele_kalendarz", { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ p_token: t }) });
  if (!r.ok) return new Response("Kalendarz chwilowo niedostępny", { status: 502 });
  const c = await r.json();
  if (!c) return new Response("Ten adres kalendarza już nie działa", { status: 404 });
  return new Response(toIcs(c), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300" } });
};
export const config = { path: "/slub/kalendarz.ics" };
