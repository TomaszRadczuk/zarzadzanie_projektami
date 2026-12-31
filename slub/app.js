// Ślub i wesele. Zwykły moduł JS bez budowania; dane w Supabase (tabele wesele_*), uprawnienia w bazie (RLS).
const CFG = window.APP_CONFIG, sb = window.supabase.createClient(CFG.url, CFG.key);
// klient bez logowania: tak widzą stronę wszyscy poza osobami z prawem edycji
const pub = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "slub-podglad" } });
const PUB = {
  wesele: "id,name,day,guests_plan,categories,is_public,created_at",
  props: "id,wesele_id,category,name,status,place,url,price,per_person,capacity,free_dates,photo,created_at",
  events: "id,wesele_id,title,day,start,finish,kind,proposal_id,place,done,created_at", boards: "*", pins: "*"
};
const $ = s => document.querySelector(s), app = $("#app"), topEl = $("#top"), nav = $("#nav"), dlg = $("#dlg");
const VIEWS = [["start", "Start"], ["propozycje", "Propozycje"], ["kalendarz", "Kalendarz"], ["inspiracje", "Inspiracje"], ["goscie", "Goście"]];
const STATUS = [["pomysl", "Pomysł"], ["kontakt", "Pytamy"], ["spotkanie", "Umówione"], ["wybrane", "Wybrane"], ["odpada", "Odpada"]];
const RSVP = [["lista", "Na liście"], ["zaproszony", "Zaproszony"], ["tak", "Będzie"], ["nie", "Nie będzie"]];
const KIND = [["spotkanie", "Spotkanie, oglądanie"], ["zadanie", "Do zrobienia"], ["platnosc", "Płatność"], ["inne", "Inne"]];
const TBL = { props: "wesele_propozycje", events: "wesele_terminy", guests: "wesele_goscie", boards: "wesele_tablice", pins: "wesele_inspiracje" };
const MON = ["styczeń", "luty", "marzec", "kwiecień", "maj", "czerwiec", "lipiec", "sierpień", "wrzesień", "październik", "listopad", "grudzień"];

// ---------- pomocnicze ----------
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ymd = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const dt = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const today = () => ymd(new Date());
const diff = (a, b) => Math.round((dt(b) - dt(a)) / 864e5);
const long = s => dt(s).toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const short = s => dt(s).toLocaleDateString("pl-PL", { day: "numeric", month: "short", ...(s.slice(0, 4) !== today().slice(0, 4) && { year: "numeric" }) });
const hm = t => t ? t.slice(0, 5) : "";
const pl = (n, a, b, c) => n + " " + (n === 1 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? b : c);
const num = (n, a, b, c) => pl(n, a, b, c).replace(/^\d+ /, `<b>${n}</b>`);
const zl = n => Math.round(n).toLocaleString("pl-PL") + " zł";
const link = u => { try { const x = new URL(/^https?:/i.test(u) ? u : "https://" + u); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };
const opts = (list, v) => list.map(([k, n]) => `<option value="${esc(k)}"${k === (v ?? "") ? " selected" : ""}>${esc(n)}</option>`).join("");
const name = (list, k) => (list.find(x => x[0] === k) || [])[1] || "";
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { } } };
let tt; function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("on"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("on"), 3500); }
const msg = e => {
  const m = String(e?.message || e);
  return /schema cache|does not exist|PGRST20/i.test(m + e?.code) ? "Brakuje tabel w bazie. Uruchom plik 002_slub.sql w Supabase." : /fetch|network/i.test(m) ? "Brak połączenia. Sprawdź internet i spróbuj ponownie." : /row-level|permission/i.test(m) ? "Nie masz dostępu do tej zmiany." : m;
};
const ask = async p => { const { data, error } = await p; if (error) throw error; return data; };

// ---------- stan ----------
const D = { w: null, props: [], events: [], guests: [], boards: [], pins: [], people: [] };
const S = { user: null, phase: "load", err: "", info: "", view: "start", cat: "", sort: "", rsvp: "", q: "", month: today().slice(0, 7), day: today(), board: null, pcat: "", admin: false, edit: false };
const signed = {};
const byProp = id => D.props.find(p => p.id === id);
const evs = () => [...D.events].sort((a, b) => (a.day + (a.start || "")).localeCompare(b.day + (b.start || "")));
const coming = () => D.guests.filter(g => g.rsvp !== "nie").length;
const heads = () => D.w.guests_plan || coming();
const total = p => p.price == null ? null : p.per_person ? p.price * heads() : +p.price;

async function load() {
  // najpierw jako osoba z prawem edycji, a jeśli nią nie jest – podgląd
  let c = sb, w = S.user ? (await ask(sb.from("wesele").select("*").order("created_at").limit(1)))[0] : null;
  const edit = !!w;
  if (!w) { c = pub; w = (await ask(pub.from("wesele").select(PUB.wesele).order("created_at").limit(1)))[0]; }
  if (!w) { D.w = null; S.edit = false; return; }
  const keys = Object.keys(TBL).filter(k => edit || PUB[k]);
  // Supabase oddaje najwyżej 1000 wierszy naraz
  const all = async k => { let out = [], n; do { n = await ask(c.from(TBL[k]).select(edit ? "*" : PUB[k]).eq("wesele_id", w.id).order("created_at").order("id").range(out.length, out.length + 999)); out = out.concat(n); } while (n.length === 1000); return out; };
  const [people, ...r] = await Promise.all([edit ? ask(sb.from("wesele_osoby").select("*").eq("wesele_id", w.id)) : [], ...keys.map(all)]);
  Object.assign(D, { w, people, guests: [] }); keys.forEach((k, i) => D[k] = r[i]); S.edit = edit;
  const need = [...D.props, ...D.pins].map(x => x.photo).filter(p => p && !signed[p]);
  if (need.length) { const u = await ask(c.storage.from("wesele").createSignedUrls(need, 86400)); u.forEach(x => { if (x.signedUrl) signed[x.path] = x.signedUrl; }); }
}
async function boot() {
  S.err = ""; let joined = false;
  const inv = S.user && store.get("wesele_zaproszenie");
  if (inv) try { await ask(sb.rpc("wesele_dolacz", { p_token: inv })); joined = true; } catch (e) { S.err = msg(e); } finally { store.set("wesele_zaproszenie", null); }
  try {
    await load();
    S.admin = !D.w && !!S.user && !!await ask(sb.rpc("is_admin"));
    S.phase = D.w ? "ok" : "new";
    if (S.edit) live();
    if (S.user && D.w && !S.edit && !S.err) S.err = "To konto nie ma prawa edycji, więc widzisz podgląd.";
    if (joined && !D.boards.length) { history.replaceState(null, "", "#inspiracje"); S.view = "inspiracje"; toast("Masz dostęp do edycji. Możesz od razu połączyć swój Pinterest."); }
    else if (!V[S.view]) { history.replaceState(null, "", "#start"); S.view = "start"; }
  } catch (e) { S.err = msg(e); S.phase = "fail"; }
  render();
}
let chan, lt;
const refresh = () => { clearTimeout(lt); lt = setTimeout(async () => { try { await load(); render(); } catch { } }, 400); };
function live() {
  if (chan) return;
  chan = sb.channel("wesele"); for (const t of Object.values(TBL)) chan.on("postgres_changes", { event: "*", schema: "public", table: t }, refresh);
  chan.subscribe();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.edit) refresh(); });

