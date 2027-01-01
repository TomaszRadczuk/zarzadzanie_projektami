// Ślub i wesele. Zwykły moduł JS bez budowania; dane w Supabase (tabele wesele_*), uprawnienia w bazie (RLS).
const CFG = window.APP_CONFIG, sb = window.supabase.createClient(CFG.url, CFG.key);
// klient bez logowania: tak widzą stronę wszyscy poza osobami z prawem edycji
const pub = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "slub-podglad" } });
const PUB = {
  wesele: "id,name,day,guests_plan,categories,is_public,created_at",
  props: "id,wesele_id,category,name,status,place,url,price,per_person,capacity,free_dates,photo,created_at",
  events: "id,wesele_id,title,day,start,finish,kind,categories,proposal_id,place,done,created_at", boards: "*", pins: "*"
};
const $ = s => document.querySelector(s), app = $("#app"), topEl = $("#top"), nav = $("#nav"), dlg = $("#dlg");
const VIEWS = [["start", "Start"], ["propozycje", "Propozycje"], ["kalendarz", "Kalendarz"], ["inspiracje", "Inspiracje"], ["goscie", "Goście"], ["stoly", "Stoły"], ["budzet", "Budżet"]];
const PRIV = ["goscie", "stoly", "budzet", "ustawienia"]; // tylko dla osób z prawem edycji
const STATUS = [["pomysl", "Pomysł"], ["kontakt", "Pytamy"], ["spotkanie", "Umówione"], ["wybrane", "Wybrane"], ["odpada", "Odpada"]];
const RSVP = [["lista", "Na liście"], ["zaproszony", "Zaproszony"], ["tak", "Będzie"], ["nie", "Nie będzie"]];
const KIND = [["spotkanie", "Spotkanie, oglądanie"], ["targi", "Targi, wydarzenie"], ["zadanie", "Do zrobienia"], ["platnosc", "Płatność"], ["inne", "Inne"]];
const TBL = { props: "wesele_propozycje", events: "wesele_terminy", guests: "wesele_goscie", budget: "wesele_budzet", tables: "wesele_stoly", boards: "wesele_tablice", pins: "wesele_inspiracje" };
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
const D = { w: null, props: [], events: [], guests: [], budget: [], tables: [], boards: [], pins: [], people: [] };
const S = { user: null, phase: "load", err: "", info: "", view: "start", cat: "", sort: "", rsvp: "", q: "", month: today().slice(0, 7), day: today(), board: null, pcat: "", ecat: "", admin: false, edit: false, ge: false, gv: "wstepna", who: "", side: "", mk: null, v: null, sel: "", pick: null, pre: null, sq: "" };
const signed = {};
const byProp = id => D.props.find(p => p.id === id);
const evs = () => [...D.events].sort((a, b) => (a.day + (a.start || "")).localeCompare(b.day + (b.start || "")));
const coming = () => { const c = D.guests.filter(g => g.confirmed); return (c.length ? c : D.guests).filter(g => g.rsvp !== "nie").length; };
const who = id => { const p = D.people.find(x => x.user_id === id); return p ? p.name || p.email.split("@")[0] : id ? "" : "Claude"; };
const heads = () => D.w.guests_plan || coming();
const total = p => p.price == null ? null : p.per_person ? p.price * heads() : +p.price;

