// Złącze (serwer MCP) dla Claude: czyta i uzupełnia plan ślubu. Tajny klucz jest w adresie, uprawnień pilnuje funkcja wesele_claude w bazie.
const URL_ = "https://isricwfsexdabgqlpadc.supabase.co", KEY = "sb_publishable_SmBbYZ94M86Ipe2UcdjBIg_sj0g43VV"; // klucz publiczny, jak w config.js
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const str = description => ({ type: "string", description }), bool = description => ({ type: "boolean", description }), num = description => ({ type: "number", description }), id = str("id z odczytu listy");
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const RSVP = { type: "string", enum: ["lista", "zaproszony", "tak", "nie"], description: "lista = na liście, jeszcze niezaproszony; zaproszony = czeka na odpowiedź; tak = będzie; nie = nie będzie" };
const guest = { name: str("Imię i nazwisko jednej osoby"), invite: str("Wspólne zaproszenie, np. „Nowakowie”; takie samo dla osób zapraszanych razem"), side: { type: "string", enum: ["Klaudia", "Tomek", "Wspólni znajomi"], description: "Od kogo jest gość; pomiń, jeśli nie wiadomo" }, rsvp: RSVP, child: bool("Dziecko"), companion: bool("Osoba towarzysząca; gdy nie znamy nazwiska, name = „Osoba towarzysząca”"), lodging: bool("Potrzebuje noclegu"), transport: bool("Potrzebuje transportu"), diet: str("Dieta, alergie"), contact: str("Telefon lub e-mail"), notes: str("Notatki") };
const prop = { category: str("Jedna z kategorii planu (narzędzie plan)"), name: str("Nazwa"), status: { type: "string", enum: ["pomysl", "kontakt", "spotkanie", "wybrane", "odpada"] }, place: str("Adres lub miejscowość"), person: str("Osoba do kontaktu"), phone: str("Telefon"), email: str("E-mail"), url: str("Adres strony, od https://"), price: num("Cena w zł"), per_person: bool("Czy cena jest za osobę"), capacity: { type: "integer", description: "Ile osób mieści" }, free_dates: str("Wolne daty"), notes: str("Notatki") };
const event = { title: str("Co"), day: str("Dzień, RRRR-MM-DD"), start: str("Od, GG:MM, czas polski"), finish: str("Do, GG:MM"), kind: { type: "string", enum: ["spotkanie", "targi", "zadanie", "platnosc", "inne"] }, categories: { type: "array", items: { type: "string" }, description: "Czego dotyczy: kategorie planu, można kilka" }, proposal_id: str("id powiązanej propozycji"), place: str("Miejsce"), notes: str("Notatki"), done: bool("Zrobione") };
const read = (name, title, description) => ({ name, title, description, inputSchema: obj({}), annotations: { title, readOnlyHint: true, openWorldHint: false } });
const write = (name, title, description, inputSchema, change) => ({ name, title, description, inputSchema, annotations: { title, readOnlyHint: false, destructiveHint: !!change, idempotentHint: !!change, openWorldHint: false } });
export const TOOLS = [
  read("plan", "Podsumowanie planu", "Nazwa, data ślubu, planowana liczba gości, kategorie i liczby wpisów. Zacznij od tego."),
  read("goscie", "Lista gości", "Wszyscy goście z odpowiedziami, dietami i noclegami. Przy stołach sadza się na stronie, w zakładce Stoły."),
  read("propozycje", "Propozycje", "Sale, usługodawcy, jedzenie i inne rozważane propozycje."),
  read("terminy", "Kalendarz", "Spotkania, targi, zadania i płatności."),
  write("dodaj_gosci", "Dodaj gości", "Dodaje gości do wstępnej listy na stronie (zatwierdza się ich potem ręcznie na stronie), do 500 naraz, każda osoba osobno. Osoby o imieniu i nazwisku, które już są na liście, pomija i zwraca w pominieto_bo_juz_sa; jeśli to naprawdę inna osoba, ustaw jej duplicate_ok.", obj({ guests: { type: "array", minItems: 1, maxItems: 500, items: obj({ ...guest, duplicate_ok: bool("Dodaj mimo takiego samego imienia i nazwiska") }, ["name"]) } }, ["guests"])),
  write("zmien_goscia", "Zmień gościa", "Zmienia podane pola jednego gościa, resztę zostawia. Pusty tekst czyści pole.", obj({ id, ...guest }, ["id"]), true),
  write("dodaj_propozycje", "Dodaj propozycję", "Dodaje salę, usługodawcę lub inną propozycję.", obj(prop, ["category", "name"])),
  write("zmien_propozycje", "Zmień propozycję", "Zmienia podane pola propozycji, np. etap lub cenę.", obj({ id, ...prop }, ["id"]), true),
  write("dodaj_termin", "Dodaj termin", "Dodaje termin do kalendarza ślubnego.", obj(event, ["title", "day"])),
  write("zmien_termin", "Zmień termin", "Zmienia podane pola terminu.", obj({ id, ...event }, ["id"]), true)
];
const J = (o, status = 200) => Response.json(o, { status, headers: { "Cache-Control": "no-store" } });
async function call(token, op, data) {
  const r = await fetch(URL_ + "/rest/v1/rpc/wesele_claude", { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ p_token: token, p_op: op, p_data: data }) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.message || "Baza chwilowo nie odpowiada");
  return j;
}
async function handle(m, token) {
  const ok = result => ({ jsonrpc: "2.0", id: m.id, result }), err = (code, message) => ({ jsonrpc: "2.0", id: m.id ?? null, error: { code, message } });
  if (m?.jsonrpc !== "2.0" || typeof m.method !== "string") return err(-32600, "Nieprawidłowe żądanie");
  if (m.id === undefined) return null; // powiadomienia
  if (m.method === "initialize") return ok({ protocolVersion: VERSIONS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: "plan-slubu", title: "Plan ślubu", version: "1.0.0" }, instructions: "Wspólny plan ślubu i wesela. Zmiany od razu widać na stronie https://pracowniatomasz.netlify.app/slub/. Zanim dodasz listę gości, pokaż ją osobie i popraw niejasności: jedna osoba to jeden wpis, osoby zapraszane razem mają to samo pole invite. Nie zgaduj odpowiedzi, diet ani kontaktów. Złącze niczego nie usuwa; usuwa się na stronie." });
  if (m.method === "ping") return ok({});
  if (m.method === "tools/list") return ok({ tools: TOOLS });
  if (m.method === "tools/call") {
    const t = TOOLS.find(x => x.name === m.params?.name); if (!t) return err(-32602, "Nie ma takiego narzędzia");
    const a = m.params.arguments || {};
    try { return ok({ content: [{ type: "text", text: JSON.stringify(await call(token, t.name, t.name === "dodaj_gosci" ? a.guests ?? [] : a)) }] }); }
    catch (e) { return ok({ isError: true, content: [{ type: "text", text: "Nie udało się: " + e.message }] }); }
  }
  return err(-32601, "Nieobsługiwana metoda");
}
export default async (req, context) => {
  const token = context.params.k;
  if (!/^[0-9a-f-]{36}$/i.test(token)) return J({ error: "Nieprawidłowy adres złącza" }, 404);
  if (req.method !== "POST") return new Response("To adres złącza dla Claude. Dodaje się go w Claude jako własne złącze (custom connector).", { status: 405, headers: { Allow: "POST", "Content-Type": "text/plain; charset=utf-8" } });
  try { await call(token, "plan", {}); } catch (e) { return J({ error: e.message }, /nie działa/.test(e.message) ? 404 : 502); }
  let b; try { b = await req.json(); } catch { return J({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Nieprawidłowy JSON" } }, 400); }
  const out = (await Promise.all((Array.isArray(b) ? b.slice(0, 20) : [b]).map(m => handle(m, token)))).filter(Boolean);
  if (!out.length) return new Response(null, { status: 202 });
  return J(Array.isArray(b) ? out : out[0]);
};
export const config = { path: "/slub/claude/:k" };