async function save(k, row, id) {
  const q = id ? sb.from(TBL[k]).update(row).eq("id", id) : sb.from(TBL[k]).insert({ ...row, wesele_id: D.w.id });
  const r = await ask(q.select().single());
  const i = D[k].findIndex(x => x.id === r.id); i < 0 ? D[k].push(r) : D[k][i] = r;
  return r;
}
async function remove(k, id) {
  const r = D[k].find(x => x.id === id);
  await ask(sb.from(TBL[k]).delete().eq("id", id));
  D[k] = D[k].filter(x => x.id !== id);
  if (r?.photo) sb.storage.from("wesele").remove([r.photo]);
  if (k === "props") for (const x of [...D.events, ...D.pins]) if (x.proposal_id === id) x.proposal_id = null;
}
async function upload(file) {
  let blob;
  try {
    const bmp = await createImageBitmap(file), s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = bmp.width * s; c.height = bmp.height * s; c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    blob = await new Promise(r => c.toBlob(r, "image/jpeg", .85));
  } catch { throw new Error("Nie udało się odczytać zdjęcia. Wybierz plik JPG lub PNG."); }
  const path = D.w.id + "/" + crypto.randomUUID() + ".jpg";
  await ask(sb.storage.from("wesele").upload(path, blob, { contentType: "image/jpeg" }));
  signed[path] = URL.createObjectURL(blob);
  return path;
}

// ---------- okno z formularzem ----------
let F = null;
function form(o) { // {title, fields:[[key,label,type,extra]], row, save, del, extra}
  F = o; const v = o.row || {};
  const field = ([k, label, type = "text", x]) => {
    const val = v[k] ?? "", id = "f_" + k;
    if (type === "check") return `<label class="ck"><input type="checkbox" id="${id}"${val ? " checked" : ""}>${label}</label>`;
    if (type === "photo") return `<label class="w">${label}${signed[val] ? `<img class="prev" src="${esc(signed[val])}" alt="">` : ""}<input type="file" accept="image/*" id="${id}"></label>`;
    if (type === "select") return `<label>${label}<select id="${id}">${opts(x, val)}</select></label>`;
    if (type === "area") return `<label class="w">${label}<textarea id="${id}"${x ? ` placeholder="${esc(x)}"` : ""}>${esc(val)}</textarea></label>`;
    const list = Array.isArray(x) ? `<datalist id="${id}_l">${x.map(s => `<option value="${esc(s)}">`).join("")}</datalist>` : "";
    return `<label${type === "wide" ? ' class="w"' : ""}>${label}<input id="${id}" type="${type === "wide" ? "text" : type}" value="${esc(type === "time" ? hm(val) : val)}"${type === "number" ? ' min="0" step="any" inputmode="decimal"' : ""}${list ? ` list="${id}_l"` : x ? ` placeholder="${esc(x)}"` : ""}>${list}</label>`;
  };
  dlg.innerHTML = `<form class="form" novalidate><h2>${esc(o.title)}</h2>${o.fields.map(field).join("")}${o.extra || ""}<p class="err w" id="ferr" role="alert"></p>
    <div class="foot">${o.del ? `<button class="btn red" type="button" data-a="del">Usuń</button>` : ""}<span class="sp"></span><button class="btn" type="button" data-a="close">Anuluj</button><button class="btn pri" type="submit">${o.cta || "Zapisz"}</button></div></form>`;
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
  if (!o.row?.id && matchMedia("(min-width:700px)").matches) dlg.querySelector("input,textarea,select")?.focus();
}
async function submit(after) {
  if (F.busy) return; const f = F; f.busy = true;
  const b = dlg.querySelector("[type=submit]"); b.disabled = true; $("#ferr").textContent = "";
  try {
    const out = {};
    for (const [k, , type] of f.fields) {
      const el = $("#f_" + k);
      if (type === "check") out[k] = el.checked;
      else if (type === "photo") { if (el.files[0]) out[k] = f.up = f.up || await upload(el.files[0]); }
      else if (type === "number") { if (el.validity.badInput || +el.value < 0) throw new Error("Wpisz liczbę, bez liter i minusa."); out[k] = el.value === "" ? null : +el.value; }
      else if (type === "date" || type === "time") out[k] = el.value || null;
      else out[k] = el.value.trim();
    }
    const old = f.row?.photo;
    const r = await f.save(out);
    if (out.photo && old && old !== out.photo) sb.storage.from("wesele").remove([old]);
    if (after) after(r); else dlg.close();
    render();
  } catch (e) { const el = $("#ferr"); if (el) { el.textContent = msg(e); el.scrollIntoView({ block: "nearest" }); } b.disabled = false; f.busy = false; }
}
const must = (v, m) => { if (!v) throw new Error(m); };
const whole = (v, m) => { if (v != null && !Number.isInteger(v)) throw new Error(m); };
const evLi = e => {
  const p = byProp(e.proposal_id), late = e.day < today() && !e.done && (e.kind === "zadanie" || e.kind === "platnosc");
  return `<li class="${e.done ? "done" : ""}"><span class="date">${dt(e.day).getDate()}<small>${dt(e.day).toLocaleDateString("pl-PL", { month: "short" })}</small></span>
  <button class="main" type="button" data-a="ev" data-id="${e.id}"><b>${esc(e.title)}</b><small>${late ? '<span class="late">po terminie</span> ' : ""}${[hm(e.start) + (e.finish ? "–" + hm(e.finish) : ""), p?.name !== e.title && p?.name, e.place || p?.place].filter(Boolean).map(esc).join(", ") || name(KIND, e.kind)}</small></button>
  <input type="checkbox" data-done="${e.id}"${S.edit ? "" : " disabled"} aria-label="Zrobione: ${esc(e.title)}"${e.done ? " checked" : ""}></li>`;
};

function propForm(p) {
  const mine = p?.id ? evs().filter(e => e.proposal_id === p.id) : [], pins = p?.id ? D.pins.filter(x => x.proposal_id === p.id) : [];
  const cats = [...new Set([...D.w.categories, ...(p?.category ? [p.category] : [])])];
  const fields = [["name", "Nazwa", "wide"], ["category", "Zbiór", "select", cats.map(c => [c, c])], ["status", "Etap", "select", STATUS],
  ...(p?.id ? [] : [["m_day", "Data spotkania", "date"], ["m_time", "Godzina", "time"]]),
  ["place", "Adres lub miejscowość", "wide"], ["price", "Cena w zł", "number"], ["capacity", "Ile osób mieści", "number"], ["per_person", "Cena jest za osobę", "check"], ["free_dates", "Wolne daty", "wide", "np. 14.08, 21.08"],
  ["person", "Osoba do kontaktu"], ["phone", "Telefon", "tel"], ["email", "E-mail", "email"], ["url", "Strona www", "url"], ["photo", "Zdjęcie", "photo"], ["notes", "Notatki", "area"]];
  form({
    title: p?.id ? p.name : "Nowa propozycja", fields, row: p || { category: S.cat || cats[0], status: "pomysl" }, del: p?.id && ["props", p.id],
    extra: p?.id ? `<div class="linked w"><h3>Terminy</h3><ul class="list">${mine.map(evLi).join("")}</ul><button class="lnk" type="button" data-a="ev-for">Dodaj termin do tej propozycji</button>${pins.length ? `<p class="sm">${pl(pins.length, "powiązana inspiracja", "powiązane inspiracje", "powiązanych inspiracji")}</p>` : ""}</div>` : "",
    save: async ({ m_day, m_time, ...o }) => {
      must(o.name, "Wpisz nazwę propozycji."); whole(o.capacity, "Liczba osób musi być całkowita."); if (o.url) { o.url = link(o.url); must(o.url, "Adres strony jest nieprawidłowy."); }
      if (m_time && !m_day) throw new Error("Do godziny dodaj też datę spotkania.");
      if (m_day && o.status === "pomysl") o.status = "spotkanie";
      const r = await save("props", o, p?.id || F.savedId); F.savedId = r.id;
      if (m_day) await save("events", { title: r.name, day: m_day, start: m_time, kind: "spotkanie", proposal_id: r.id });
      toast(m_day ? "Zapisane, spotkanie jest w kalendarzu" : "Zapisane"); return r;
    }
  });
}
function evForm(e, preset = {}) {
  form({
    title: e ? "Termin" : "Nowy termin", row: e || { day: S.day >= today() ? S.day : today(), kind: "spotkanie", ...preset }, del: e && ["events", e.id],
    fields: [["title", "Co", "wide"], ["day", "Dzień", "date"], ["kind", "Rodzaj", "select", KIND], ["start", "Od", "time"], ["finish", "Do", "time"],
    ["proposal_id", "Dotyczy propozycji", "select", [["", "Bez powiązania"], ...D.props.map(p => [p.id, p.name + " (" + p.category + ")"])]], ["place", "Miejsce, jeśli inne"], ["notes", "Notatki", "area"]],
    save: async o => {
      o.proposal_id = o.proposal_id || null; if (!o.title) o.title = byProp(o.proposal_id)?.name || "";
      must(o.title, "Wpisz, czego dotyczy termin."); must(o.day, "Wybierz dzień."); if (o.finish && !o.start) throw new Error("Podaj godzinę rozpoczęcia.");
      const r = await save("events", o, e?.id); S.day = r.day; S.month = r.day.slice(0, 7); toast("Termin zapisany"); return r;
    }
  });
}
function guestForm(g) {
  const inv = [...new Set(D.guests.map(x => x.invite).filter(Boolean))], side = [...new Set(D.guests.map(x => x.side).filter(Boolean))], seat = [...new Set(D.guests.map(x => x.seat).filter(Boolean))];
  if (!g) return form({
    title: "Dodaj gości", cta: "Dodaj", fields: [["names", "Imiona i nazwiska, każda osoba w osobnej linii", "area", "Anna Kowalska\nJan Kowalski"], ["invite", "Wspólne zaproszenie", "text", inv], ["side", "Od kogo", "text", side.length ? side : "np. rodzina panny młodej"], ["rsvp", "Odpowiedź", "select", RSVP]], row: {},
    save: async ({ names, ...o }) => {
      const l = names.split("\n").map(s => s.trim()).filter(Boolean); must(l.length, "Wpisz co najmniej jedną osobę.");
      const r = await ask(sb.from(TBL.guests).insert(l.map(n => ({ ...o, name: n, wesele_id: D.w.id }))).select()); D.guests.push(...r); toast("Dodano: " + pl(r.length, "osoba", "osoby", "osób"));
    }
  });
  form({
    title: g.name, row: g, del: ["guests", g.id],
    fields: [["name", "Imię i nazwisko", "wide"], ["rsvp", "Odpowiedź", "select", RSVP], ["invite", "Wspólne zaproszenie", "text", inv], ["side", "Od kogo", "text", side], ["seat", "Stół", "text", seat], ["child", "Dziecko", "check"], ["lodging", "Potrzebuje noclegu", "check"], ["transport", "Potrzebuje transportu", "check"], ["diet", "Dieta, alergie", "wide"], ["contact", "Telefon lub e-mail", "wide"], ["notes", "Notatki", "area"]],
    save: async o => { must(o.name, "Wpisz imię i nazwisko."); await save("guests", o, g.id); toast("Zapisane"); }
  });
}