async function load() {
  // najpierw jako osoba z prawem edycji, a jeśli nią nie jest – podgląd
  let c = sb, w = S.user ? (await ask(sb.from("wesele").select("*").order("created_at").limit(1)))[0] : null;
  const edit = !!w, g = !edit && S.user ? await ask(sb.rpc("wesele_dla_gosci")) : null; // g: dostęp tylko do listy gości
  if (!w) { c = pub; w = (await ask(pub.from("wesele").select(PUB.wesele).order("created_at").limit(1)))[0] || g; if (g && w) w = { ...w, ...g }; }
  if (!w) { D.w = null; S.edit = S.ge = false; return; }
  const keys = Object.keys(TBL).filter(k => edit || PUB[k]);
  // Supabase oddaje najwyżej 1000 wierszy naraz
  const all = async k => { let out = [], n; do { n = await ask(c.from(TBL[k]).select(edit ? "*" : PUB[k]).eq("wesele_id", w.id).order("created_at").order("id").range(out.length, out.length + 999)); out = out.concat(n); } while (n.length === 1000); return out; };
  const [people, gl, ...r] = await Promise.all([edit || g ? ask(sb.from("wesele_osoby").select("*").eq("wesele_id", w.id)) : [], g ? ask(sb.from(TBL.guests).select("*").eq("wesele_id", w.id).order("created_at").order("id").limit(1000)) : [], ...keys.map(all)]);
  Object.assign(D, { w, people, guests: gl, budget: [], tables: [] }); keys.forEach((k, i) => D[k] = r[i]); S.edit = edit; S.ge = edit || !!g;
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
    if (S.ge) live();
    if (S.user && D.w && !S.ge && !S.err) S.err = "To konto nie ma prawa edycji, więc widzisz podgląd.";
    if (joined && !S.edit) { history.replaceState(null, "", "#goscie"); S.view = "goscie"; toast("Możesz już dodawać gości"); }
    else if (joined && !D.boards.length) { history.replaceState(null, "", "#inspiracje"); S.view = "inspiracje"; toast("Masz dostęp do edycji. Możesz od razu połączyć swój Pinterest."); }
    else if (!V[S.view]) { history.replaceState(null, "", "#start"); S.view = "start"; }
  } catch (e) { S.err = msg(e); S.phase = "fail"; }
  render();
}
let chan, lt;
const refresh = () => { clearTimeout(lt); lt = setTimeout(async () => { if (drag) return refresh(); try { await load(); if (drag) return refresh(); render(); } catch { } }, 400); };
function live() {
  if (chan) return;
  chan = sb.channel("wesele"); for (const t of Object.values(TBL)) chan.on("postgres_changes", { event: "*", schema: "public", table: t }, refresh);
  chan.subscribe();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.ge) refresh(); });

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
  if (k === "props") for (const x of [...D.events, ...D.pins, ...D.budget]) if (x.proposal_id === id) x.proposal_id = null;
  if (k === "tables") for (const g of D.guests) if (g.table_id === id) g.table_id = g.seat_no = null;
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
    if (type === "multi") return `<fieldset class="w multi" id="${id}"><legend>${label}</legend>${x.map(c => `<label><input type="checkbox" value="${esc(c)}"${(v[k] || []).includes(c) ? " checked" : ""}>${esc(c)}</label>`).join("")}</fieldset>`;
    if (type === "photo") return `<label class="w">${label}${signed[val] ? `<img class="prev" src="${esc(signed[val])}" alt="">` : ""}<input type="file" accept="image/*" id="${id}"></label>`;
    if (type === "select") return `<label>${label}<select id="${id}">${opts(x, val)}</select></label>`;
    if (type === "area") return `<label class="w">${label}<textarea id="${id}"${x ? ` placeholder="${esc(x)}"` : ""}>${esc(val)}</textarea></label>`;
    const list = Array.isArray(x) ? `<datalist id="${id}_l">${x.map(s => `<option value="${esc(s)}">`).join("")}</datalist>` : "";
    return `<label${type === "wide" ? ' class="w"' : ""}>${label}<input id="${id}" type="${type === "wide" ? "text" : type}" value="${esc(type === "time" ? hm(val) : val)}"${type === "number" ? ' min="0" step="any" inputmode="decimal"' : ""}${list ? ` list="${id}_l"` : x ? ` placeholder="${esc(x)}"` : ""}>${list}</label>`;
  };
  dlg.innerHTML = `<form class="form" novalidate><h2>${esc(o.title)}</h2>${o.pre || ""}${o.fields.map(field).join("")}${o.extra || ""}<p class="err w" id="ferr" role="alert"></p>
    <div class="foot">${o.del ? `<button class="btn red" type="button" data-a="del">Usuń</button>` : ""}<span class="sp"></span><button class="btn" type="button" data-a="close">Anuluj</button>${o.next ? `<button class="btn" type="button" data-a="inv-next">Zapisz i dodaj następne</button>` : ""}<button class="btn pri" type="submit">${o.cta || "Zapisz"}</button></div></form>`;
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
      if (type === "multi") out[k] = [...el.querySelectorAll("input:checked")].map(i => i.value);
      else if (type === "check") out[k] = el.checked;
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
// kategorie terminu: zaznaczone ręcznie, a bez nich zbiór powiązanej propozycji
const cats = e => e.categories?.length ? e.categories : byProp(e.proposal_id) ? [byProp(e.proposal_id).category] : [];
const evLi = e => {
  const p = byProp(e.proposal_id), late = e.day < today() && !e.done && (e.kind === "zadanie" || e.kind === "platnosc");
  return `<li class="${e.done ? "done" : ""}"><span class="date">${dt(e.day).getDate()}<small>${dt(e.day).toLocaleDateString("pl-PL", { month: "short" })}</small></span>
  <button class="main" type="button" data-a="ev" data-id="${e.id}"><b>${esc(e.title)}</b><small>${late ? '<span class="late">po terminie</span> ' : ""}${[hm(e.start) + (e.finish ? "–" + hm(e.finish) : ""), p?.name !== e.title && p?.name, e.place || p?.place].filter(Boolean).map(esc).join(", ") || name(KIND, e.kind)}</small>${cats(e).length ? `<span class="tags">${cats(e).map(c => `<span>${esc(c)}</span>`).join("")}</span>` : ""}</button>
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
    fields: [["title", "Co", "wide"], ["day", "Dzień", "date"], ["kind", "Rodzaj", "select", KIND], ["categories", "Czego dotyczy (można kilka)", "multi", [...new Set([...D.w.categories, ...(e?.categories || [])])]], ["start", "Od", "time"], ["finish", "Do", "time"],
    ["proposal_id", "Dotyczy propozycji", "select", [["", "Bez powiązania"], ...D.props.map(p => [p.id, p.name + " (" + p.category + ")"])]], ["place", "Miejsce, jeśli inne"], ["notes", "Notatki", "area"]],
    save: async o => {
      o.proposal_id = o.proposal_id || null; if (!o.title) o.title = byProp(o.proposal_id)?.name || "";
      must(o.title, "Wpisz, czego dotyczy termin."); must(o.day, "Wybierz dzień."); if (o.finish && !o.start) throw new Error("Podaj godzinę rozpoczęcia.");
      const r = await save("events", o, e?.id); S.day = r.day; S.month = r.day.slice(0, 7); S.ecat = ""; toast("Termin zapisany"); return r;
    }
  });
}
const TYPES = [["d", "Dorosły"], ["c", "Dziecko"], ["t", "Osoba towarzysząca"]], PLUS = "Osoba towarzysząca";
const tname = g => D.tables.find(t => t.id === g.table_id)?.name || "";
const typ = g => g.companion ? "t" : g.child ? "c" : "d", kindOf = t => ({ child: t === "c", companion: t === "t" });
const SIDES = ["Klaudia", "Tomek", "Wspólni znajomi"], sideOpts = v => [["", "Nie wybrano"], ...[...new Set([...SIDES, ...(v ? [v] : [])])].map(x => [x, x])];
const uniq = k => [...new Set(D.guests.map(x => x[k]).filter(Boolean))];
const rowHtml = () => `<div class="grow"><input type="text" class="nm" aria-label="Imię i nazwisko" placeholder="Imię i nazwisko" autocomplete="off"><select class="tp" aria-label="Kto">${opts(TYPES, "d")}</select></div>`;
// jedna karta = jedno zaproszenie; dopisanie do istniejącego: preset.group
function inviteForm(preset = {}) {
  const G = preset.group, first = G?.[0], label = G && (first.invite || first.name);
  form({
    title: G ? "Dopisz do: " + label : "Kogo zapraszamy razem?", row: { side: preset.side || first?.side || "" }, next: !G,
    pre: `<div class="w" id="rows">${rowHtml()}${G ? "" : rowHtml()}</div><p class="w"><button class="lnk" type="button" data-a="row-add">Dodaj kolejną osobę</button><br><span class="mut sm">Jedna karta to jedno zaproszenie. Puste wiersze pomijamy, a osoba towarzysząca może nie mieć nazwiska.</span></p>`,
    fields: [["side", "Od kogo", "select", sideOpts(preset.side || first?.side)], ...(G ? [] : [["invite", "Nazwa zaproszenia (opcjonalnie)", "text", "np. Nowakowie"]])],
    save: async o => {
      const l = [...document.querySelectorAll("#rows .grow")].map(e => ({ name: e.querySelector(".nm").value.trim(), t: e.querySelector(".tp").value })).filter(x => x.name || x.t === "t").map(x => ({ name: x.name || PLUS, ...kindOf(x.t) }));
      must(l.length, "Wpisz co najmniej jedną osobę."); must(G || l.some(x => !x.companion), "Wpisz też osobę, której dotyczy zaproszenie.");
      let inv = G ? label : o.invite;
      if (!inv && l.length > 1) inv = l.filter(x => !x.companion).map(x => x.name).join(", ");
      if (!G && inv) { const b = inv; for (let n = 2; D.guests.some(g => g.invite === inv); n++) inv = b + " (" + n + ")"; }
      if (G && !first.invite) await save("guests", { invite: inv }, first.id);
      const r = await ask(sb.from(TBL.guests).insert(l.map(x => ({ ...x, side: o.side, invite: inv || "", confirmed: !!first?.confirmed, wesele_id: D.w.id }))).select()); D.guests.push(...r);
      if (S.gv !== "wstepna" && !first?.confirmed) S.gv = "wstepna"; toast("Dodano: " + pl(r.length, "osoba", "osoby", "osób")); return o;
    }
  });
}
function pasteForm() {
  form({
    title: "Wklej listę", cta: "Dodaj", row: {}, fields: [["names", "Każda osoba w osobnej linii", "area", "Anna Kowalska\nJan Kowalski"], ["side", "Od kogo", "select", sideOpts()], ["invite", "Wspólne zaproszenie", "text", uniq("invite")]],
    extra: `<p class="w mut sm">Bez wspólnego zaproszenia każda osoba dostanie własne.</p>`,
    save: async ({ names, ...o }) => {
      const l = names.split("\n").map(s => s.trim()).filter(Boolean); must(l.length, "Wpisz co najmniej jedną osobę.");
      const r = await ask(sb.from(TBL.guests).insert(l.map(n => ({ ...o, name: n, wesele_id: D.w.id }))).select()); D.guests.push(...r); S.gv = "wstepna"; toast("Dodano: " + pl(r.length, "osoba", "osoby", "osób"));
    }
  });
}
function guestForm(g) {
  if (g.confirmed && !S.edit) return toast("Ten gość jest już zatwierdzony. Zmieni go osoba z pełną edycją.");
  form({
    title: g.name, row: { ...g, tp: typ(g) }, del: ["guests", g.id],
    pre: grp(g).length > 1 ? `<p class="w"><button class="lnk" type="button" data-a="inv-edit" data-id="${g.id}">Edytuj całe zaproszenie (${pl(grp(g).length, "osoba", "osoby", "osób")})</button></p>` : "",
    fields: [["name", "Imię i nazwisko", "wide"], ["tp", "Kto", "select", TYPES], ...(S.edit ? [["confirmed", "Zatwierdzony gość", "check"]] : []), ["invite", "Wspólne zaproszenie", "text", uniq("invite")], ["side", "Od kogo", "select", sideOpts(g.side)], ["rsvp", "Odpowiedź", "select", RSVP], ["lodging", "Potrzebuje noclegu", "check"], ["transport", "Potrzebuje transportu", "check"], ["diet", "Dieta, alergie", "wide"], ["contact", "Telefon lub e-mail", "wide"], ["notes", "Notatki", "area"]],
    save: async ({ tp, ...o }) => { if (!o.name && tp === "t") o.name = PLUS; must(o.name, "Wpisz imię i nazwisko."); await save("guests", { ...o, ...kindOf(tp) }, g.id); toast("Zapisane"); }
  });
}
// zmiany wielu osób naraz; porcjami, żeby adres zapytania nie był za długi
const parts = (l, n = 80) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
async function updMany(ids, o) { const out = []; for (const p of parts(ids)) { const r = await ask(sb.from(TBL.guests).update(o).in("id", p).select()); for (const x of r) { const i = D.guests.findIndex(g => g.id === x.id); if (i >= 0) D.guests[i] = x; } out.push(...r); } return out; }
async function dropMany(ids) { for (const p of parts(ids)) { await ask(sb.from(TBL.guests).delete().in("id", p)); D.guests = D.guests.filter(g => !p.includes(g.id)); } }
async function delMany(ids) { await dropMany(ids); S.mk = null; dlg.close(); render(); toast("Usunięto: " + pl(ids.length, "osoba", "osoby", "osób")); }
const freeInv = (b, skip = []) => { let inv = b; for (let n = 2; D.guests.some(g => g.invite === inv && !skip.includes(g.id)); n++) inv = b + " (" + n + ")"; return inv; };
const autoInv = l => l.filter(x => !x.companion).map(x => x.name).join(", ") || l[0].name;

// całe zaproszenie na jednej karcie
const perHtml = (g, n) => {
  const box = (k, t, v) => `<label class="ck"><input type="checkbox" data-k="${k}"${v ? " checked" : ""}>${t}</label>`, more = g && [g.rsvp !== "lista" && name(RSVP, g.rsvp), g.diet, g.lodging && "nocleg", g.transport && "transport", g.contact, g.notes].filter(Boolean).join(", ");
  return `<div class="per" ${g ? `data-id="${g.id}"` : ""}><div class="pl"><span class="no">${n}</span><input type="text" class="nm" data-k="name" aria-label="Imię i nazwisko" placeholder="Imię i nazwisko" autocomplete="off" value="${esc(g?.name)}"><button class="x" type="button" data-a="per-del" aria-label="Usuń osobę ${n}">Usuń</button><select data-k="tp" aria-label="Kto">${opts(TYPES, g ? typ(g) : "d")}</select></div>
  <details><summary>Szczegóły${more ? `: <span class="mut">${esc(more)}</span>` : ""}</summary><div class="pg"><label>Odpowiedź<select data-k="rsvp">${opts(RSVP, g?.rsvp || "lista")}</select></label><label>Telefon lub e-mail<input type="text" data-k="contact" value="${esc(g?.contact)}"></label><label>Dieta, alergie<input type="text" data-k="diet" value="${esc(g?.diet)}"></label><label>Notatki<input type="text" data-k="notes" value="${esc(g?.notes)}"></label>${box("lodging", "Potrzebuje noclegu", g?.lodging)}${box("transport", "Potrzebuje transportu", g?.transport)}${g ? box("split", "Przenieś na osobne zaproszenie") : ""}</div></details></div>`;
};
const renum = () => { let n = 0; for (const e of document.querySelectorAll("#pers .per")) e.querySelector(".no").textContent = e.classList.contains("gone") ? "–" : ++n; };
function groupForm(G) {
  if (G[0].confirmed && !S.edit) return toast("Ci goście są już zatwierdzeni. Zmieni ich osoba z pełną edycją.");
  const sides = [...new Set(G.map(g => g.side))], mixed = sides.length > 1, old = G[0].invite, MIX = "*";
  form({
    title: "Zaproszenie: " + (old || G[0].name), row: { invite: old, side: mixed ? MIX : sides[0], confirmed: G[0].confirmed },
    fields: [["invite", "Nazwa zaproszenia", "text", "np. Nowakowie"], ["side", "Od kogo", "select", [...(mixed ? [[MIX, "Różnie, bez zmian"]] : []), ...sideOpts(mixed ? "" : sides[0])]], ...(S.edit ? [["confirmed", "Zatwierdzone", "check"]] : [])],
    extra: `<div class="w" id="pers">${G.map((g, i) => perHtml(g, i + 1)).join("")}</div><p class="w"><button class="lnk" type="button" data-a="per-add">Dodaj osobę</button></p>`,
    save: async o => {
      const P = [...document.querySelectorAll("#pers .per")].map(e => { const v = {}; for (const i of e.querySelectorAll("[data-k]")) v[i.dataset.k] = i.type === "checkbox" ? i.checked : i.value.trim(); return { e, id: e.dataset.id, gone: e.classList.contains("gone"), ...v }; });
      const row = p => ({ name: p.name || (p.tp === "t" ? PLUS : ""), ...kindOf(p.tp), rsvp: p.rsvp, contact: p.contact, diet: p.diet, notes: p.notes, lodging: p.lodging, transport: p.transport });
      const live = P.filter(p => !p.gone && (p.id || p.name || p.tp === "t")).map(p => ({ ...p, row: row(p) })), stay = live.filter(p => !p.split);
      for (const p of live) must(p.row.name, "Wpisz imię i nazwisko każdej osoby.");
      let inv = o.invite; const mine = G.map(g => g.id);
      if (inv && inv !== old && D.guests.some(g => g.invite === inv && !mine.includes(g.id))) throw new Error("Jest już zaproszenie o tej nazwie. Wpisz inną albo połącz osoby przyciskiem „Zaznacz” na liście.");
      if (!inv && stay.length > 1) inv = freeInv(autoInv(stay.map(p => p.row)), mine);
      const all = { ...(o.side !== MIX && { side: o.side }), ...(S.edit && { confirmed: o.confirmed }) };
      for (const p of live.filter(p => p.id)) {
        const g = D.guests.find(x => x.id === p.id); if (!g) continue;
        const want = { ...p.row, ...all, invite: p.split ? "" : inv, ...(p.split && S.edit && g.invite_text && { invite_text: "" }) }, ch = Object.fromEntries(Object.entries(want).filter(([k, v]) => (g[k] ?? "") !== v));
        if (Object.keys(ch).length) await updMany([p.id], ch);
      }
      for (const p of live.filter(p => !p.id)) { const r = await ask(sb.from(TBL.guests).insert({ side: G[0].side, ...p.row, ...all, invite: inv || "", wesele_id: D.w.id }).select().single()); D.guests.push(r); p.e.dataset.id = r.id; }
      const gone = P.filter(p => p.gone && p.id).map(p => p.id); if (gone.length) await dropMany(gone);
      toast("Zapisane");
    }
  });
}
// wspólna zmiana dla zaznaczonych osób
function bulkForm() {
  const L = D.guests.filter(g => S.mk.has(g.id)); if (!L.length) return toast("Najpierw zaznacz osoby na liście.");
  const no = ["", "Bez zmian"], yn = [no, ["1", "Tak"], ["0", "Nie"]], ids = L.map(g => g.id);
  form({
    title: "Zmień: " + pl(L.length, "osoba", "osoby", "osób"), row: {}, del: true, ids, cta: "Zastosuj",
    pre: `<p class="w mut sm">${esc(L.map(g => g.name).join(", "))}</p>`,
    fields: [["side", "Od kogo", "select", [no, ...SIDES.map(x => [x, x]), ["-", "Nie wybrano"]]], ["tp", "Kto", "select", [no, ...TYPES]], ["inv", "Zaproszenie", "select", [no, ["join", "Połącz w jedno"], ["split", "Każda osoba osobno"]]], ["invite", "Nazwa, gdy łączysz", "text", uniq("invite")],
    ...(S.edit ? [["confirmed", "Lista", "select", [no, ["1", "Zatwierdzeni"], ["0", "Wstępna"]]]] : []), ["rsvp", "Odpowiedź", "select", [no, ...RSVP]], ["lodging", "Nocleg", "select", yn], ["transport", "Transport", "select", yn]],
    save: async o => {
      const ch = {}; if (o.side) ch.side = o.side === "-" ? "" : o.side; if (o.tp) Object.assign(ch, kindOf(o.tp)); if (o.rsvp) ch.rsvp = o.rsvp;
      for (const k of ["confirmed", "lodging", "transport"]) if (o[k]) ch[k] = o[k] === "1";
      if (o.invite && o.inv !== "join") throw new Error("Żeby użyć nazwy, wybierz „Połącz w jedno”.");
      if (o.inv === "split") ch.invite = "";
      if (o.inv === "join") { const ex = [...new Set(L.map(g => g.invite).filter(Boolean))], keep = ex.length === 1 && D.guests.every(g => g.invite !== ex[0] || ids.includes(g.id)); ch.invite = o.invite || (keep ? ex[0] : freeInv(autoInv(L), ids)); }
      if (o.inv && S.edit && L.some(g => g.invite_text)) ch.invite_text = "";
      must(Object.keys(ch).length, "Wybierz, co zmienić."); const r = await updMany(ids, ch); S.mk = null; toast("Zmieniono: " + pl(r.length, "osoba", "osoby", "osób"));
    }
  });
}
// ---------- zaproszenia ----------
const groupsOf = l => { const m = new Map(); for (const g of l) { const k = g.invite || g.id; m.set(k, [...(m.get(k) || []), g]); } return [...m.values()].sort((a, b) => (a[0].invite || a[0].name).localeCompare(b[0].invite || b[0].name, "pl")); };
const autoText = gs => {
  const n = gs.filter(g => !(g.companion && g.name === PLUS)), order = [...n.filter(g => !g.child), ...n.filter(g => g.child)].map(g => g.name), extra = gs.length - n.length;
  return (order.length > 1 ? order.slice(0, -1).join(", ") + " i " + order.at(-1) : order[0] || "") + (extra ? " z osobą towarzyszącą" : "");
};
const invites = () => groupsOf(D.guests.filter(g => g.confirmed && g.rsvp !== "nie")).map(gs => { const own = gs.map(g => g.invite_text).find(Boolean); return { gs, text: own || autoText(gs), own: !!own, kids: gs.filter(g => g.child).length }; });
function textForm(gs) {
  const cur = gs.map(g => g.invite_text).find(Boolean) || autoText(gs);
  form({
    title: "Tekst na zaproszeniu", row: { t: cur }, fields: [["t", "Tak ma być wydrukowane", "area"]], extra: `<p class="w mut">Zaproszeni: ${esc(gs.map(g => g.name).join(", "))}. Popraw odmianę, jeśli na zaproszeniu będzie „zapraszają Annę i Jana Nowaków”. Puste pole przywraca tekst automatyczny.</p>`,
    save: async o => { const r = await ask(sb.from(TBL.guests).update({ invite_text: o.t.replace(/\s*\n\s*/g, " ") }).in("id", gs.map(g => g.id)).select()); for (const x of r) D.guests[D.guests.findIndex(g => g.id === x.id)] = x; toast("Zapisane"); }
  });
}
const xlsx = () => book([["Nr", "Tekst na zaproszeniu", "Liczba osób", "W tym dzieci"], ...invites().map((v, i) => [i + 1, v.text, v.gs.length, v.kids])], [6, 70, 14, 14], "Zaproszenia", "zaproszenia.xlsx");
async function book(rows, widths, sheet, file) {
  const { zipSync, strToU8 } = await import("./lib/fflate.js"), x = v => esc(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
  const col = i => String.fromCharCode(65 + i), cell = (v, r, i, st) => typeof v === "number" ? `<c r="${col(i)}${r}" s="${st}"><v>${v}</v></c>` : `<c r="${col(i)}${r}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  const h = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', m = "http://schemas.openxmlformats.org/", o = m + "officeDocument/2006/relationships", ss = m + "spreadsheetml/2006/main";
  const f = {
    "[Content_Types].xml": `${h}<Types xmlns="${m}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${h}<Relationships xmlns="${m}package/2006/relationships"><Relationship Id="rId1" Type="${o}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${h}<workbook xmlns="${ss}" xmlns:r="${o}"><sheets><sheet name="${sheet}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${h}<Relationships xmlns="${m}package/2006/relationships"><Relationship Id="rId1" Type="${o}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${o}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${h}<styleSheet xmlns="${ss}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    "xl/worksheets/sheet1.xml": `${h}<worksheet xmlns="${ss}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => cell(v, i + 1, j, i ? 0 : 1)).join("")}</row>`).join("")}</sheetData></worksheet>`
  };
  dl(new Blob([zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(v)])))], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), file);
}