// ---------- Pinterest ----------
const PH = /^([a-z-]+\.)?pinterest\.(com|co\.uk|[a-z]{2})$/;
async function pinUrl(text) { // zwraca {pin} albo {board} albo null
  const m = String(text).match(/(https?:\/\/)?(pin\.it|([a-z-]+\.)?pinterest\.[a-z.]+)\/[^\s]+/i); if (!m) return null;
  let u = new URL(/^http/i.test(m[0]) ? m[0] : "https://" + m[0]);
  if (u.hostname === "pin.it") {
    const j = await fetch("pin?u=" + encodeURIComponent("https://pin.it" + u.pathname)).then(r => r.json()).catch(() => ({}));
    if (!j.url) throw new Error("Nie udało się otworzyć krótkiego linku. Otwórz go w przeglądarce i skopiuj pełny adres pinterest.com.");
    u = new URL(j.url);
  }
  if (!PH.test(u.hostname)) return null;
  const p = u.pathname.split("/").filter(Boolean), pin = u.pathname.match(/^\/pin\/(?:[^/]*--)?(\d+)/);
  if (pin) return { pin: "https://www.pinterest.com/pin/" + pin[1] + "/" };
  if (!p.length || ["pin", "search", "ideas", "settings", "today", "business"].includes(p[0])) return null;
  if (p.length === 1 || p[1].startsWith("_")) return { board: `https://www.pinterest.com/${p[0]}/`, title: decodeURIComponent(p[0]) }; // cały profil
  return p.length >= 2 ? { board: `https://www.pinterest.com/${p[0]}/${p[1]}/`, title: decodeURIComponent(p[1]).replace(/-/g, " ") } : null;
}
function boardForm() {
  form({
    title: "Połącz Pinterest", cta: "Połącz", row: {}, fields: [["url", "Link do tablicy albo profilu", "wide", "https://pin.it/… lub https://www.pinterest.com/…"], ["title", "Nazwa (opcjonalnie)", "wide"]],
    extra: `<p class="w mut">W Pintereście otwórz tablicę albo swój profil, wybierz „Udostępnij” i skopiuj link. Ukrytych tablic Pinterest nie pokazuje poza swoją aplikacją.</p>`,
    save: async o => { const r = await pinUrl(o.url); must(r?.board, r?.pin ? "To link do pojedynczego pina. Dodaj go przyciskiem „Dodaj inspirację”." : "To nie wygląda na link do tablicy ani profilu z Pinteresta."); const t = o.title || r.title; const b = await save("boards", { url: r.board, title: t[0].toUpperCase() + t.slice(1) }); S.board = b.id; toast("Pinterest połączony"); }
  });
}
function pinForm(p) {
  form({
    title: p ? "Inspiracja" : "Nowa inspiracja", row: p || { category: S.pcat }, del: p && ["pins", p.id],
    fields: [["photo", "Zdjęcie z telefonu", "photo"], ["url", "albo link do pina lub strony", "wide", "https://pin.it/…"], ["title", "Opis", "wide"], ["category", "Zbiór", "select", [["", "Bez zbioru"], ...D.w.categories.map(c => [c, c])]], ["proposal_id", "Dotyczy propozycji", "select", [["", "Bez powiązania"], ...D.props.map(x => [x.id, x.name])]]],
    save: async o => {
      o.proposal_id = o.proposal_id || null; must(o.photo || p?.photo || o.url, "Dodaj zdjęcie albo link.");
      if (o.url && /pin\.it|pinterest\./i.test(o.url)) { const r = await pinUrl(o.url); if (r?.board) throw new Error("To link do całej tablicy. Dodaj ją przyciskiem „Połącz Pinterest”."); must(r?.pin, "Nie rozpoznaję tego linku z Pinteresta."); o.url = r.pin; }
      else if (o.url) { o.url = link(o.url); must(o.url, "Adres strony jest nieprawidłowy."); }
      await save("pins", o, p?.id); S.board = ""; toast("Zapisane");
    }
  });
}
let pinit;
function loadPinit() {
  return pinit ||= new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://assets.pinterest.com/js/pinit.js"; s.async = true; s.dataset.pinBuild = "wstazkaPin"; s.onload = ok; s.onerror = () => { pinit = null; no(); }; document.head.append(s); });
}
const boardEl = {};
async function mountBoard(b) {
  const host = $("#board"); if (!host) return;
  if (boardEl[b.id]) return host.replaceChildren(boardEl[b.id]);
  const box = boardEl[b.id] = document.createElement("div"), w = Math.min(1100, host.clientWidth) - 24;
  box.innerHTML = `<a data-pin-do="${new URL(b.url).pathname.split("/").filter(Boolean).length > 1 ? "embedBoard" : "embedUser"}" data-pin-board-width="${w}" data-pin-scale-height="620" data-pin-scale-width="${w < 500 ? 105 : 150}" href="${esc(b.url)}">Otwórz tablicę w Pintereście</a>`;
  host.replaceChildren(box);
  // pinit.js przy pierwszym wczytaniu sam zamienia linki na stronie; potem trzeba go wywołać
  const first = !pinit;
  try { await loadPinit(); if (!first) window.wstazkaPin?.(box); else if (!box.isConnected) delete boardEl[b.id]; } catch { delete boardEl[b.id]; }
}