// ---------- stoły ----------
// Plan sali w SVG, 1 jednostka = 1 cm. Goście i stoły przeciągane przez Pointer Events (mysz, palec, rysik).
const SHAPES = [["okragly", "Okrągły"], ["prostokat", "Prostokątny lub kwadratowy"], ["owalny", "Owalny"], ["strefa", "Miejsce bez krzeseł (parkiet, DJ)"]];
const PRESET = [["Okrągły 150 cm, 8 osób", "okragly", 150, 150, 8], ["Okrągły 180 cm, 10 osób", "okragly", 180, 180, 10], ["Prostokątny 180 × 80 cm, 8 osób", "prostokat", 180, 80, 8], ["Prostokątny 240 × 90 cm, 10 osób", "prostokat", 240, 90, 10], ["Kwadratowy 90 cm, 4 osoby", "prostokat", 90, 90, 4], ["Para młoda 160 × 80 cm", "prostokat", 160, 80, 2, 1, "Para młoda"], ["Prezydialny 400 × 80 cm, 6 osób", "prostokat", 400, 80, 6, 1, "Stół prezydialny"], ["Parkiet 5 × 5 m", "strefa", 500, 500, 0, 0, "Parkiet"], ["DJ lub zespół 3 × 2 m", "strefa", 300, 200, 0, 0, "DJ"]];
const at = (t, n) => D.guests.find(g => g.table_id === t.id && g.seat_no === n), atT = t => D.guests.filter(g => g.table_id === t.id).sort((a, b) => a.seat_no - b.seat_no);
const initials = g => g.companion && g.name === PLUS ? "+1" : g.name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join("");
const sideCls = g => "s" + (SIDES.indexOf(g.side) + 1);
const guessSeats = (sh, w, h, one) => sh === "strefa" ? 0 : Math.max(1, one ? Math.floor(Math.max(w, h) / 60) : sh === "prostokat" ? 2 * Math.floor(Math.max(w, h) / 60) + (Math.min(w, h) >= 75 ? 2 * Math.floor(Math.min(w, h) / 75) : 0) : Math.round(Math.PI * (w + h) / 2 / 60));
function seatPos(t) { // miejsca względem środka stołu, zgodnie z ruchem wskazówek
  const n = t.seats, off = 30; if (!n || t.shape === "strefa") return [];
  if (t.shape !== "prostokat" && !t.one_side) return Array.from({ length: n }, (_, i) => { const a = (i / n - .25) * 2 * Math.PI; return { x: (t.w / 2 + off) * Math.cos(a), y: (t.h / 2 + off) * Math.sin(a) }; });
  const flip = t.h > t.w, L = Math.max(t.w, t.h), Q = Math.min(t.w, t.h), out = [];
  const e = t.one_side || n < 4 ? 0 : L > Q * 1.3 ? (n >= 6 && n % 2 === 0 || n % 2 ? 1 : 0) : Math.floor(n / 4), end2 = e && n % 2 && L > Q * 1.3 ? 0 : e, top = t.one_side ? n : Math.ceil((n - e - end2) / 2), bot = n - e - end2 - top;
  for (let i = 0; i < top; i++) out.push({ x: -L / 2 + L * (i + .5) / top, y: -Q / 2 - off });
  for (let i = 0; i < e; i++) out.push({ x: L / 2 + off, y: -Q / 2 + Q * (i + .5) / e });
  for (let i = bot - 1; i >= 0; i--) out.push({ x: -L / 2 + L * (i + .5) / bot, y: Q / 2 + off });
  for (let i = end2 - 1; i >= 0; i--) out.push({ x: -L / 2 - off, y: -Q / 2 + Q * (i + .5) / end2 });
  return flip ? out.map(p => ({ x: -p.y, y: p.x })) : out;
}
const reach = t => Math.hypot(t.w, t.h) / 2 * (t.shape === "okragly" ? .71 : 1) + (t.seats ? 55 : 0);
function freeSpot(t) {
  const R = reach(t), W = D.w.room_w, H = D.w.room_h, free = (x, y) => D.tables.every(o => Math.hypot(o.x - x, o.y - y) >= R + reach(o));
  for (let y = R; y <= Math.max(R, H - R); y += 50) for (let x = R; x <= Math.max(R, W - R); x += 50) if (free(x, y)) return { x: Math.round(x), y: Math.round(y) };
  return { x: Math.round(W / 2), y: Math.round(H / 2) };
}
const eligible = () => { const pre = S.pre ?? !D.guests.some(g => g.confirmed); return D.guests.filter(g => g.rsvp !== "nie" && (g.confirmed || pre)); };
function tableForm(t) {
  form({
    title: t ? t.name : "Dodaj stół", cta: t ? "Zapisz" : "Dodaj", row: t || { shape: "okragly", w: 150, h: 150, seats: 8, count: 1 }, del: t && ["tables", t.id],
    pre: t ? "" : `<div class="w multi">${PRESET.map((p, i) => `<button class="lock" type="button" data-a="t-preset" data-i="${i}">${p[0]}</button>`).join("")}</div>`,
    fields: [["shape", "Kształt", "select", SHAPES], ["w", "Szerokość w cm", "number"], ["h", "Głębokość w cm", "number"], ["seats", "Ile krzeseł", "number"], ["one_side", "Krzesła tylko z jednej strony", "check"], ["name", "Nazwa", "text", t ? "" : "np. Stół 1 (puste: numer)"], ...(t ? [] : [["count", "Ile takich stołów", "number"]])],
    save: async ({ count, ...o }) => {
      if (o.shape === "okragly") o.h = o.w;
      for (const k of ["w", "h"]) { must(o[k], "Podaj wymiary w centymetrach."); whole(o[k], "Wymiary podaj w pełnych centymetrach."); if (o[k] < 40 || o[k] > 3000) throw new Error("Wymiar musi mieć od 40 cm do 30 m."); }
      if (o.shape === "strefa") { o.seats = 0; o.one_side = false; } else if (o.seats == null) o.seats = guessSeats(o.shape, o.w, o.h, o.one_side);
      whole(o.seats, "Liczba krzeseł musi być całkowita."); if (o.seats > 60) throw new Error("Przy jednym stole może być najwyżej 60 krzeseł.");
      if (t) { must(o.name, "Wpisz nazwę stołu."); await save("tables", o, t.id); await syncSeats(t.id, o.seats); return toast("Zapisane"); }
      count = count ?? 1; whole(count, "Liczba stołów musi być całkowita."); if (count < 1 || count > 40) throw new Error("Naraz możesz dodać od 1 do 40 stołów.");
      let nr = Math.max(0, ...D.tables.map(x => +(x.name.match(/^Stół (\d+)$/) || [])[1] || 0)), last;
      for (let i = 0; i < count; i++) last = await save("tables", { ...o, name: o.name ? o.name + (count > 1 ? " " + (i + 1) : "") : o.shape === "strefa" ? "Parkiet" : "Stół " + ++nr, ...freeSpot(o) });
      S.sel = count === 1 ? last.id : ""; S.pick = null; S.v = null; toast(count === 1 ? "Dodane, przeciągnij na miejsce" : "Dodano stoły: " + count);
    }
  });
  dimLabels();
}
function dimLabels() { const s = $("#f_shape"); if (!s || !$("#f_h")) return; const o = s.value === "okragly", z = s.value === "strefa"; $("#f_w").parentElement.firstChild.data = o ? "Średnica w cm" : "Szerokość w cm"; $("#f_h").parentElement.hidden = o; $("#f_seats").parentElement.hidden = $("#f_one_side").parentElement.hidden = z; }
const syncSeats = (id, seats) => { for (const g of D.guests) if (g.table_id === id && g.seat_no > seats) g.table_id = g.seat_no = null; };
function roomForm() {
  form({ title: "Wielkość sali", row: { a: D.w.room_w / 100, b: D.w.room_h / 100 }, fields: [["a", "Szerokość w metrach", "number"], ["b", "Długość w metrach", "number"]], save: async o => { for (const v of [o.a, o.b]) if (!(v >= 3 && v <= 100)) throw new Error("Podaj wymiar od 3 do 100 metrów."); D.w = await ask(sb.from("wesele").update({ room_w: Math.round(o.a * 100), room_h: Math.round(o.b * 100) }).eq("id", D.w.id).select().single()); S.v = null; toast("Zapisane"); } });
}
async function seat(ids, table, n) {
  const r = await ask(sb.rpc("wesele_posadz", { p_guests: ids, p_table: table, p_seat: n })); for (const x of r) { const i = D.guests.findIndex(g => g.id === x.id); if (i >= 0) D.guests[i] = x; }
  S.pick = null; render();
}
const trySeat = (...a) => seat(...a).catch(e => { toast(msg(e)); render(); });
const hallXls = () => book([["Stół", "Miejsce", "Gość", "Kto", "Dieta, alergie"], ...D.tables.filter(t => t.seats).sort((a, b) => a.name.localeCompare(b.name, "pl", { numeric: true })).flatMap(t => atT(t).map(g => [t.name, g.seat_no, g.name, name(TYPES, typ(g)), g.diet]))], [22, 10, 36, 20, 36], "Stoły", "stoly.xlsx");