// ---------- widoki ----------
const SPRAY = `<svg class="spray" viewBox="0 0 320 260" aria-hidden="true"><g fill="none" stroke="#98a05a" stroke-width="2.4" stroke-linecap="round"><path d="M312 22C238 30 150 74 36 208"/><path d="M226 57C222 84 226 98 224 112"/><path d="M150 107C152 130 146 142 148 156"/><path d="M262 38C276 52 280 60 282 74"/></g><g transform="translate(292 26) rotate(-150)"><path d="M0 0C16 -19 43 -17 62 0C43 13 16 15 0 0Z" fill="#98a05a"/><path d="M2 0H51" stroke="#5b1027" stroke-width="1.3" fill="none"/></g><g transform="translate(244 47) rotate(-168)"><path d="M0 0C18 -22 52 -20 74 0C52 16 18 18 0 0Z" fill="#7f8746"/><path d="M2 0H61" stroke="#5b1027" stroke-width="1.3" fill="none"/></g><g transform="translate(196 76) rotate(-150)"><path d="M0 0C19 -23 53 -21 76 0C53 16 19 18 0 0Z" fill="#98a05a"/><path d="M2 0H62" stroke="#5b1027" stroke-width="1.3" fill="none"/></g><g transform="translate(196 78) rotate(92)"><path d="M0 0C15 -18 42 -16 60 0C42 13 15 14 0 0Z" fill="#7f8746"/><path d="M2 0H49" stroke="#5b1027" stroke-width="1.3" fill="none"/></g><g transform="translate(150 107) rotate(-160)"><path d="M0 0C18 -22 50 -19 72 0C50 15 18 17 0 0Z" fill="#98a05a"/><path d="M2 0H59" stroke="#5b1027" stroke-width="1.3" fill="none"/></g><g transform="translate(116 136) rotate(-138)"><path d="M0 0C16 -20 46 -18 66 0C46 14 16 16 0 0Z" fill="#7f8746"/><path d="M2 0H54" stroke="#5b1027" stroke-width="1.3" fill="none"/></g><g transform="translate(112 140) rotate(84)"><path d="M0 0C16 -19 45 -17 64 0C45 13 16 15 0 0Z" fill="#98a05a"/><path d="M2 0H52" stroke="#5b1027" stroke-width="1.3" fill="none"/></g><g transform="translate(76 170) rotate(-172)"><path d="M0 0C15 -18 42 -16 60 0C42 13 15 14 0 0Z" fill="#98a05a"/><path d="M2 0H49" stroke="#5b1027" stroke-width="1.3" fill="none"/></g><g transform="translate(66 180) rotate(72)"><path d="M0 0C13 -16 36 -14 52 0C36 11 13 12 0 0Z" fill="#7f8746"/><path d="M2 0H43" stroke="#5b1027" stroke-width="1.3" fill="none"/></g><g transform="translate(36 208) rotate(128)"><path d="M0 0C12 -15 35 -14 50 0C35 10 12 12 0 0Z" fill="#98a05a"/><path d="M2 0H41" stroke="#5b1027" stroke-width="1.3" fill="none"/></g><g transform="translate(224 110) rotate(-4) scale(1)"><path d="M0 0C-13 9-19 27-25 49Q-15 41-9 52Q0 40 9 52Q15 41 25 49C19 27 13 9 0 0Z" fill="#edc6bd"/><path d="M0 6V38M-4 9Q-13 24-15 39M4 9Q13 24 15 39" stroke="#a8485a" stroke-width="1.3" fill="none"/><path d="M-3 50V62M3 50V64" stroke="#ffd58a" stroke-width="1.6"/><path d="M-9 4Q0-9 9 4Q0 9-9 4Z" fill="#7f8746"/></g><g transform="translate(148 154) rotate(6) scale(0.9)"><path d="M0 0C-13 9-19 27-25 49Q-15 41-9 52Q0 40 9 52Q15 41 25 49C19 27 13 9 0 0Z" fill="#edc6bd"/><path d="M0 6V38M-4 9Q-13 24-15 39M4 9Q13 24 15 39" stroke="#a8485a" stroke-width="1.3" fill="none"/><path d="M-3 50V62M3 50V64" stroke="#ffd58a" stroke-width="1.6"/><path d="M-9 4Q0-9 9 4Q0 9-9 4Z" fill="#7f8746"/></g><g transform="translate(282 72) rotate(-12) scale(0.8)"><path d="M0 0C-13 9-19 27-25 49Q-15 41-9 52Q0 40 9 52Q15 41 25 49C19 27 13 9 0 0Z" fill="#edc6bd"/><path d="M0 6V38M-4 9Q-13 24-15 39M4 9Q13 24 15 39" stroke="#a8485a" stroke-width="1.3" fill="none"/><path d="M-3 50V62M3 50V64" stroke="#ffd58a" stroke-width="1.6"/><path d="M-9 4Q0-9 9 4Q0 9-9 4Z" fill="#7f8746"/></g></svg>`;
function ribbon() { // girlanda: żarówki to terminy między dziś a dniem ślubu
  const W = Math.min(1180, innerWidth) - 40, sw = W > 700 ? 4 : 2, yAt = x => { const t = x / 100 * sw % 1; return 6 + 4 * t * (1 - t) * 30; };
  let path = "M0 6"; for (let i = 0; i < sw; i++) path += `Q${(i + .5) * 100 / sw} 66 ${(i + 1) * 100 / sw} 6`;
  const w = D.w.day, t = today(), n = w ? diff(t, w) : 0, g = [], months = [], at = d => diff(t, d) / n * 95 + 2.5, gap = 2800 / W;
  if (n > 0) {
    for (const e of evs()) if (e.day >= t && e.day <= w && !e.done) { const x = at(e.day), l = g.at(-1); l && x - l.x < gap ? l.e.push(e) : g.push({ x, e: [e] }); }
    const d = dt(t); d.setDate(1); d.setMonth(d.getMonth() + 1);
    for (; ymd(d) <= w; d.setMonth(d.getMonth() + 1)) months.push(ymd(d));
  }
  const step = Math.max(1, Math.ceil(months.length / Math.floor(W / 62))), leds = Array.from({ length: sw * 9 }, (_, i) => (i + .5) * 100 / (sw * 9)).filter(x => !g.some(b => Math.abs(b.x - x) < 1600 / W));
  const txt = x => esc(x.e.map(e => short(e.day) + " " + e.title).join(", "));
  return `<div class="rib"${n > 0 ? "" : ' style="height:56px"'}><svg viewBox="0 0 100 56" preserveAspectRatio="none" aria-hidden="true"><path d="${path}"/></svg>${leds.map(x => `<span class="led" style="left:${x}%;top:${yAt(x)}px"></span>`).join("")}
  ${months.filter((_, i) => i % step === 0).filter(m => at(m) < 100 - 6500 / W).map(m => `<span class="mo" style="left:${at(m)}%">${dt(m).toLocaleDateString("pl-PL", { month: "short" })}${m.slice(5, 7) === "01" ? " " + m.slice(0, 4) : ""}</span>`).join("")}${n > 0 ? `<span class="mo" style="right:0"><b>ślub</b></span>` : ""}
  ${g.map(x => `<button class="ev${x.e.length > 1 ? " many" : ""}" type="button" style="left:${x.x}%;top:${yAt(x.x)}px" data-a="day" data-d="${x.e[0].day}" title="${txt(x)}" aria-label="${txt(x)}"><i>${x.e.length > 1 ? x.e.length : ""}</i></button>`).join("")}</div>${!w && S.edit ? `<p style="margin-top:14px"><button class="btn" data-a="go-set" type="button">Ustaw datę ślubu</button></p>` : ""}`;
}
// podgląd propozycji nagłówka: ?naglowek=1, 2 albo 3
const HV = (new URLSearchParams(location.search).get("naglowek") || "").match(/^[123]$/)?.[0];
if (HV) document.body.classList.add("hv", "hv" + HV);
function line() { // cienka oś czasu: dziś – ślub
  const w = D.w.day, t = today(), n = w ? diff(t, w) : 0; if (n <= 0) return "";
  const W = Math.min(1180, innerWidth) - 40, at = d => diff(t, d) / n * 100, gap = 2400 / W, g = [], months = [];
  for (const e of evs()) if (e.day >= t && e.day <= w && !e.done) { const x = at(e.day), l = g.at(-1); l && x - l.x < gap ? l.e.push(e) : g.push({ x, e: [e] }); }
  const d = dt(t); d.setDate(1); d.setMonth(d.getMonth() + 1);
  for (; ymd(d) <= w; d.setMonth(d.getMonth() + 1)) months.push(ymd(d));
  const step = Math.max(1, Math.ceil(months.length / Math.floor(W / 70))), txt = x => esc(x.e.map(e => short(e.day) + " " + e.title).join(", "));
  return `<div class="tl">${months.filter((_, i) => i % step === 0).filter(m => at(m) < 100 - 6000 / W).map(m => `<span style="left:${at(m)}%">${dt(m).toLocaleDateString("pl-PL", { month: "short" })}</span>`).join("")}<span class="end">ślub</span>
  ${g.map(x => `<button type="button" style="left:${x.x}%" data-a="day" data-d="${x.e[0].day}" title="${txt(x)}" aria-label="${txt(x)}"><i></i></button>`).join("")}</div>`;
}
function headV() {
  const w = D.w.day, n = w ? diff(today(), w) : null;
  const date = w ? (HV === "2" ? dt(w).toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric" }) : dt(w).toLocaleDateString("pl-PL", { day: "numeric", month: "long", year: "numeric" })) : S.edit ? `<button class="hl" type="button" data-a="go-set">Ustaw datę ślubu</button>` : "Data jeszcze nieustalona";
  return `<div class="hb"><h1>${esc(D.w.name)}</h1><p class="d">${date}</p>${n > 0 ? `<p class="n"><b>${n}</b> ${pl(n, "dzień", "dni", "dni").split(" ")[1]}</p>` : ""}<a class="hl s" href="#${S.edit ? "ustawienia" : "edycja"}">${S.edit ? "Ustawienia" : "Edytuj"}</a></div>${["start", "kalendarz"].includes(S.view) ? line() : ""}`;
}
function head() {
  if (HV) return headV();
  const n = D.w.day ? diff(today(), D.w.day) : null;
  return `${SPRAY}<div class="brand"><div><h1>${esc(D.w.name)}</h1><p class="mut">${D.w.day ? `${long(D.w.day)}${n > 0 ? `, ${n === 1 ? "to już jutro" : "za\u00a0" + pl(n, "dzień", "dni", "dni").replace(" ", "\u00a0")}` : n === 0 ? ", to dziś" : ""}` : "Data jeszcze nieustalona"}</p></div>${S.edit ? `<a class="btn gear" href="#ustawienia">Ustawienia</a>` : `<a class="lnk gear" href="#edycja">Edytuj</a>`}</div>${["start", "kalendarz"].includes(S.view) ? ribbon() : ""}`;
}
const V = {
  start() {
    const t = today(), next = evs().filter(e => !e.done && (e.day >= t || e.kind === "zadanie" || e.kind === "platnosc")).slice(0, 6), yes = D.guests.filter(g => g.rsvp === "tak").length;
    return `<div class="start"><section><div class="head"><h2>Najbliższe terminy</h2><button class="btn pri" data-a="ev-new" type="button">Dodaj termin</button></div>
    ${next.length ? `<ul class="list">${next.map(evLi).join("")}</ul>` : `<p class="mut">Nic nie jest zaplanowane.${S.edit ? " Dodaj pierwsze spotkanie albo rzecz do zrobienia." : ""}</p>`}</section>
    <section><h2>Co już wybrane</h2><ul class="list">${D.w.categories.map(c => {
      const l = D.props.filter(p => p.category === c && p.status !== "odpada"), ch = l.filter(p => p.status === "wybrane");
      return `<li><button class="main" type="button" data-a="cat" data-c="${esc(c)}"><b>${esc(c)}</b><small>${ch.length ? esc(ch.map(p => p.name).join(", ")) : l.length ? pl(l.length, "propozycja", "propozycje", "propozycji") : "brak propozycji"}</small></button>${ch.length ? `<span class="sm" style="background:var(--leaf);padding:3px 10px;border-radius:12px">Wybrane</span>` : ""}</li>`;
    }).join("")}${S.edit ? `<li><button class="main" type="button" data-a="guests"><b>Goście</b><small>${D.guests.length ? `${yes} z ${D.guests.length} potwierdziło` : "lista jest pusta"}</small></button></li>` : ""}</ul></section></div>`;
  },
  propozycje() {
    const cats = [...new Set([...D.w.categories, ...D.props.map(p => p.category)])], t = today();
    const row = p => {
      const tot = total(p), e = evs().find(x => x.proposal_id === p.id && x.day >= t && !x.done), small = p.capacity && heads() > p.capacity, img = signed[p.photo];
      return `<article class="pr ${p.status}${img ? "" : " nof"}">${img ? `<img class="ph" src="${esc(img)}" alt="" data-a="prop" data-id="${p.id}">` : ""}
      <button class="open" type="button" data-a="prop" data-id="${p.id}"><h3>${esc(p.name)}</h3><span class="facts">${p.place ? `<span class="mut">${esc(p.place)}</span>` : ""}${tot != null ? `<span>${p.per_person ? `${zl(p.price)} za osobę${heads() ? `, razem ${zl(tot)} przy ${heads()} os.` : ""}` : zl(tot)}</span>` : ""}${p.capacity ? `<span class="${small ? "late" : ""}">do ${p.capacity} osób${small ? ", za mało miejsca" : ""}</span>` : ""}${p.free_dates ? `<span>wolne: ${esc(p.free_dates)}</span>` : ""}${e ? `<span><b>${short(e.day)}${e.start ? ", " + hm(e.start) : ""}</b> ${esc(e.title === p.name ? "" : e.title)}</span>` : ""}</span></button>
      <div class="act">${p.phone ? `<a href="tel:${esc(p.phone.replace(/[^\d+]/g, ""))}">Zadzwoń</a>` : ""}${link(p.url) && p.url ? `<a href="${esc(link(p.url))}" target="_blank" rel="noopener noreferrer">Strona</a>` : ""}<select class="st ${p.status}" data-status="${p.id}" aria-label="Etap: ${esc(p.name)}"${S.edit ? "" : " disabled"}>${opts(STATUS, p.status)}</select></div></article>`;
    };
    const ord = { wybrane: 0, spotkanie: 1, kontakt: 2, pomysl: 3, odpada: 4 };
    const secs = cats.filter(c => !S.cat || c === S.cat).map(c => {
      const l = D.props.filter(p => p.category === c).sort((a, b) => S.sort ? (total(a) ?? 1e12) - (total(b) ?? 1e12) : ord[a.status] - ord[b.status]);
      return l.length ? `<section class="cat"><h2>${esc(c)}</h2>${l.map(row).join("")}</section>` : "";
    }).join("");
    return `<div class="head"><h2>Propozycje</h2><div class="row"><button class="btn" type="button" data-a="sort">${S.sort ? "Ułóż według etapu" : "Ułóż według ceny"}</button><button class="btn pri" data-a="prop-new" type="button">Dodaj propozycję</button></div></div>
    <div class="chips"><button type="button" data-a="cat" data-c="" aria-pressed="${!S.cat}">Wszystkie</button>${cats.map(c => { const n = D.props.filter(p => p.category === c).length; return `<button type="button" data-a="cat" data-c="${esc(c)}" aria-pressed="${S.cat === c}">${esc(c)}${n ? " " + n : ""}</button>`; }).join("")}</div>
    ${secs || `<div class="empty"><p>${S.cat ? `W zbiorze „${esc(S.cat)}” nie ma jeszcze propozycji.` : "Tu zbieracie sale, usługodawców, menu i wszystko, co rozważacie."} Przy każdej zapiszesz cenę, kontakt i termin spotkania, który trafi do kalendarza.</p><button class="btn pri" data-a="prop-new" type="button">Dodaj propozycję</button></div>`}`;
  },
  kalendarz() {
    const [y, m] = S.month.split("-").map(Number), first = new Date(y, m - 1, 1), off = (first.getDay() + 6) % 7, days = new Date(y, m, 0).getDate(), all = evs(), t = today();
    let c = "";
    for (let i = 0; i < Math.ceil((off + days) / 7) * 7; i++) {
      const d = ymd(new Date(y, m - 1, 1 - off + i)), e = all.filter(x => x.day === d), wed = d === D.w.day;
      c += `<button type="button" class="day${d.slice(0, 7) !== S.month ? " off" : ""}${d === t ? " tod" : ""}${wed ? " wed" : ""}" data-a="pick" data-d="${d}" aria-pressed="${d === S.day}" aria-label="${long(d)}${wed ? ", dzień ślubu" : ""}${e.length ? ", " + pl(e.length, "termin", "terminy", "terminów") : ""}"><span class="n">${+d.slice(8)}</span>${wed ? `<span class="t">Ślub</span>` : ""}${e.slice(0, 3).map(x => `<span class="t ${x.kind}">${hm(x.start)} ${esc(x.title)}</span>`).join("")}${e.length > 3 ? `<span class="t">i jeszcze ${e.length - 3}</span>` : ""}<span class="dots">${e.slice(0, 4).map(() => "<i></i>").join("")}</span></button>`;
    }
    const sel = all.filter(x => x.day === S.day), free = D.props.filter(p => p.free_dates);
    return `<div class="head"><h2>${MON[m - 1][0].toUpperCase() + MON[m - 1].slice(1)} ${y}</h2><div class="row"><button class="btn" type="button" data-a="mon" data-n="-1" aria-label="Poprzedni miesiąc">‹</button><button class="btn" type="button" data-a="tod">Dziś</button><button class="btn" type="button" data-a="mon" data-n="1" aria-label="Następny miesiąc">›</button><button class="btn pri" type="button" data-a="ev-new">Dodaj termin</button></div></div>
    <div class="calw"><div class="cal">${["pon.", "wt.", "śr.", "czw.", "pt.", "sob.", "niedz."].map(x => `<span>${x}</span>`).join("")}${c}</div>
    <aside><h3>${long(S.day)}</h3>${sel.length ? `<ul class="list">${sel.map(evLi).join("")}</ul>` : `<p class="mut" style="margin-top:6px">${S.day === D.w.day ? "Dzień ślubu." : "Brak terminów tego dnia."}</p>`}
    ${free.length ? `<h3 style="margin-top:26px">Wolne daty z propozycji</h3><ul class="list">${free.map(p => `<li><button class="main" type="button" data-a="prop" data-id="${p.id}"><b>${esc(p.name)}</b><small>${esc(p.free_dates)}</small></button></li>`).join("")}</ul>` : ""}
    ${S.edit ? `<p class="sm" style="margin-top:20px"><a href="#ustawienia">Pokaż te terminy w kalendarzu telefonu</a></p>` : ""}</aside></div>`;
  },
  inspiracje() {
    if (S.board === null) S.board = D.pins.length ? "" : D.boards[0]?.id || "";
    const b = D.boards.find(x => x.id === S.board), used = D.w.categories.filter(c => D.pins.some(p => p.category === c));
    const l = [...D.pins].reverse().filter(p => !S.pcat || p.category === S.pcat);
    const card = p => {
      const id = (p.url.match(/^https:\/\/www\.pinterest\.com\/pin\/(\d+)/) || [])[1], cap = p.title || byProp(p.proposal_id)?.name || p.category || (S.edit ? "Dodaj opis" : "");
      return `<figure class="pin">${signed[p.photo] ? `<button class="ph" type="button" data-a="pin" data-id="${p.id}" aria-label="Edytuj: ${esc(cap)}"><img src="${esc(signed[p.photo])}" alt="${esc(p.title)}" loading="lazy"></button>` : id ? `<div class="pinf"><iframe src="https://assets.pinterest.com/ext/embed.html?id=${id}" title="${esc(p.title || "Pin z Pinteresta")}" loading="lazy"></iframe></div>` : `<a href="${esc(link(p.url))}" target="_blank" rel="noopener noreferrer">${esc(link(p.url) && new URL(link(p.url)).hostname)}</a>`}<button class="cap" type="button" data-a="pin" data-id="${p.id}">${esc(cap)}</button></figure>`;
    };
    return `<div class="head"><h2>Inspiracje</h2><div class="row"><button class="btn" type="button" data-a="board-new">Połącz Pinterest</button><button class="btn pri" type="button" data-a="pin-new">Dodaj inspirację</button></div></div>
    <div class="chips"><button type="button" data-a="board" data-id="" aria-pressed="${!b}">Nasza tablica</button>${D.boards.map(x => `<button type="button" data-a="board" data-id="${x.id}" aria-pressed="${b === x}">Pinterest: ${esc(x.title)}</button>`).join("")}</div>
    ${b ? `<div id="board"></div><div class="row"><a class="btn" href="${esc(b.url)}" target="_blank" rel="noopener noreferrer">Otwórz w Pintereście</a><button class="btn red" type="button" data-a="board-del" data-id="${b.id}">Odłącz tablicę</button></div><p class="mut sm ed" style="margin-top:10px">Nowe piny dodawaj w Pintereście, tablica pokaże do 50 pinów. Jeśli nic się nie wyświetla, sprawdź, czy tablica nie jest ukryta i czy przeglądarka nie blokuje Pinteresta.</p>`
        : `${used.length > 1 ? `<div class="chips"><button type="button" data-a="pcat" data-c="" aria-pressed="${!S.pcat}">Wszystkie</button>${used.map(c => `<button type="button" data-a="pcat" data-c="${esc(c)}" aria-pressed="${S.pcat === c}">${esc(c)}</button>`).join("")}</div>` : ""}${l.length ? `<div class="pins">${l.map(card).join("")}</div>` : `<div class="empty">${S.edit ? `<p>Tu trafią Wasze własne zdjęcia i pojedyncze piny. Każdy możesz przypisać do propozycji.</p><button class="btn pri" type="button" data-a="pin-new">Dodaj inspirację</button>` : `<p>Nie ma tu jeszcze zdjęć.</p>`}</div>`}`}`;
  },
  goscie() {
    const G = D.guests, n = r => G.filter(g => g.rsvp === r).length, live = G.filter(g => g.rsvp !== "nie"), q = S.q.toLowerCase();
    const l = G.filter(g => (!S.rsvp || g.rsvp === S.rsvp) && (!q || [g.name, g.invite, g.side, g.seat, g.diet].join(" ").toLowerCase().includes(q)));
    const groups = new Map(); for (const g of l) { const k = g.invite || "\uffff"; groups.set(k, [...(groups.get(k) || []), g]); }
    return `<div class="head"><h2>Goście</h2><div class="row">${G.length ? `<button class="btn" type="button" data-a="csv">Pobierz listę</button>` : ""}<button class="btn pri" type="button" data-a="guest-new">Dodaj gości</button></div></div>
    ${G.length ? `<div class="sum"><span><b>${G.length}</b>na liście${D.w.guests_plan ? ` z ${D.w.guests_plan}` : ""}</span><span><b>${n("tak")}</b>będzie</span><span><b>${n("nie")}</b>nie będzie</span><span>${num(live.filter(g => g.child).length, "dziecko", "dzieci", "dzieci")}</span><span>${num(live.filter(g => g.lodging).length, "nocleg", "noclegi", "noclegów")}</span><span>${num(live.filter(g => g.diet).length, "dieta", "diety", "diet")}</span></div>
    <input class="search" id="q" type="search" placeholder="Szukaj gościa" aria-label="Szukaj gościa" value="${esc(S.q)}" style="margin-bottom:12px"><div class="chips"><button type="button" data-a="rsvp" data-c="" aria-pressed="${!S.rsvp}">Wszyscy</button>${RSVP.map(([k, t]) => `<button type="button" data-a="rsvp" data-c="${k}" aria-pressed="${S.rsvp === k}">${t} ${n(k)}</button>`).join("")}</div>
    ${[...groups].sort((a, b) => a[0].localeCompare(b[0], "pl")).map(([k, gs]) => `<section class="inv"><h3>${k === "\uffff" ? "Bez wspólnego zaproszenia" : esc(k)}</h3><ul class="list">${gs.map(g => `<li><button class="main" type="button" data-a="guest" data-id="${g.id}"><b>${esc(g.name)}</b><small>${[g.child && "dziecko", g.side, g.seat && "stół " + g.seat, g.diet, g.lodging && "nocleg", g.transport && "transport"].filter(Boolean).map(esc).join(", ")}</small></button><select class="st ${g.rsvp}" data-rsvp="${g.id}" aria-label="Odpowiedź: ${esc(g.name)}">${opts(RSVP, g.rsvp)}</select></li>`).join("")}</ul></section>`).join("") || `<p class="mut">Nikt nie pasuje do tego wyszukiwania.</p>`}`
        : `<div class="empty"><p>Wklej od razu kilka osób, każdą w osobnej linii. Potem zaznaczysz odpowiedzi, diety, noclegi i stoły.</p><button class="btn pri" type="button" data-a="guest-new">Dodaj gości</button></div>`}`;
  },
  ustawienia() {
    const base = location.origin + location.pathname.replace(/index\.html$/, ""), ics = base + "kalendarz.ics?k=" + D.w.ics_token, me = S.user.id;
    return `<div class="set"><section><h2>Ślub</h2><p>${D.w.guests_plan ? `Planujecie ${pl(D.w.guests_plan, "gościa", "gości", "gości")}. ` : ""}Zbiory: ${D.w.categories.map(esc).join(", ")}.</p><button class="btn" type="button" data-a="set">Zmień nazwę, datę, liczbę gości i zbiory</button></section>
    <section><h2>Kto może edytować</h2><ul class="list" style="width:100%">${D.people.map(p => `<li><span class="main">${esc(p.email)}</span>${p.user_id === me ? `<span class="mut sm">to Ty</span>` : `<button class="lnk" type="button" data-a="kick" data-id="${p.user_id}">Usuń dostęp</button>`}</li>`).join("")}</ul>
    <p>Wyślij ten link osobie, z którą planujesz. Po założeniu konta będzie mogła zmieniać wszystko. ${D.w.is_public ? "Pozostali mogą tylko oglądać, bez listy gości, kontaktów i notatek." : "Nikt inny nie widzi planu."}</p><input readonly id="inv" aria-label="Link zaproszenia" value="${esc(base + "#dolacz=" + D.w.invite_token)}"><div class="row"><button class="btn pri" type="button" data-a="copy" data-t="inv">Skopiuj link zaproszenia</button><button class="lnk" type="button" data-a="new-token" data-k="invite_token">Unieważnij i utwórz nowy</button></div></section>
    <section><h2>Kalendarz w telefonie</h2><p>Terminy ze strony mogą się same pokazywać w kalendarzu telefonu. Na iPhonie dotknij „Dodaj do iPhone’a”. W Kalendarzu Google otwórz na komputerze „Inne kalendarze”, „Z adresu URL” i wklej skopiowany adres.</p><input readonly id="ics" aria-label="Adres kalendarza" value="${esc(ics)}"><div class="row"><a class="btn" href="${esc(ics.replace(/^https?:/, "webcal:"))}">Dodaj do iPhone’a</a><button class="btn" type="button" data-a="copy" data-t="ics">Skopiuj adres kalendarza</button><button class="lnk" type="button" data-a="new-token" data-k="ics_token">Unieważnij i utwórz nowy</button></div><p class="mut sm">Kto ma ten adres, widzi terminy, więc nie publikuj go. Zmiany w Kalendarzu Google mogą pojawiać się z opóźnieniem do doby.</p></section>
    <section><button class="btn" type="button" data-a="logout">Wyloguj</button></section></div>`;
  }
};
function setForm() {
  form({
    title: "Ustawienia ślubu", row: { ...D.w, categories: D.w.categories.join("\n") }, fields: [["name", "Nazwa", "wide"], ["day", "Data ślubu", "date"], ["guests_plan", "Planowana liczba gości", "number"], ["categories", "Zbiory, każdy w osobnej linii", "area"], ["is_public", "Każdy, kto zna adres strony, może oglądać plan", "check"]],
    save: async o => {
      must(o.name, "Wpisz nazwę."); whole(o.guests_plan, "Liczba gości musi być całkowita."); o.categories = [...new Set(o.categories.split("\n").map(s => s.trim()).filter(Boolean))]; must(o.categories.length, "Zostaw co najmniej jeden zbiór.");
      D.w = await ask(sb.from("wesele").update(o).eq("id", D.w.id).select().single()); toast("Zapisane");
    }
  });
}
const Err = () => (S.err ? `<p class="err" role="alert">${esc(S.err)}</p>` : "") + (S.info ? `<p role="status">${esc(S.info)}</p>` : "");
function render() {
  const a = document.activeElement, fid = a?.closest?.("#app") && a.id, pos = fid && a.selectionStart, em = $("#em")?.value;
  if (S.phase !== "ok") {
    topEl.innerHTML = nav.innerHTML = "";
    app.innerHTML = S.phase === "load" ? `<p class="mut">Wczytywanie…</p>`
      : S.phase === "login" ? `<form class="login" id="login"><h1>Ślub i wesele</h1><p>${store.get("wesele_zaproszenie") ? "Masz zaproszenie do wspólnego planowania. Załóż konto albo zaloguj się, żeby dołączyć." : "Logowanie jest potrzebne tylko do edycji."}</p>${Err()}<label>E-mail<input id="em" type="email" autocomplete="email" value="${esc(em || "")}"></label><label>Hasło<input id="pw" type="password" autocomplete="current-password"></label><button class="btn pri" type="submit">Zaloguj</button><button class="btn" type="button" data-a="signup">Załóż konto</button><a class="lnk" href="#start">Wróć do planu</a></form>`
        : S.phase === "new" ? (S.admin ? `<form class="login" id="new"><h1>Zacznijmy od daty</h1>${Err()}<label>Nazwa, np. Wasze imiona<input id="nn" type="text"></label><label>Data ślubu, jeśli już jest<input id="nd" type="date"></label><button class="btn pri" type="submit">Utwórz plan</button></form>`
          : `<div class="login"><h1>Ślub i wesele</h1>${Err()}<p>Plan nie jest jeszcze udostępniony do oglądania.</p>${S.user ? `<button class="btn" type="button" data-a="logout">Wyloguj</button>` : `<a class="btn pri" href="#edycja">Zaloguj się do edycji</a>`}</div>`)
          : `<div class="login"><h1>Nie udało się wczytać planu</h1>${Err()}<button class="btn pri" type="button" data-a="retry">Spróbuj ponownie</button><button class="lnk" type="button" data-a="logout">Wyloguj</button></div>`;
    return;
  }
  document.title = D.w.name; document.body.classList.toggle("view", !S.edit);
  if (!S.edit && ["goscie", "ustawienia"].includes(S.view)) S.view = "start";
  topEl.innerHTML = head();
  nav.innerHTML = VIEWS.filter(v => S.edit || v[0] !== "goscie").map(([k, n]) => `<a href="#${k}"${S.view === k ? ' aria-current="page"' : ""}>${n}</a>`).join("");
  app.innerHTML = (S.err ? Err() : "") + V[S.view]();
  if (S.view === "inspiracje") {
    const b = D.boards.find(x => x.id === S.board); if (b) mountBoard(b);
    fitPins();
  }
  if (fid) { const el = document.getElementById(fid); if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(pos, pos); } catch { } } }
}
function fitPins() { document.querySelectorAll(".pinf").forEach(p => { const s = p.clientWidth / 236; p.firstElementChild.style.transform = `scale(${s})`; p.style.height = 445 * s + "px"; }); }
function route() {
  const h = location.hash.slice(1), m = h.match(/^dolacz=([0-9a-f-]{36})$/i);
  if (m) { store.set("wesele_zaproszenie", m[1]); history.replaceState(null, "", location.pathname + "#edycja"); if (S.user) return boot(); S.view = "login"; S.phase = "login"; return render(); }
  S.err = S.info = "";
  if (h === "edycja" && !S.user) { S.view = "login"; S.phase = "login"; return render(); }
  S.view = V[h] ? h : "start";
  if (S.phase === "login") { S.phase = "load"; render(); return boot(); }
  if (S.phase === "ok") { render(); scrollTo(0, 0); }
}