function hallSvg() {
  const W = D.w.room_w, H = D.w.room_h, body = t => t.shape === "okragly" || t.shape === "owalny" ? `<ellipse class="bd" rx="${t.w / 2}" ry="${t.h / 2}"/>` : `<rect class="bd" x="${-t.w / 2}" y="${-t.h / 2}" width="${t.w}" height="${t.h}" rx="${t.shape === "strefa" ? 0 : 6}"/>`;
  const one = t => {
    const n = atT(t).length;
    return `<g class="tb ${t.shape}${S.sel === t.id ? " sel" : ""}" data-t="${t.id}" transform="translate(${t.x} ${t.y}) rotate(${t.rot})" tabindex="0" role="button" aria-label="${esc(t.name)}${t.seats ? `, zajęte ${n} z ${t.seats}` : ""}">${body(t)}
    ${seatPos(t).map((p, i) => { const g = at(t, i + 1); return `<g class="seat${g ? " on " + sideCls(g) + (g.child ? " kid" : "") + (S.pick?.includes(g.id) ? " pk" : "") : ""}" data-s="${i + 1}"${g ? ` data-g="${g.id}"` : ""} transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${-t.rot})" tabindex="0" role="button" aria-label="${esc(t.name)}, miejsce ${i + 1}: ${g ? esc(g.name) : "wolne"}"><title>${g ? esc(g.name) : "Miejsce " + (i + 1)}</title><circle r="23"/><text dy="6">${g ? esc(initials(g)) : i + 1}</text></g>`; }).join("")}
    <g transform="rotate(${-t.rot})" class="lb"><text dy="${t.seats ? -2 : 8}">${esc(t.name)}</text>${t.seats ? `<text class="ct" dy="24">${n}/${t.seats}</text>` : ""}</g></g>`;
  };
  return `<svg id="hall" aria-label="Plan sali"><defs><pattern id="gr" width="100" height="100" patternUnits="userSpaceOnUse"><path d="M100 0H0V100"/></pattern></defs><rect class="room" width="${W}" height="${H}"/><rect width="${W}" height="${H}" fill="url(#gr)" pointer-events="none"/>${[...D.tables].sort((a, b) => (b.shape === "strefa") - (a.shape === "strefa") || (a.id === S.sel) - (b.id === S.sel)).map(one).join("")}</svg>`;
}
function setView() { const h = $("#hall"); if (!h) return; const r = h.getBoundingClientRect(); if (!r.width) return; h.setAttribute("viewBox", `${S.v.x} ${S.v.y} ${S.v.w} ${S.v.w * r.height / r.width}`); }
function fitView() {
  const h = $("#hall"); if (!h) return; const r = h.getBoundingClientRect(), T = D.tables;
  const x0 = T.length ? Math.min(...T.map(t => t.x - reach(t))) - 30 : 0, y0 = T.length ? Math.min(...T.map(t => t.y - reach(t))) - 30 : 0, x1 = T.length ? Math.max(...T.map(t => t.x + reach(t))) + 30 : D.w.room_w, y1 = T.length ? Math.max(...T.map(t => t.y + reach(t))) + 30 : D.w.room_h;
  const w = Math.max(x1 - x0, (y1 - y0) * r.width / r.height, 400); S.v = { x: (x0 + x1 - w) / 2, y: (y0 + y1 - w * r.height / r.width) / 2, w }; setView();
}
function zoom(f, cx, cy) { const r = $("#hall").getBoundingClientRect(); cx ??= r.left + r.width / 2; cy ??= r.top + r.height / 2; const p = toHall(cx, cy), w = Math.min(12000, Math.max(200, S.v.w * f)), k = w / S.v.w; S.v = { x: p.x - (p.x - S.v.x) * k, y: p.y - (p.y - S.v.y) * k, w }; setView(); }
const toHall = (cx, cy) => { const r = $("#hall").getBoundingClientRect(), k = S.v.w / r.width; return { x: S.v.x + (cx - r.left) * k, y: S.v.y + (cy - r.top) * k, k }; };
function hit(cx, cy) { // na co upuszczamy: lista gości, krzesło albo stół
  if (document.elementFromPoint(cx, cy)?.closest("#tray")) return { tray: true };
  const r = $("#hall").getBoundingClientRect(); if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return null;
  const p = toHall(cx, cy); let best = null;
  for (const t of D.tables) {
    if (!t.seats) continue;
    const a = -t.rot * Math.PI / 180, dx = p.x - t.x, dy = p.y - t.y, x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a);
    const d = t.shape === "prostokat" ? Math.hypot(Math.max(Math.abs(x) - t.w / 2, 0), Math.max(Math.abs(y) - t.h / 2, 0)) : Math.max(0, (Math.hypot(x / (t.w / 2), y / (t.h / 2)) - 1) * Math.min(t.w, t.h) / 2);
    if (d <= Math.max(60, 24 * p.k) && (!best || d < best.d)) best = { t, d, x, y };
  }
  if (!best) return null;
  let n = null, m = Math.max(32, 14 * p.k); seatPos(best.t).forEach((q, i) => { const d = Math.hypot(q.x - best.x, q.y - best.y); if (d < m) { m = d; n = i + 1; } });
  if (n && at(best.t, n) && 23 / p.k < 9) n = null; // przy małym powiększeniu nie zamieniamy ludzi przypadkiem
  return { t: best.t, n };
}
let drag = null; const ptrs = new Map();
const mark = h => { document.querySelectorAll("#seatw .hot").forEach(e => e.classList.remove("hot")); if (!h) return; (h.tray ? $("#tray") : h.n ? $(`[data-t="${h.t.id}"] [data-s="${h.n}"]`) : $(`[data-t="${h.t.id}"]`))?.classList.add("hot"); };
const endDrag = () => { drag?.ghost?.remove(); mark(null); document.body.classList.remove("dragging"); drag = null; };
function tapAt(el) {
  const g = el.closest("[data-g]"), s = el.closest("[data-s]"), t = el.closest("[data-t]"), ids = g?.dataset.g.split(",");
  if (S.pick && t && !(ids && S.pick.join() === ids.join())) { const T = D.tables.find(x => x.id === t.dataset.t); if (T.seats) return trySeat(S.pick, T.id, s ? +s.dataset.s : null); }
  if (g) { S.pick = S.pick?.join() === ids.join() ? null : ids; S.sel = ""; } else if (t) { S.sel = S.sel === t.dataset.t ? "" : t.dataset.t; S.pick = null; } else { S.sel = ""; S.pick = null; }
  render();
}
document.addEventListener("pointerdown", e => {
  if (S.view !== "stoly" || dlg.open || e.button > 0 || !e.target.closest?.("#hall,#tray")) return;
  const el = e.target, hall = el.closest("#hall"), g = el.closest("[data-g]"), t = el.closest("[data-t]"); if (!hall && !g) return;
  if (hall) { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (ptrs.size === 2) { if (drag?.type === "table" && drag.moved) Object.assign(drag.t, drag.from); endDrag(); const [a, b] = [...ptrs.values()]; drag = { type: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; return; } if (e.pointerType === "mouse") e.preventDefault(); }
  if (drag) return;
  const T = t && D.tables.find(x => x.id === t.dataset.t), touch = e.pointerType !== "mouse";
  // palcem: krzesło lub stół rusza się dopiero po zaznaczeniu, inaczej przesuwamy widok
  const type = g && (!hall || !touch || S.pick?.includes(g.dataset.g) || S.sel === T?.id) ? "guest" : T && (!touch || S.sel === T.id) ? "table" : "pan";
  drag = { type, id: e.pointerId, el, sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY, t: T, from: T && { x: T.x, y: T.y }, ids: g?.dataset.g.split(","), label: g && (g.dataset.l || D.guests.find(x => x.id === g.dataset.g)?.name) };
});
document.addEventListener("pointermove", e => {
  if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!drag) return;
  if (drag.type === "pinch") { if (ptrs.size < 2) return; const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, k = toHall(x, y).k; S.v.x -= (x - drag.x) * k; S.v.y -= (y - drag.y) * k; zoom(drag.d / Math.max(d, 1), x, y); Object.assign(drag, { d, x, y }); return; }
  if (e.pointerId !== drag.id) return;
  if (!drag.moved) { if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return; drag.moved = true; document.body.classList.add("dragging"); if (drag.type === "guest") { drag.ghost = document.createElement("div"); drag.ghost.className = "ghost"; drag.ghost.textContent = drag.label; document.body.append(drag.ghost); } }
  if (drag.type === "guest") { drag.ghost.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; mark(hit(e.clientX, e.clientY)); }
  else { const k = toHall(0, 0).k; if (drag.type === "pan") { S.v.x -= (e.clientX - drag.lx) * k; S.v.y -= (e.clientY - drag.ly) * k; setView(); } else { const c = (v, m) => Math.round(Math.min(m, Math.max(0, v)) / 10) * 10; drag.t.x = c(drag.from.x + (e.clientX - drag.sx) * k, D.w.room_w); drag.t.y = c(drag.from.y + (e.clientY - drag.sy) * k, D.w.room_h); $(`[data-t="${drag.t.id}"]`)?.setAttribute("transform", `translate(${drag.t.x} ${drag.t.y}) rotate(${drag.t.rot})`); } }
  drag.lx = e.clientX; drag.ly = e.clientY;
});
document.addEventListener("pointerup", e => {
  ptrs.delete(e.pointerId); if (!drag) return;
  if (drag.type === "pinch") { if (!ptrs.size) endDrag(); return; }
  if (e.pointerId !== drag.id) return; const d = drag, h = d.type === "guest" && d.moved && hit(e.clientX, e.clientY); endDrag();
  if (!d.moved) return tapAt(d.el);
  if (d.type === "guest" && h) return h.tray ? (d.ids.some(i => D.guests.find(g => g.id === i)?.table_id) && trySeat(d.ids, null, null)) : trySeat(d.ids, h.t.id, h.n);
  if (d.type === "table") { S.sel = d.t.id; S.pick = null; save("tables", { x: d.t.x, y: d.t.y }, d.t.id).catch(x => { Object.assign(D.tables.find(t => t.id === d.t.id), d.from); toast(msg(x)); }).finally(render); }
});
document.addEventListener("pointercancel", e => { ptrs.delete(e.pointerId); if (!drag || (drag.type !== "pinch" && e.pointerId !== drag.id)) return; if (drag.type === "table") Object.assign(drag.t, drag.from); const t = drag.type; endDrag(); if (t === "table") render(); });
document.addEventListener("keydown", e => { if (S.view !== "stoly" || dlg.open) return; if (e.key === "Escape" && (S.pick || S.sel)) { S.pick = null; S.sel = ""; return render(); } if ((e.key === "Enter" || e.key === " ") && e.target.closest?.("#hall [tabindex],#tray [data-g]")) { e.preventDefault(); tapAt(e.target); } });
document.addEventListener("wheel", e => { if (!e.target.closest?.("#hall") || !(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoom(Math.exp(e.deltaY * .004), e.clientX, e.clientY); }, { passive: false });

// ---------- budżet ----------
const cost = b => b.amount == null ? null : b.per_person ? b.amount * heads() : +b.amount;
const START = [["Sala i menu", "Sala i lokal"], ["Tort i słodkości", "Jedzenie i tort"], ["Alkohol i napoje", "Jedzenie i tort"], ["Opłaty za ślub", "Miejsce ślubu"], ["Fotograf i film", "Fotograf i film"], ["Zespół lub DJ", "Muzyka"], ["Kwiaty i dekoracje", "Kwiaty i dekoracje"], ["Suknia i dodatki", "Stroje i uroda"], ["Garnitur i dodatki", "Stroje i uroda"], ["Fryzura i makijaż", "Stroje i uroda"], ["Obrączki", "Inne"], ["Zaproszenia i papeteria", "Inne"], ["Noclegi gości", "Noclegi"], ["Transport", "Transport"], ["Rezerwa", "Inne"]];
function budgetForm(b) {
  const money = v => v === null ? 0 : v;
  if (b?.locked) return form({
    title: b.name, row: b, fields: [["paid", "Ile już zapłacone, w zł", "number"]],
    extra: `<p class="w mut">Decyzja podjęta: ${b.per_person ? zl(b.amount) + " za osobę" : zl(b.amount)}. Możesz tylko dopisywać wpłaty. Żeby zmienić resztę, odblokuj pozycję na liście.</p>${b.notes ? `<p class="w">${esc(b.notes)}</p>` : ""}`,
    save: async o => { await save("budget", { paid: money(o.paid) }, b.id); toast("Zapisane"); }
  });
  const list = [...new Set([...D.w.categories, ...(b?.category ? [b.category] : [])])];
  form({
    title: b ? b.name : "Nowa pozycja", row: b || { category: "Inne" }, del: b && ["budget", b.id],
    fields: [["name", "Na co", "wide"], ["category", "Kategoria", "select", [["", "Bez kategorii"], ...list.map(c => [c, c])]], ["proposal_id", "Propozycja", "select", [["", "Bez powiązania"], ...D.props.filter(p => p.status !== "odpada" || p.id === b?.proposal_id).map(p => [p.id, p.name])]], ["amount", "Kwota w zł", "number"], ["paid", "Już zapłacone", "number"], ["per_person", "Kwota jest za osobę", "check"], ["notes", "Notatki", "area"]],
    extra: `<p class="w mut sm">Jeśli wybierzesz propozycję i zostawisz pustą kwotę, wpisze się jej cena.</p>`,
    save: async o => {
      o.proposal_id = o.proposal_id || null; o.paid = money(o.paid); const p = byProp(o.proposal_id);
      if (!o.name) o.name = p?.name || ""; must(o.name, "Wpisz, czego dotyczy pozycja.");
      if (p && o.amount == null && p.price != null) { o.amount = +p.price; o.per_person = p.per_person; }
      await save("budget", o, b?.id); toast("Zapisane");
    }
  });
}
function limitForm() {
  form({ title: "Cały budżet", row: D.w, fields: [["budget", "Ile chcecie wydać, w zł", "number"], ["guests_plan", "Planowana liczba gości", "number"]],
    save: async o => { whole(o.guests_plan, "Liczba gości musi być całkowita."); D.w = await ask(sb.from("wesele").update(o).eq("id", D.w.id).select().single()); toast("Zapisane"); } });
}
async function lock(b) {
  if (b.amount == null) return toast("Najpierw wpisz kwotę");
  await save("budget", { locked: true }, b.id);
  const p = byProp(b.proposal_id), mark = p && p.status !== "wybrane"; if (mark) await save("props", { status: "wybrane" }, p.id);
  render(); toast(mark ? "Zablokowane. Propozycja oznaczona jako wybrana" : "Zablokowane");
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
function head() {
  const w = D.w.day, date = w ? dt(w).toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric" }) : S.edit ? `<button class="hl" type="button" data-a="go-set">Ustaw datę ślubu</button>` : "Data jeszcze nieustalona";
  return `<div class="hb"><h1>${esc(D.w.name)}</h1><p>${date}</p>${S.ge && !S.edit ? `<button class="hl" type="button" data-a="logout">Wyloguj</button>` : `<a class="hl" href="#${S.edit ? "ustawienia" : "edycja"}">${S.edit ? "Ustawienia" : "Edytuj"}</a>`}</div>${["start", "kalendarz"].includes(S.view) ? line() : ""}`;
}
const V = {
  start() {
    const t = today(), next = evs().filter(e => !e.done && (e.day >= t || e.kind === "zadanie" || e.kind === "platnosc")).slice(0, 6), yes = D.guests.filter(g => g.rsvp === "tak").length;
    return `<div class="start"><section><div class="head"><h2>Najbliższe terminy</h2><button class="btn pri" data-a="ev-new" type="button">Dodaj termin</button></div>
    ${next.length ? `<ul class="list">${next.map(evLi).join("")}</ul>` : `<p class="mut">Nic nie jest zaplanowane.${S.edit ? " Dodaj pierwsze spotkanie albo rzecz do zrobienia." : ""}</p>`}</section>
    <section><h2>Co już wybrane</h2><ul class="list">${D.w.categories.map(c => {
      const l = D.props.filter(p => p.category === c && p.status !== "odpada"), ch = l.filter(p => p.status === "wybrane");
      return `<li><button class="main" type="button" data-a="cat" data-c="${esc(c)}"><b>${esc(c)}</b><small>${ch.length ? esc(ch.map(p => p.name).join(", ")) : l.length ? pl(l.length, "propozycja", "propozycje", "propozycji") : "brak propozycji"}</small></button>${ch.length ? `<span class="sm" style="background:var(--leaf);padding:3px 10px;border-radius:12px">Wybrane</span>` : ""}</li>`;
    }).join("")}${S.ge ? `<li><button class="main" type="button" data-a="guests"><b>Goście</b><small>${D.guests.length ? `${D.guests.filter(g => g.confirmed).length} zatwierdzonych, ${D.guests.filter(g => !g.confirmed).length} na wstępnej liście${yes ? `, ${yes} potwierdziło` : ""}` : "lista jest pusta"}</small></button></li>` : ""}</ul></section></div>`;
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
    const [y, m] = S.month.split("-").map(Number), first = new Date(y, m - 1, 1), off = (first.getDay() + 6) % 7, days = new Date(y, m, 0).getDate(), every = evs(), used = [...new Set(every.flatMap(cats))].sort((a, b) => a.localeCompare(b, "pl")), t = today();
    if (S.ecat && !used.includes(S.ecat)) S.ecat = "";
    const all = S.ecat ? every.filter(e => cats(e).includes(S.ecat)) : every;
    let c = "";
    for (let i = 0; i < Math.ceil((off + days) / 7) * 7; i++) {
      const d = ymd(new Date(y, m - 1, 1 - off + i)), e = all.filter(x => x.day === d), wed = d === D.w.day;
      c += `<button type="button" class="day${d.slice(0, 7) !== S.month ? " off" : ""}${d === t ? " tod" : ""}${wed ? " wed" : ""}" data-a="pick" data-d="${d}" aria-pressed="${d === S.day}" aria-label="${long(d)}${wed ? ", dzień ślubu" : ""}${e.length ? ", " + pl(e.length, "termin", "terminy", "terminów") : ""}"><span class="n">${+d.slice(8)}</span>${wed ? `<span class="t">Ślub</span>` : ""}${e.slice(0, 3).map(x => `<span class="t ${x.kind}">${hm(x.start)} ${esc(x.title)}</span>`).join("")}${e.length > 3 ? `<span class="t">i jeszcze ${e.length - 3}</span>` : ""}<span class="dots">${e.slice(0, 4).map(() => "<i></i>").join("")}</span></button>`;
    }
    const sel = all.filter(x => x.day === S.day), free = D.props.filter(p => p.free_dates);
    return `<div class="head"><h2>${MON[m - 1][0].toUpperCase() + MON[m - 1].slice(1)} ${y}</h2><div class="row"><button class="btn" type="button" data-a="mon" data-n="-1" aria-label="Poprzedni miesiąc">‹</button><button class="btn" type="button" data-a="tod">Dziś</button><button class="btn" type="button" data-a="mon" data-n="1" aria-label="Następny miesiąc">›</button><button class="btn pri" type="button" data-a="ev-new">Dodaj termin</button></div></div>
    ${used.length ? `<div class="chips"><button type="button" data-a="ecat" data-c="" aria-pressed="${!S.ecat}">Wszystkie</button>${used.map(x => `<button type="button" data-a="ecat" data-c="${esc(x)}" aria-pressed="${S.ecat === x}">${esc(x)}</button>`).join("")}</div>` : ""}<div class="calw"><div class="cal">${["pon.", "wt.", "śr.", "czw.", "pt.", "sob.", "niedz."].map(x => `<span>${x}</span>`).join("")}${c}</div>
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
    if (S.gv === "zaproszenia" && !S.edit) S.gv = "wstepna";
    const pre = D.guests.filter(g => !g.confirmed), ok = D.guests.filter(g => g.confirmed), I = invites(), q = S.q.toLowerCase();
    const base = S.gv === "zatwierdzeni" ? ok : pre, adders = [...new Set(pre.map(g => g.added_by))];
    if (S.who && !adders.includes(S.who === "-" ? null : S.who)) S.who = "";
    const sk = g => g.side || "-", inSide = g => !S.side || sk(g) === S.side; if (S.side && !base.some(inSide)) S.side = "";
    const l = base.filter(g => inSide(g) && (S.gv !== "zatwierdzeni" || !S.rsvp || g.rsvp === S.rsvp) && (S.gv !== "wstepna" || !S.who || g.added_by === (S.who === "-" ? null : S.who)) && (!q || [g.name, g.invite, g.side, tname(g), g.diet].join(" ").toLowerCase().includes(q)));
    if (S.mk) S.mk = new Set(base.filter(g => S.mk.has(g.id)).map(g => g.id));
    let nr = 0; const box = on => `<i class="bx${on ? " on" : ""}" aria-hidden="true"></i>`;
    const norm = g => g.name.toLowerCase().replace(/\s+/g, " ").trim(), seen = {}; for (const g of D.guests) if (!g.companion) seen[norm(g)] = (seen[norm(g)] || 0) + 1;
    const li = (g, solo) => `<li><span class="no">${g.rsvp === "nie" ? "–" : ++nr}</span><button class="main${S.mk ? " mk" : ""}" type="button" data-a="${S.mk ? "mk" : "guest"}" data-id="${g.id}"${S.mk ? ` aria-pressed="${S.mk.has(g.id)}"` : ""}>${S.mk ? box(S.mk.has(g.id)) : ""}<span><b>${esc(g.name)}</b><small>${!g.companion && seen[norm(g)] > 1 ? '<span class="late">jest na liście dwa razy</span> ' : ""}${[g.companion && g.name !== PLUS && "osoba towarzysząca", g.child && "dziecko", g.side, solo && !g.confirmed && who(g.added_by) && "dodane: " + who(g.added_by), tname(g), g.diet, g.lodging && "nocleg", g.transport && "transport"].filter(Boolean).map(esc).join(", ")}</small></span></button>${S.mk ? "" : g.confirmed ? `<select class="st ${g.rsvp}" data-rsvp="${g.id}" aria-label="Odpowiedź: ${esc(g.name)}"${S.edit ? "" : " disabled"}>${opts(RSVP, g.rsvp)}</select>` : solo ? acts([g]) : ""}</li>`;
    const acts = (gs, many) => `<span class="acts">${many ? `<button class="lnk" type="button" data-a="inv-edit" data-id="${gs[0].id}" aria-label="Edytuj zaproszenie: ${esc(gs[0].invite)}">Edytuj</button>` : ""}<button class="lnk" type="button" data-a="grp-add" data-id="${gs[0].id}" aria-label="Dopisz osobę do: ${esc(gs[0].invite || gs[0].name)}">Dopisz osobę</button>${S.edit && !gs[0].confirmed ? `<button class="lock" type="button" data-a="grp-ok" data-id="${gs[0].id}">Zatwierdź</button>` : ""}</span>`;
    const sec = gs => {
      const n = gs[0].invite ? grp(gs[0]).length : 1; if (n === 1) return `<ul class="list solo">${li(gs[0], true)}</ul>`;
      const on = gs.every(g => S.mk?.has(g.id));
      return `<section class="inv"><div class="ih"><div><h3>${esc(gs[0].invite)}</h3><small class="mut">${gs.length < n ? `${gs.length} z ${n} osób` : pl(n, "osoba", "osoby", "osób")}${!gs[0].confirmed && who(gs[0].added_by) ? ", dodane: " + esc(who(gs[0].added_by)) : ""}</small></div>${S.mk ? `<button class="lnk" type="button" data-a="mk-ids" data-ids="${gs.map(g => g.id)}" data-on="${on ? "" : 1}">${on ? "Odznacz" : "Zaznacz"} zaproszenie</button>` : S.edit || !gs[0].confirmed ? acts(gs, true) : ""}</div><ul class="list">${gs.map(g => li(g)).join("")}</ul></section>`;
    };
    const tab = (k, t, n) => `<button type="button" data-a="gv" data-c="${k}" aria-pressed="${S.gv === k}">${t} ${n}</button>`, chips = (a, cur, list) => `<div class="chips">${list.map(([k, t]) => `<button type="button" data-a="${a}" data-c="${esc(k)}" aria-pressed="${cur === k}">${esc(t)}</button>`).join("")}</div>`;
    const live = l.filter(g => g.rsvp !== "nie"), c = f => live.filter(f).length;
    const all = base.filter(g => g.rsvp !== "nie").length;
    const sum = `<div class="sum"><span class="big">${num(live.length, "osoba", "osoby", "osób")}${live.length < all ? ` <span class="mut">z ${all}</span>` : ""}</span><span>${num(groupsOf(live).length, "zaproszenie", "zaproszenia", "zaproszeń")}</span><span>${num(c(g => !g.child), "dorosły", "dorosłych", "dorosłych")}</span><span>${num(c(g => g.child), "dziecko", "dzieci", "dzieci")}</span><span>w tym ${num(c(g => g.companion), "osoba towarzysząca", "osoby towarzyszące", "osób towarzyszących")}</span>${S.gv === "zatwierdzeni" ? `<span>${num(c(g => g.lodging), "nocleg", "noclegi", "noclegów")}</span><span>${num(c(g => g.diet), "dieta", "diety", "diet")}</span>` : ""}</div>`;
    let body;
    if (S.gv === "zaproszenia") {
      const auto = I.filter(v => !v.own).length;
      body = I.length ? `<div class="sum"><span>${num(I.length, "zaproszenie", "zaproszenia", "zaproszeń")}</span><span>${num(I.reduce((a, v) => a + v.gs.length, 0), "osoba", "osoby", "osób")}</span></div><p style="max-width:62ch">Sprawdź teksty, potem pobierz plik i wyślij go producentowi. Są w nim tylko teksty i liczba osób, bez diet i kontaktów.${auto ? ` <b>${pl(auto, "tekst jest jeszcze automatyczny", "teksty są jeszcze automatyczne", "tekstów jest jeszcze automatycznych")}.</b>` : ""}</p><div class="row" style="margin:12px 0 18px"><button class="btn pri" type="button" data-a="xlsx">Pobierz plik Excel</button><button class="btn" type="button" data-a="inv-copy">Skopiuj jako tekst</button></div>
      <ul class="list">${I.map((v, i) => `<li><button class="main" type="button" data-a="inv-text" data-id="${v.gs[0].id}"><b>${i + 1}. ${esc(v.text)}</b><small>${pl(v.gs.length, "osoba", "osoby", "osób")}${v.kids ? `, w tym ${pl(v.kids, "dziecko", "dzieci", "dzieci")}` : ""}${v.own ? "" : ", tekst automatyczny"}</small></button></li>`).join("")}</ul>` : `<div class="empty"><p>Zaproszenia powstają z zatwierdzonych gości. Zatwierdź kogoś na wstępnej liście, a pojawi się tutaj.</p></div>`;
    } else if (!base.length) body = `<div class="empty"><p>${S.gv === "zatwierdzeni" ? "Nikt nie jest jeszcze zatwierdzony. Zatwierdzaj gości na wstępnej liście." : D.guests.length ? "Wstępna lista jest pusta, wszyscy są zatwierdzeni." : "Dodawajcie tu wszystkich, których bierzecie pod uwagę. Potem zatwierdzicie tych, których na pewno zapraszacie."}</p>${S.gv === "wstepna" ? `<button class="btn pri" type="button" data-a="guest-new">Dodaj gości</button>` : ""}</div>`;
    else body = `${chips("side", S.side, [["", "Wszyscy " + all], ...[...SIDES, ...uniq("side").filter(x => !SIDES.includes(x)), "-"].map(x => [x, base.filter(g => g.rsvp !== "nie" && sk(g) === x).length]).filter(([x, n]) => n || x === S.side).map(([x, n]) => [x, (x === "-" ? "Nie podano" : x) + " " + n])])}${sum}${S.gv === "wstepna" && adders.length > 1 ? chips("who", S.who, [["", "Wszyscy"], ...adders.map(a => [a || "-", "Dodane: " + (who(a) || "?")])]) : ""}${S.gv === "zatwierdzeni" ? chips("rsvp", S.rsvp, [["", "Wszyscy"], ...RSVP.map(([k, t]) => [k, t + " " + ok.filter(g => g.rsvp === k).length])]) : ""}<input class="search" id="q" type="search" placeholder="Szukaj gościa" aria-label="Szukaj gościa" value="${esc(S.q)}">
      ${S.mk ? `<div class="mbar"><b>Zaznaczono ${S.mk.size}</b><button class="btn pri" type="button" data-a="bulk"${S.mk.size ? "" : " disabled"}>Zmień</button><button class="btn" type="button" data-a="mark">Zakończ</button><button class="lnk" type="button" data-a="mk-ids" data-ids="${l.map(g => g.id)}" data-on="${l.every(g => S.mk.has(g.id)) ? "" : 1}">${l.every(g => S.mk.has(g.id)) ? "Odznacz" : "Zaznacz"} wszystkie widoczne (${l.length})</button></div>` : S.edit || S.gv === "wstepna" ? `<button class="btn" type="button" data-a="mark" style="margin-bottom:12px">Zaznacz i zmień kilka osób</button>` : ""}
      ${groupsOf(l).map(sec).join("") || `<p class="mut" style="margin-top:16px">Nikt nie pasuje do tego wyszukiwania.</p>`}<div class="row" style="margin-top:24px">${S.edit && S.gv === "wstepna" && !q && !S.who && !S.side && !S.mk ? `<button class="btn" type="button" data-a="ok-all">Zatwierdź wszystkich (${pre.length})</button>` : ""}<button class="btn" type="button" data-a="csv">Pobierz całą listę</button></div>`;
    return `<div class="head"><h2>Goście</h2><div class="row"><button class="btn" type="button" data-a="guest-paste">Wklej listę</button><button class="btn pri" type="button" data-a="guest-new">Dodaj gości</button></div></div>
    <div class="chips tabs">${tab("wstepna", "Wstępna", pre.length)}${tab("zatwierdzeni", "Zatwierdzeni", ok.length)}${S.edit ? tab("zaproszenia", "Zaproszenia", I.length) : ""}</div>${body}`;
  },
  stoly() {
    const el = eligible(), un = el.filter(g => !g.table_id), q = S.sq.toLowerCase(), T = D.tables.find(t => t.id === S.sel), total = D.tables.reduce((a, t) => a + t.seats, 0), pre = S.pre ?? !D.guests.some(g => g.confirmed), hasPre = D.guests.some(g => !g.confirmed) && D.guests.some(g => g.confirmed);
    const chip = (ids, label, cls = "") => `<button type="button" class="gc ${cls}${S.pick?.join() === ids.join() ? " pk" : ""}" data-g="${ids.join()}" data-l="${esc(label)}" aria-pressed="${S.pick?.join() === ids.join()}">${esc(label)}</button>`;
    const list = groupsOf(un.filter(g => !q || (g.name + " " + g.invite).toLowerCase().includes(q))).map(gs => { const lab = g => g.companion && g.name === PLUS ? "+1: " + (gs[0].invite || "") : g.name; return gs.length > 1 ? `<div class="gg">${chip(gs.map(g => g.id), "Wszyscy: " + gs[0].invite + " (" + gs.length + ")", "all")}${gs.map(g => chip([g.id], lab(g), sideCls(g))).join("")}</div>` : `<div class="gg">${chip([gs[0].id], lab(gs[0]), sideCls(gs[0]))}</div>`; }).join("");
    const pg = S.pick?.map(i => D.guests.find(g => g.id === i)).filter(Boolean) || []; if (S.pick && pg.length !== S.pick.length) S.pick = null;
    const bar = S.pick ? `<b>${esc(pg.length > 1 ? pl(pg.length, "osoba", "osoby", "osób") + " razem" : pg[0].name)}</b><span class="mut">Dotknij stołu lub krzesła, żeby posadzić.</span>${pg.some(g => g.table_id) ? `<button class="lock" type="button" data-a="unseat">Zdejmij ze stołu</button>` : ""}<button class="lock" type="button" data-a="nopick">Anuluj</button>`
      : T ? `<b>${esc(T.name)}</b>${T.seats || T.shape !== "strefa" ? `<span class="stp"><button type="button" data-a="t-seats" data-n="-1" aria-label="Mniej krzeseł">−</button><span>${pl(T.seats, "krzesło", "krzesła", "krzeseł")}</span><button type="button" data-a="t-seats" data-n="1" aria-label="Więcej krzeseł">+</button></span>` : ""}<button class="lock" type="button" data-a="t-rot">Obróć</button><button class="lock" type="button" data-a="t-edit">Kształt i wielkość</button><button class="lock" type="button" data-a="t-copy">Powiel</button>${atT(T).length ? `<button class="lock" type="button" data-a="t-empty">Opróżnij</button>` : ""}${atT(T).length ? `<p class="mut sm">${atT(T).map(g => g.seat_no + ". " + esc(g.name) + (g.diet ? " (" + esc(g.diet) + ")" : "")).join(", ")}</p>` : ""}`
        : `<span class="mut">${D.tables.length ? "Przeciągnij gościa na stół albo krzesło. Dotknij stołu, żeby go przesunąć lub zmienić." : "Dodaj pierwszy stół, potem przeciągaj na niego gości."}</span>`;
    return `<div class="head"><h2>Stoły</h2><div class="row"><button class="btn" type="button" data-a="room">Wielkość sali</button>${D.guests.some(g => g.table_id) ? `<button class="btn" type="button" data-a="hall-xls">Pobierz listę</button>` : ""}<button class="btn pri" type="button" data-a="t-new">Dodaj stół</button></div></div>
    <div id="seatw"><div class="hallw"><div class="tbar">${bar}</div><div class="hallb">${hallSvg()}<div class="zm"><button type="button" data-a="zoom" data-f=".75" aria-label="Przybliż">+</button><button type="button" data-a="zoom" data-f="1.33" aria-label="Oddal">−</button><button type="button" data-a="fit">Całość</button></div></div></div>
    <aside class="trayw"><div class="th"><h3>Do posadzenia: ${un.length}</h3><span class="mut sm">Posadzeni: ${el.length - un.length} z ${el.length}, krzeseł: ${total}</span></div>${hasPre ? `<label class="ck"><input type="checkbox" id="spre"${pre ? " checked" : ""}>Pokaż też wstępną listę</label>` : ""}${un.length > 8 || q ? `<input id="sq" type="search" placeholder="Szukaj gościa" aria-label="Szukaj gościa do posadzenia" value="${esc(S.sq)}">` : ""}<div id="tray">${list || `<p class="mut">${q ? "Nikt nie pasuje." : D.guests.length ? "Wszyscy mają miejsce. Tu możesz upuścić kogoś, żeby zdjąć go ze stołu." : "Najpierw dodaj gości w zakładce Goście."}</p>`}</div><p class="lg sm"><span class="s1">Klaudia</span><span class="s2">Tomek</span><span class="s3">Wspólni znajomi</span></p></aside></div>`;
  },
  budzet() {
    const B = D.budget, sum = (l, f = cost) => l.reduce((a, b) => a + (f(b) || 0), 0), plan = sum(B), sure = sum(B.filter(b => b.locked)), paid = sum(B, b => +b.paid), lim = D.w.budget == null ? null : +D.w.budget, left = lim == null ? null : lim - plan, empty = B.filter(b => b.amount == null).length;
    const ord = c => { const i = D.w.categories.indexOf(c); return i < 0 ? 99 : i; }, L = [...B].sort((a, b) => ord(a.category) - ord(b.category));
    const pad = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor"/></svg>`;
    const row = b => {
      const c = cost(b), p = byProp(b.proposal_id);
      return `<li class="bu${b.locked ? " lk" : ""}"><button class="main" type="button" data-a="bud" data-id="${b.id}"><b>${esc(b.name)}</b><small>${[b.per_person && b.amount != null && `${zl(b.amount)} × ${heads()} os.`, p && p.name !== b.name && p.name, +b.paid ? `zapłacone ${zl(b.paid)}` : ""].filter(Boolean).map(esc).join(", ") || esc(b.category)}</small></button><span class="kw">${c == null ? `<span class="mut">brak kwoty</span>` : zl(c)}</span>${b.locked ? `<button class="lock on" type="button" data-a="unlock" data-id="${b.id}">${pad}Zablokowane</button>` : c == null ? "" : `<button class="lock" type="button" data-a="lock" data-id="${b.id}">Zablokuj</button>`}</li>`;
    };
    const w = lim ? Math.max(lim, plan) : plan || 1;
    return `<div class="head"><h2>Budżet</h2><div class="row"><button class="btn" type="button" data-a="limit">${lim == null ? "Ustaw cały budżet" : "Zmień budżet"}</button><button class="btn pri" type="button" data-a="bud-new">Dodaj pozycję</button></div></div>
    ${B.length || lim != null ? `<div class="bsum">${lim != null ? `<p class="big ${left < 0 ? "late" : ""}">${left < 0 ? `Plan przekracza budżet o ${zl(-left)}` : `Do rozplanowania zostało ${zl(left)}`}</p>` : `<p class="big">Plan na razie: ${zl(plan)}</p>`}
      <div class="bar" role="img" aria-label="Zdecydowane ${zl(sure)}, w planie ${zl(plan)}${lim != null ? `, cały budżet ${zl(lim)}` : ""}"><i style="width:${sure / w * 100}%"></i><i class="p" style="width:${(plan - sure) / w * 100}%"></i></div>
      <dl><div><dt class="k1">Zdecydowane</dt><dd>${zl(sure)}</dd></div><div><dt class="k2">Jeszcze w planie</dt><dd>${zl(plan - sure)}</dd></div>${lim != null ? `<div><dt>Cały budżet</dt><dd>${zl(lim)}</dd></div>` : ""}<div><dt>Zapłacone</dt><dd>${zl(paid)}</dd></div></dl>
      ${empty && B.length ? `<p class="mut sm">Suma nie obejmuje ${pl(empty, "pozycji", "pozycji", "pozycji")} bez kwoty.</p>` : ""}${!heads() && B.some(b => b.per_person) ? `<p class="late sm">Są kwoty za osobę, ale nie ma liczby gości. Wpisz ją w „${lim == null ? "Ustaw cały budżet" : "Zmień budżet"}”.</p>` : ""}</div>` : ""}
    ${B.length ? `<ul class="list">${L.map(row).join("")}</ul>` : `<div class="empty"><p>Zacznij od typowej listy wydatków i wpisz swoje kwoty. Gdy zdecydujecie się na coś, zablokuj pozycję, żeby nikt jej przypadkiem nie zmienił.</p><button class="btn pri" type="button" data-a="bud-start">Wstaw typowe pozycje</button></div>`}`;
  },
  ustawienia() {
    const base = location.origin + location.pathname.replace(/index\.html$/, ""), ics = base + "kalendarz.ics?k=" + D.w.ics_token, me = S.user.id;
    return `<div class="set"><section><h2>Ślub</h2><p>${D.w.guests_plan ? `Planujecie ${pl(D.w.guests_plan, "gościa", "gości", "gości")}. ` : ""}Zbiory: ${D.w.categories.map(esc).join(", ")}.</p><button class="btn" type="button" data-a="set">Zmień nazwę, datę, liczbę gości i zbiory</button></section>
    <section><h2>Kto może edytować</h2><ul class="list" style="width:100%">${D.people.map(p => `<li><button class="main" type="button" data-a="person" data-id="${p.user_id}"><b>${esc(p.name || p.email.split("@")[0])}</b><small>${esc(p.email)}, ${p.role === "goscie" ? "tylko goście" : "pełna edycja"}</small></button>${p.user_id === me ? `<span class="mut sm">to Ty</span>` : `<button class="lnk" type="button" data-a="kick" data-id="${p.user_id}">Usuń dostęp</button>`}</li>`).join("")}</ul>
    <p>Wyślij ten link osobie, z którą planujesz. Po założeniu konta będzie mogła zmieniać wszystko. ${D.w.is_public ? "Pozostali mogą tylko oglądać, bez listy gości, budżetu, kontaktów i notatek." : "Nikt inny nie widzi planu."}</p><input readonly id="inv" aria-label="Link zaproszenia" value="${esc(base + "#dolacz=" + D.w.invite_token)}"><div class="row"><button class="btn pri" type="button" data-a="copy" data-t="inv">Skopiuj link zaproszenia</button><button class="lnk" type="button" data-a="new-token" data-k="invite_token">Unieważnij i utwórz nowy</button></div>
    <h3 style="margin-top:14px">Link tylko do gości</h3><p>Dla rodziców i innych osób, które mają dopisywać gości. Nie zobaczą budżetu, stołów ani notatek i nie zatwierdzą gości.</p><input readonly id="ginv" aria-label="Link tylko do gości" value="${esc(base + "#dolacz=" + D.w.guest_token)}"><div class="row"><button class="btn" type="button" data-a="copy" data-t="ginv">Skopiuj link do gości</button><button class="lnk" type="button" data-a="new-token" data-k="guest_token">Unieważnij i utwórz nowy</button></div></section>
    <section><h2>Kalendarz w telefonie</h2><p>Terminy ze strony mogą się same pokazywać w kalendarzu telefonu. Na iPhonie dotknij „Dodaj do iPhone’a”. W Kalendarzu Google otwórz na komputerze „Inne kalendarze”, „Z adresu URL” i wklej skopiowany adres.</p><input readonly id="ics" aria-label="Adres kalendarza" value="${esc(ics)}"><div class="row"><a class="btn" href="${esc(ics.replace(/^https?:/, "webcal:"))}">Dodaj do iPhone’a</a><button class="btn" type="button" data-a="copy" data-t="ics">Skopiuj adres kalendarza</button><button class="lnk" type="button" data-a="new-token" data-k="ics_token">Unieważnij i utwórz nowy</button></div><p class="mut sm">Kto ma ten adres, widzi terminy, więc nie publikuj go. Zmiany w Kalendarzu Google mogą pojawiać się z opóźnieniem do doby.</p></section>
    <section><h2>Claude</h2><p>Własny Claude może czytać i uzupełniać ten plan, np. wpisać listę gości z pliku. W Claude dodaj własne złącze (custom connector) i wklej ten adres. Niczego nie usunie, usuwa się tylko tutaj.</p><input readonly id="mcp" aria-label="Adres złącza dla Claude" value="${esc(base + "claude/" + D.w.claude_token)}"><div class="row"><button class="btn" type="button" data-a="copy" data-t="mcp">Skopiuj adres złącza</button><button class="lnk" type="button" data-a="new-token" data-k="claude_token">Unieważnij i utwórz nowy</button></div><p class="mut sm">Kto ma ten adres, widzi też listę gości i może ją zmieniać. Nie przekazuj go nikomu poza Wami.</p></section>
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
  const tr = $("#tray"), sc = tr && [tr.scrollLeft, tr.scrollTop];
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
  if (!S.edit && PRIV.includes(S.view) && !(S.ge && S.view === "goscie")) S.view = "start";
  topEl.innerHTML = head();
  const mo = nav.classList.contains("open"), mf = document.activeElement?.id === "mb";
  nav.innerHTML = `<button id="mb" type="button" aria-expanded="${mo}" aria-controls="navl"><span>${name(VIEWS, S.view)}</span><b>Menu<i></i></b></button><div id="navl">${VIEWS.filter(v => S.edit || !PRIV.includes(v[0]) || (S.ge && v[0] === "goscie")).map(([k, n]) => `<a href="#${k}"${S.view === k ? ' aria-current="page"' : ""}>${n}</a>`).join("")}</div>`;
  if (mf) $("#mb").focus({ preventScroll: true });
  app.innerHTML = (S.err ? Err() : "") + V[S.view]();
  document.body.classList.toggle("tight", S.view === "stoly");
  if (S.view === "stoly") { if (S.v) setView(); else fitView(); const n = $("#tray"); if (sc && n) [n.scrollLeft, n.scrollTop] = sc; }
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
const dl = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); };
function csv() {
  const c = v => { v = String(v ?? ""); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }, y = v => v ? "tak" : "";
  const L = [["Nr", "Imię i nazwisko", "Zaproszenie", "Od kogo", "Zatwierdzony", "Odpowiedź", "Kto", "Dodane przez", "Stół", "Dieta", "Nocleg", "Transport", "Kontakt", "Notatki"], ...groupsOf(D.guests).flat().map((g, i) => [i + 1, g.name, g.invite, g.side, y(g.confirmed), name(RSVP, g.rsvp), name(TYPES, typ(g)), who(g.added_by), tname(g), g.diet, y(g.lodging), y(g.transport), g.contact, g.notes])];
  dl(new Blob(["\ufeff" + L.map(r => r.map(c).join(";")).join("\r\n")], { type: "text/csv" }), "goscie.csv");
}
const EDIT = new Set(["ev-new", "ev", "ev-for", "prop", "prop-new", "guest", "guest-new", "pin", "pin-new", "board-new", "board-del", "set", "go-set", "del", "kick", "new-token", "csv", "bud", "bud-new", "bud-start", "limit", "lock", "unlock", "guest-paste", "grp-add", "inv-edit", "per-add", "per-del", "mark", "mk", "mk-ids", "bulk", "grp-ok", "ok-all", "t-new", "t-edit", "t-seats", "t-rot", "t-copy", "t-empty", "unseat", "room", "hall-xls", "xlsx", "inv-copy", "inv-text", "person"]);
const grp = g => g.invite ? D.guests.filter(x => x.invite === g.invite && x.confirmed === g.confirmed) : [g];
async function confirmAll(l) { const r = await updMany(l.map(g => g.id), { confirmed: true }); render(); toast("Zatwierdzono: " + pl(r.length, "osoba", "osoby", "osób")); }
const GUEST = new Set(["guest", "guest-new", "guest-paste", "grp-add", "inv-edit", "per-add", "per-del", "mark", "mk", "mk-ids", "bulk", "csv", "row-add", "inv-next", "del"]); // dozwolone też z dostępem „tylko goście”
const twice = (b, t) => { if (b.dataset.sure) return true; b.dataset.sure = 1; const o = b.textContent; b.textContent = t; setTimeout(() => { delete b.dataset.sure; b.textContent = o; }, 4000); };
const A = {
  close: () => dlg.close(), "ev-new": () => evForm(null, S.view === "kalendarz" ? { day: S.day } : { day: today() }), ev: b => evForm(D.events.find(e => e.id === b.dataset.id)),
  "ev-for": () => submit(p => evForm(null, { proposal_id: p.id, day: today() })),
  prop: b => propForm(byProp(b.dataset.id)), "prop-new": () => propForm(), guest: b => guestForm(D.guests.find(g => g.id === b.dataset.id)), "guest-new": () => inviteForm(), "guest-paste": pasteForm, "grp-add": b => { const g = D.guests.find(x => x.id === b.dataset.id); inviteForm({ group: grp(g) }); },
  pin: b => pinForm(D.pins.find(p => p.id === b.dataset.id)), "pin-new": () => pinForm(), "board-new": boardForm, set: setForm, csv,
  cat: b => { S.cat = b.dataset.c; S.view === "propozycje" ? render() : go("propozycje"); }, sort: () => { S.sort = !S.sort; render(); }, guests: () => go("goscie"), "go-set": setForm,
  ecat: b => { S.ecat = b.dataset.c; render(); }, rsvp: b => { S.rsvp = b.dataset.c; render(); }, pcat: b => { S.pcat = b.dataset.c; render(); }, board: b => { S.board = b.dataset.id; render(); },
  day: b => { S.day = b.dataset.d; S.month = S.day.slice(0, 7); S.view === "kalendarz" ? render() : go("kalendarz"); },
  pick: b => { S.day = b.dataset.d; S.month = S.day.slice(0, 7); render(); }, tod: () => { S.day = today(); S.month = S.day.slice(0, 7); render(); },
  mon: b => { const [y, m] = S.month.split("-").map(Number), d = new Date(y, m - 1 + +b.dataset.n, 1); S.month = ymd(d).slice(0, 7); render(); },
  del: async b => { if (!twice(b, "Na pewno usunąć?")) return; if (F.del === true) return delMany(F.ids); const [k, id] = F.del; await remove(k, id); dlg.close(); render(); toast("Usunięte"); },
  "board-del": async b => { if (!twice(b, "Na pewno odłączyć?")) return; await remove("boards", b.dataset.id); S.board = ""; render(); },
  kick: async b => { if (!twice(b, "Na pewno?")) return; await ask(sb.from("wesele_osoby").delete().eq("wesele_id", D.w.id).eq("user_id", b.dataset.id)); const keys = D.people.find(p => p.user_id === b.dataset.id)?.role === "goscie" ? ["guest_token"] : ["invite_token", "guest_token", "ics_token", "claude_token"]; D.w = await ask(sb.from("wesele").update(Object.fromEntries(keys.map(k => [k, crypto.randomUUID()]))).eq("id", D.w.id).select().single()); D.people = D.people.filter(p => p.user_id !== b.dataset.id); render(); toast("Dostęp usunięty, linki zmienione"); },
  "new-token": async b => { if (!twice(b, "Stary przestanie działać. Potwierdź")) return; D.w = await ask(sb.from("wesele").update({ [b.dataset.k]: crypto.randomUUID() }).eq("id", D.w.id).select().single()); render(); toast("Gotowe, wyślij nowy link"); },
  copy: async b => { const i = $("#" + b.dataset.t); try { await navigator.clipboard.writeText(i.value); toast("Skopiowane"); } catch { i.focus(); i.select(); toast("Zaznaczone, skopiuj ręcznie"); } },
  bud: b => budgetForm(D.budget.find(x => x.id === b.dataset.id)), "bud-new": () => budgetForm(), limit: limitForm, lock: b => lock(D.budget.find(x => x.id === b.dataset.id)),
  unlock: async b => { if (!twice(b, "Odblokować?")) return; await save("budget", { locked: false }, b.dataset.id); render(); toast("Odblokowane, możesz zmieniać"); },
  "bud-start": async b => { b.disabled = true; try { D.budget.push(...await ask(sb.from(TBL.budget).insert(START.map(([name, category]) => ({ name, category: D.w.categories.includes(category) ? category : "", wesele_id: D.w.id }))).select())); } finally { b.disabled = false; } render(); },
  "t-new": () => tableForm(), "t-edit": () => tableForm(D.tables.find(t => t.id === S.sel)), room: roomForm, "hall-xls": hallXls,
  "t-preset": b => { const [, sh, w, h, n, one, nm] = PRESET[b.dataset.i]; $("#f_shape").value = sh; $("#f_w").value = w; $("#f_h").value = h; $("#f_seats").value = n; $("#f_one_side").checked = !!one; $("#f_name").value = nm || ""; dimLabels(); document.querySelectorAll("[data-a=t-preset]").forEach(x => x.classList.toggle("on", x === b)); },
  "t-seats": async b => { const t = D.tables.find(t => t.id === S.sel), n = Math.min(60, Math.max(1, t.seats + +b.dataset.n)); if (n === t.seats) return; if (at(t, t.seats) && n < t.seats && !twice(b, "Zdjąć?")) return toast(at(t, t.seats).name + " straci miejsce. Kliknij jeszcze raz."); await save("tables", { seats: n }, t.id); syncSeats(t.id, n); render(); },
  "t-rot": async () => { const t = D.tables.find(t => t.id === S.sel); await save("tables", { rot: (t.rot + (t.shape === "okragly" ? 15 : 45)) % 360 }, t.id); render(); },
  "t-copy": async () => { const { shape, w, h, seats, one_side, rot } = D.tables.find(t => t.id === S.sel), o = { shape, w, h, seats, one_side, rot }, nr = Math.max(0, ...D.tables.map(x => +(x.name.match(/^Stół (\d+)$/) || [])[1] || 0)) + 1; S.sel = (await save("tables", { ...o, name: shape === "strefa" ? "Parkiet" : "Stół " + nr, ...freeSpot(o) })).id; S.v = null; render(); },
  "t-empty": b => { if (twice(b, "Na pewno?")) return seat(atT(D.tables.find(t => t.id === S.sel)).map(g => g.id), null, null); },
  unseat: () => seat(S.pick, null, null), nopick: () => { S.pick = null; render(); }, zoom: b => zoom(+b.dataset.f), fit: fitView,
  gv: b => { S.gv = b.dataset.c; S.q = ""; S.mk = null; render(); }, side: b => { S.side = b.dataset.c; render(); },
  "inv-edit": b => groupForm(grp(D.guests.find(g => g.id === b.dataset.id))), bulk: bulkForm,
  mark: () => { S.mk = S.mk ? null : new Set(); render(); }, mk: b => { const i = b.dataset.id; S.mk.has(i) ? S.mk.delete(i) : S.mk.add(i); render(); },
  "mk-ids": b => { for (const i of b.dataset.ids.split(",")) b.dataset.on ? S.mk.add(i) : S.mk.delete(i); render(); },
  "per-add": () => { $("#pers").insertAdjacentHTML("beforeend", perHtml(null, 0)); renum(); $("#pers").lastElementChild.querySelector("input").focus(); },
  "per-del": b => { const e = b.closest(".per"); if (!e.dataset.id) e.remove(); else b.textContent = e.classList.toggle("gone") ? "Przywróć" : "Usuń"; renum(); }, who: b => { S.who = b.dataset.c; render(); },
  "row-add": () => { $("#rows").insertAdjacentHTML("beforeend", rowHtml()); $("#rows").lastElementChild.querySelector("input").focus(); },
  "inv-next": () => submit(o => inviteForm({ side: o.side })),
  "grp-ok": b => confirmAll(grp(D.guests.find(g => g.id === b.dataset.id))),
  "ok-all": b => { if (twice(b, "Na pewno wszystkich?")) return confirmAll(D.guests.filter(g => !g.confirmed)); },
  "inv-text": b => textForm(invites().find(v => v.gs[0].id === b.dataset.id).gs), xlsx,
  "inv-copy": async () => { await navigator.clipboard.writeText(invites().map((v, i) => `${i + 1}. ${v.text}`).join("\n")); toast("Skopiowane"); },
  person: b => { const p = D.people.find(x => x.user_id === b.dataset.id); form({ title: p.email, row: p, fields: [["name", "Jak podpisywać tę osobę", "wide", "np. Mama"]], save: async o => { const r = await ask(sb.from("wesele_osoby").update({ name: o.name }).eq("wesele_id", D.w.id).eq("user_id", p.user_id).select().single()); Object.assign(p, r); toast("Zapisane"); } }); },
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
  const b = e.target.closest("[data-a]"); if (!b || (!S.edit && EDIT.has(b.dataset.a) && !(S.ge && GUEST.has(b.dataset.a)))) return;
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
  if (!S.edit && !(k === "guests" && S.ge)) return;
  try { await save(k, row, id); } catch (x) { toast(msg(x)); } render();
  if (dlg.open && d.done) e.target.closest("li").classList.toggle("done", e.target.checked);
});
document.addEventListener("change", e => { if (e.target.id === "f_shape") dimLabels(); if (e.target.id === "spre") { S.pre = e.target.checked; render(); } });
document.addEventListener("input", e => { if (e.target.id === "sq") { S.sq = e.target.value; render(); } if (e.target.id === "q") { S.q = e.target.value; render(); } });
// menu na telefonie
const menu = on => { nav.classList.toggle("open", on); $("#mb")?.setAttribute("aria-expanded", on); };
document.addEventListener("click", e => { const b = e.target.closest?.("#mb"); if (b) menu(!nav.classList.contains("open")); else if (!e.target.closest?.("#navl") || e.target.closest("a")) menu(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && nav.classList.contains("open")) { menu(false); $("#mb").focus(); } });
addEventListener("hashchange", route);
let rw = innerWidth; addEventListener("resize", () => { if (innerWidth !== rw) { rw = innerWidth; if (S.view === "stoly") setView(); if (S.phase === "ok") { topEl.innerHTML = head(); fitPins(); } } });

route();
sb.auth.onAuthStateChange((ev, s) => {
  const was = S.user?.id; S.user = s?.user || null;
  if (!s) { if (S.phase !== "login") boot(); } else if (was !== s.user.id) { S.phase = "load"; setTimeout(boot, 0); }
});