// ---------- zdarzenia ----------
const go = v => { if (location.hash === "#" + v) route(); else location.hash = v; };
function csv() {
  const c = v => { v = String(v ?? ""); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }, y = v => v ? "tak" : "";
  const L = [["Imię i nazwisko", "Zaproszenie", "Od kogo", "Odpowiedź", "Dziecko", "Stół", "Dieta", "Nocleg", "Transport", "Kontakt", "Notatki"], ...D.guests.map(g => [g.name, g.invite, g.side, name(RSVP, g.rsvp), y(g.child), g.seat, g.diet, y(g.lodging), y(g.transport), g.contact, g.notes])];
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + L.map(r => r.map(c).join(";")).join("\r\n")], { type: "text/csv" })); a.download = "goscie.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5e3);
}
const EDIT = new Set(["ev-new", "ev", "ev-for", "prop", "prop-new", "guest", "guest-new", "pin", "pin-new", "board-new", "board-del", "set", "go-set", "del", "kick", "new-token", "csv"]);
const twice = (b, t) => { if (b.dataset.sure) return true; b.dataset.sure = 1; const o = b.textContent; b.textContent = t; setTimeout(() => { delete b.dataset.sure; b.textContent = o; }, 4000); };
const A = {
  close: () => dlg.close(), "ev-new": () => evForm(null, S.view === "kalendarz" ? { day: S.day } : { day: today() }), ev: b => evForm(D.events.find(e => e.id === b.dataset.id)),
  "ev-for": () => submit(p => evForm(null, { proposal_id: p.id, day: today() })),
  prop: b => propForm(byProp(b.dataset.id)), "prop-new": () => propForm(), guest: b => guestForm(D.guests.find(g => g.id === b.dataset.id)), "guest-new": () => guestForm(),
  pin: b => pinForm(D.pins.find(p => p.id === b.dataset.id)), "pin-new": () => pinForm(), "board-new": boardForm, set: setForm, csv,
  cat: b => { S.cat = b.dataset.c; S.view === "propozycje" ? render() : go("propozycje"); }, sort: () => { S.sort = !S.sort; render(); }, guests: () => go("goscie"), "go-set": setForm,
  rsvp: b => { S.rsvp = b.dataset.c; render(); }, pcat: b => { S.pcat = b.dataset.c; render(); }, board: b => { S.board = b.dataset.id; render(); },
  day: b => { S.day = b.dataset.d; S.month = S.day.slice(0, 7); S.view === "kalendarz" ? render() : go("kalendarz"); },
  pick: b => { S.day = b.dataset.d; S.month = S.day.slice(0, 7); render(); }, tod: () => { S.day = today(); S.month = S.day.slice(0, 7); render(); },
  mon: b => { const [y, m] = S.month.split("-").map(Number), d = new Date(y, m - 1 + +b.dataset.n, 1); S.month = ymd(d).slice(0, 7); render(); },
  del: async b => { if (!twice(b, "Na pewno usunąć?")) return; const [k, id] = F.del; await remove(k, id); dlg.close(); render(); toast("Usunięte"); },
  "board-del": async b => { if (!twice(b, "Na pewno odłączyć?")) return; await remove("boards", b.dataset.id); S.board = ""; render(); },
  kick: async b => { if (!twice(b, "Na pewno?")) return; await ask(sb.from("wesele_osoby").delete().eq("wesele_id", D.w.id).eq("user_id", b.dataset.id)); D.people = D.people.filter(p => p.user_id !== b.dataset.id); D.w = await ask(sb.from("wesele").update({ invite_token: crypto.randomUUID(), ics_token: crypto.randomUUID() }).eq("id", D.w.id).select().single()); render(); toast("Dostęp usunięty, linki zmienione"); },
  "new-token": async b => { if (!twice(b, "Stary przestanie działać. Potwierdź")) return; D.w = await ask(sb.from("wesele").update({ [b.dataset.k]: crypto.randomUUID() }).eq("id", D.w.id).select().single()); render(); toast("Gotowe, wyślij nowy link"); },
  copy: async b => { const i = $("#" + b.dataset.t); try { await navigator.clipboard.writeText(i.value); toast("Skopiowane"); } catch { i.focus(); i.select(); toast("Zaznaczone, skopiuj ręcznie"); } },
  retry: () => { S.phase = "load"; render(); boot(); }, logout: async () => { await sb.auth.signOut(); location.hash = ""; location.reload(); },
  signup: async () => {
    const email = $("#em").value.trim().toLowerCase(), password = $("#pw").value; S.err = S.info = "";
    if (!email || password.length < 8) S.err = "Wpisz e-mail i hasło, które ma co najmniej 8 znaków.";
    else { const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }); if (error) S.err = /registered/i.test(error.message) ? "Takie konto już istnieje. Zaloguj się." : msg(error); else if (!data.session) S.info = "Konto założone. Jeśli przyjdzie e-mail, potwierdź adres i wróć się zalogować."; }
    if (S.phase === "login") render();
  }
};
document.addEventListener("click", async e => {
  if (e.target === dlg && !dlg.querySelector("form")) return dlg.close();
  const b = e.target.closest("[data-a]"); if (!b || (!S.edit && EDIT.has(b.dataset.a))) return;
  try { await A[b.dataset.a]?.(b); } catch (x) { const f = dlg.open && $("#ferr"); f ? f.textContent = msg(x) : toast(msg(x)); }
});
document.addEventListener("submit", async e => {
  e.preventDefault();
  if (e.target.closest("dialog")) return submit();
  if (e.target.id === "login") {
    S.err = S.info = ""; const { error } = await sb.auth.signInWithPassword({ email: $("#em").value.trim().toLowerCase(), password: $("#pw").value });
    if (error) { S.err = /confirm/i.test(error.message) ? "Najpierw potwierdź adres linkiem z e-maila." : /invalid|missing/i.test(error.message) ? "Nieprawidłowy e-mail lub hasło." : msg(error); render(); }
  }
  if (e.target.id === "new") { try { await ask(sb.rpc("wesele_zaloz", { p_name: $("#nn").value, p_day: $("#nd").value || null })); await boot(); } catch (x) { S.err = msg(x); render(); } }
});
document.addEventListener("change", async e => {
  const d = e.target.dataset, [k, id, row] = d.status ? ["props", d.status, { status: e.target.value }] : d.rsvp ? ["guests", d.rsvp, { rsvp: e.target.value }] : d.done ? ["events", d.done, { done: e.target.checked }] : [];
  if (!k) return;
  try { await save(k, row, id); } catch (x) { toast(msg(x)); } render();
  if (dlg.open && d.done) e.target.closest("li").classList.toggle("done", e.target.checked);
});
document.addEventListener("input", e => { if (e.target.id === "q") { S.q = e.target.value; render(); } });
addEventListener("hashchange", route);
let rw = innerWidth; addEventListener("resize", () => { if (innerWidth !== rw) { rw = innerWidth; if (S.phase === "ok") { topEl.innerHTML = head(); fitPins(); } } });

route();
sb.auth.onAuthStateChange((ev, s) => {
  const was = S.user?.id; S.user = s?.user || null;
  if (!s) { if (S.phase !== "login") boot(); } else if (was !== s.user.id) { S.phase = "load"; setTimeout(boot, 0); }
});
