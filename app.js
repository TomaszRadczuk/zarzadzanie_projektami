// Meble – projekty. Aplikacja bez budowania: zwykły moduł ES, Supabase z CDN.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";

const CFG = window.APP_CONFIG || {};
const app = document.getElementById("app"), top = document.getElementById("top");
const PRESETS = ["Aneks kuchenny", "Szafa ubraniowa", "Półka OSB", "Szafka łazienkowa", "Zabudowa", "Szafki górne IKEA"];
const VIEWS = [["rzuty", "Rzuty"], ["tabela", "Tabela zadań"], ["moje", "Moje zadania"], ["osoby", "Osoby i godziny"], ["uwagi", "Uwagi"], ["raport", "Raport"], ["ustawienia", "Ustawienia"]];
const ROLE_PL = { admin: "Administrator", wykonawca: "Wykonawca", klient: "Klient" };

// ---------- pomocnicze ----------
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ymd = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const today = ymd(new Date());
const fmtD = s => { if (!/^\d{4}-\d\d-\d\d/.test(s || "")) return ""; const [y, m, d] = s.slice(0, 10).split("-"); return d + "." + m + "." + y; };
const fmtTs = s => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }); };
const tsDay = s => { const d = new Date(s); return isNaN(d) ? "" : ymd(d); };
const fmtH = h => (Math.round((+h || 0) * 10) / 10).toLocaleString("pl-PL");
const bySort = (a, b) => (a.sort ?? 0) - (b.sort ?? 0) || String(a.created_at || "").localeCompare(String(b.created_at || ""));
const natural = (a, b) => String(a).localeCompare(String(b), "pl", { numeric: true });
const uuid = () => crypto.randomUUID();
const $ = s => document.querySelector(s);

if (!CFG.url || CFG.url.includes("TWOJ-PROJEKT")) {
  app.innerHTML = `<div class="login"><h1>Brak konfiguracji</h1><p>Uzupełnij plik <b>config.js</b> adresem projektu Supabase i kluczem <i>anon</i>. Szczegóły w README.</p></div>`;
  throw new Error("config");
}
const sb = createClient(CFG.url, CFG.key);

// ---------- stan ----------
const S = {
  me: null, projects: [], pstats: {}, pid: null, role: null, P: null,
  floors: [], units: [], items: [], tasks: [], notes: [], photos: [], people: [], members: [],
  view: "rzuty", floorId: null, unitId: null, closed: new Set(), editPins: false, newPin: null,
  openOnly: true, err: "", info: "", urls: {}, loading: false, rep: null, chan: null
};
let pending = false;

const isAdm = () => S.role === "admin";
const canTick = () => S.role === "admin" || S.role === "wykonawca";
const canClientTask = () => S.role === "admin" || S.role === "klient";
const canPhoto = () => S.role === "admin" || S.role === "wykonawca";

function fail(e) {
  const m = String(e?.message || e || "");
  S.err = /row-level security|permission|Brak uprawnień|może zmieniać|tylko/i.test(m) ? "Brak uprawnień do tej zmiany. " + (m.length < 120 ? m : "") : "Błąd: " + m.slice(0, 200);
  render();
}
async function q(p) { const { data, error } = await p; if (error) { fail(error); throw error; } return data; }
async function fetchAll(table, pid, cols = "*") {
  let out = [], from = 0;
  for (;;) {
    const { data, error } = await sb.from(table).select(cols).eq("project_id", pid).range(from, from + 999);
    if (error) throw error;
    out = out.concat(data); if (data.length < 1000) return out; from += 1000;
  }
}

// ---------- pliki ----------
async function signUrls(paths) {
  const need = [...new Set(paths.filter(p => p && !S.urls[p]))];
  if (!need.length) return;
  const { data } = await sb.storage.from("files").createSignedUrls(need, 60 * 60 * 6);
  for (const r of data || []) if (r.signedUrl) S.urls[r.path] = r.signedUrl;
  render();
}
const fileUrl = p => S.urls[p] || "";
function planSrc(f) {
  if (!f?.plan_url) return "";
  if (f.plan_url.startsWith("storage:")) return fileUrl(f.plan_url.slice(8));
  return /^plans\/[\w./-]+$/.test(f.plan_url) ? f.plan_url : "";
}
async function shrink(file, max = 1800) {
  try {
    const bm = await createImageBitmap(file), k = Math.min(1, max / Math.max(bm.width, bm.height));
    if (k === 1 && file.size < 2e6) return file;
    const c = document.createElement("canvas"); c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
    c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), "image/jpeg", .85));
  } catch { return file; }
}
async function upload(file, sub = "img", max = 1800) {
  const blob = await shrink(file, max);
  const path = `${S.pid}/${sub}/${uuid()}.jpg`;
  const { error } = await sb.storage.from("files").upload(path, blob, { contentType: "image/jpeg" });
  if (error) { fail(error); throw error; }
  return path;
}

// ---------- obliczenia ----------
const tasksOf = id => S.tasks.filter(t => t.item_id === id).sort(bySort);
const itemsOf = uid => S.items.filter(i => i.unit_id === uid).sort(bySort);
const unitsOf = fid => S.units.filter(u => u.floor_id === fid).sort((a, b) => natural(a.code, b.code));
const floorsSorted = () => [...S.floors].sort((a, b) => a.sort - b.sort || natural(a.name, b.name));
const unit = id => S.units.find(u => u.id === id), item = id => S.items.find(i => i.id === id), floor = id => S.floors.find(f => f.id === id);
const person = id => S.people.find(p => p.id === id);
function prog(tasks) { let a = 0, d = 0; for (const t of tasks) { if (t.na) continue; a++; if (t.done) d++; } return a ? Math.round(d / a * 100) : 0; }
const tasksOfUnit = uid => { const ids = new Set(itemsOf(uid).map(i => i.id)); return S.tasks.filter(t => ids.has(t.item_id)); };
const openNotes = uid => S.notes.filter(n => n.unit_id === uid && !n.ok).length;
const templateFor = it => { const m = S.P?.item_templates?.[it?.name]; return Array.isArray(m) ? m : (S.P?.task_template || []); };
const allTemplateNames = () => { const out = [...(S.P?.task_template || [])]; for (const v of Object.values(S.P?.item_templates || {})) if (Array.isArray(v)) for (const n of v) if (!out.includes(n)) out.push(n); return out; };
const finished = it => { const ts = tasksOf(it.id); return ts.some(t => !t.na) && prog(ts) === 100; };
const personName = id => person(id)?.name || "";
function whoName(email) {
  if (!email) return "";
  const m = S.members.find(x => x.email === email); if (m?.name) return m.name;
  const p = S.people.find(x => x.email && x.email.toLowerCase() === email); if (p) return p.name;
  if (S.me?.email === email) return S.me.name || email.split("@")[0];
  return email.split("@")[0];
}

// ---------- routing ----------
function go(h) { if (location.hash !== h) location.hash = h; else route(); }
async function route() {
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  if (!S.me) return render();
  if (parts[0] === "p" && parts[1]) {
    const pid = parts[1];
    if (pid !== S.pid) { if (S.opening === pid) return; S.opening = pid; try { await openProject(pid); } finally { S.opening = null; } }
    S.view = VIEWS.some(v => v[0] === parts[2]) ? parts[2] : "rzuty";
    if (parts[3] && unit(parts[3])) { S.unitId = parts[3]; S.floorId = unit(parts[3]).floor_id; }
  } else { S.pid = null; S.P = null; if (S.chan) { sb.removeChannel(S.chan); S.chan = null; } await loadProjects(); }
  render();
}
addEventListener("hashchange", route);

// ---------- ładowanie ----------
async function loadMe() {
  const { data } = await sb.rpc("whoami");
  S.me = data || null;
}
async function loadProjects() {
  S.projects = (await q(sb.from("projects").select("*").order("created_at"))) || [];
  const mine = S.me.admin ? [] : await q(sb.from("members").select("project_id,role").eq("email", S.me.email));
  S.myRoles = Object.fromEntries((mine || []).map(m => [m.project_id, m.role]));
  render();
  for (const p of S.projects) {
    const [a, d] = await Promise.all([
      sb.from("tasks").select("id", { count: "exact", head: true }).eq("project_id", p.id).eq("na", false),
      sb.from("tasks").select("id", { count: "exact", head: true }).eq("project_id", p.id).eq("na", false).eq("done", true)]);
    S.pstats[p.id] = a.count ? Math.round((d.count || 0) / a.count * 100) : 0;
  }
  render();
}
async function openProject(pid) {
  S.loading = true; S.pid = pid; S.unitId = null; S.floorId = null; S.editPins = false; S.rep = null; render();
  try {
    const P = await q(sb.from("projects").select("*").eq("id", pid).maybeSingle());
    if (!P) { S.pid = null; S.err = "Nie masz dostępu do tego projektu albo projekt nie istnieje."; go("#/"); return; }
    S.P = P;
    if (S.me.admin) S.role = "admin";
    else { const m = await q(sb.from("members").select("role").eq("project_id", pid).eq("email", S.me.email).maybeSingle()); S.role = m?.role || null; }
    const [floors, units, items, tasks, notes, photos, people, members] = await Promise.all([
      fetchAll("floors", pid), fetchAll("units", pid), fetchAll("items", pid), fetchAll("tasks", pid),
      fetchAll("notes", pid), fetchAll("photos", pid), fetchAll("people", pid), isAdm() ? fetchAll("members", pid) : []]);
    Object.assign(S, { floors, units, items, tasks, notes, photos, people, members });
    S.floorId = floorsSorted()[0]?.id || null;
    signUrls([...floors.filter(f => f.plan_url.startsWith("storage:")).map(f => f.plan_url.slice(8)), ...photos.map(p => p.path), ...notes.map(n => n.photo)]);
    subscribe(pid);
  } catch (e) { fail(e); }
  S.loading = false;
}
function subscribe(pid) {
  if (S.chan) sb.removeChannel(S.chan);
  const map = { tasks: "tasks", notes: "notes", items: "items", photos: "photos" };
  let ch = sb.channel("p-" + pid);
  for (const t in map) ch = ch.on("postgres_changes", { event: "*", schema: "public", table: t, filter: "project_id=eq." + pid }, pl => {
    const arr = S[map[t]];
    if (pl.eventType === "DELETE") { S[map[t]] = arr.filter(x => x.id !== pl.old.id); }
    else { const i = arr.findIndex(x => x.id === pl.new.id); if (i >= 0) arr[i] = pl.new; else arr.push(pl.new); }
    if (t === "photos" && pl.new?.path) signUrls([pl.new.path]);
    if (t === "notes" && pl.new?.photo) signUrls([pl.new.photo]);
    render();
  });
  S.chan = ch.subscribe();
}
function upsertLocal(arr, row) { const a = S[arr], i = a.findIndex(x => x.id === row.id); if (i >= 0) a[i] = row; else a.push(row); }

// ---------- render ----------
function render() {
  const a = document.activeElement;
  if (a && a.matches && a.matches("input[type=text],input[type=email],input[type=number],input[type=date],select,textarea") && app.contains(a)) { pending = true; return; }
  pending = false;
  renderTop();
  if (!S.me) return void (app.innerHTML = vLogin());
  const banner = (S.err ? `<div class="err" role="alert"><span>${esc(S.err)}</span><button class="x" data-a="clearerr">zamknij</button></div>` : "")
    + (S.info ? `<div class="err" style="border-color:var(--ok)"><span>${esc(S.info)}</span><button class="x" data-a="clearerr">zamknij</button></div>` : "");
  if (!S.pid) return void (app.innerHTML = banner + vProjects());
  if (S.loading || !S.P) return void (app.innerHTML = banner + `<p class="note">Wczytywanie projektu…</p>`);
  const v = { rzuty: vPlan, tabela: vGrid, moje: vMine, osoby: vPeople, uwagi: vNotes, raport: vReport, ustawienia: vSettings }[S.view] || vPlan;
  const allowed = S.view !== "ustawienia" || isAdm();
  app.innerHTML = banner + (allowed ? v() : `<p>Tylko administrator.</p>`);
}
function renderTop() {
  const name = esc(CFG.appName || "Meble – projekty");
  let h = `<a class="brand" href="#/">${name}</a>`;
  if (S.me) h += `<div class="who"><span>${esc(S.me.email)}${S.me.admin ? " · Administrator" : ""}</span><button class="btn sm ghost" data-a="logout">Wyloguj</button></div>`;
  let ph = "";
  if (S.P && S.pid && !S.loading) {
    const all = S.tasks; let hp = 0, hd = 0; for (const t of all) { hp += +t.hours || 0; if (t.done) hd += +t.hours || 0; }
    const stats = [[prog(all) + "%", "zadań wykonanych"], [S.items.filter(finished).length + " / " + S.items.length, "mebli gotowych"], [fmtH(hd) + " / " + fmtH(hp) + " h", "godzin wykonanych / zaplanowanych"], [S.notes.filter(n => !n.ok).length, "otwartych uwag"]];
    const views = VIEWS.filter(([k]) => k !== "ustawienia" || isAdm()).filter(([k]) => k !== "moje" || S.role !== "klient");
    ph = `<div class="phead"><div><div class="note">${esc([S.P.client, S.P.address].filter(Boolean).join(" · "))} · Twoja rola: ${ROLE_PL[S.role] || "–"}</div><h1>${esc(S.P.name)}</h1></div>
      <div class="stats">${stats.map(([b, s]) => `<div class="stat"><b>${esc(b)}</b><span>${s}</span></div>`).join("")}</div></div>
      <nav class="tabs">${views.map(([k, l]) => `<a href="#/p/${S.pid}/${k}" aria-current="${S.view === k ? "page" : "false"}">${l}</a>`).join("")}</nav>`;
  }
  top.innerHTML = `<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap;width:100%">${h}</div>`;
  let ex = document.getElementById("phead"); if (!ex) { ex = document.createElement("div"); ex.id = "phead"; top.after(ex); }
  ex.innerHTML = ph;
}

// ---------- logowanie ----------
function vLogin() {
  return `<div class="login"><h1>Zaloguj się</h1><p class="note">Podaj e-mail, który dostałeś od administratora projektu.</p>
  <form class="form" id="loginf"><label class="f">E-mail<input type="email" id="lem" autocomplete="email" required></label>
  <label class="f">Hasło <span class="note">(puste = wyślemy link logowania na e-mail)</span><input type="password" id="lpw" autocomplete="current-password"></label>
  <div class="row"><button class="btn pri" data-a="login" type="button">Zaloguj</button><button class="btn" data-a="signup" type="button">Załóż konto z hasłem</button></div>
  ${S.err ? `<p class="warn">${esc(S.err)}</p>` : ""}${S.info ? `<p class="okc">${esc(S.info)}</p>` : ""}</form></div>`;
}

// ---------- lista projektów ----------
function vProjects() {
  const ps = S.projects.filter(p => !p.archived || S.showArch);
  return `<div class="uhead"><h1>Projekty</h1>${S.me.admin ? `<label class="note"><input type="checkbox" data-a="showarch"${S.showArch ? " checked" : ""}> pokaż zarchiwizowane</label>` : ""}</div>
  ${ps.length ? `<div class="projects">${ps.map(p => { const pc = S.pstats[p.id] ?? 0; return `<a class="pcard" href="#/p/${p.id}/rzuty"><div class="note">${esc(ROLE_PL[S.me.admin ? "admin" : S.myRoles?.[p.id]] || "")}${p.archived ? " · archiwum" : ""}</div><h3>${esc(p.name)}</h3><div class="note">${esc([p.client, p.address].filter(Boolean).join(" · "))}</div><div style="margin-top:12px" class="pct">${pc}% gotowe</div><div class="bar"><i style="width:${pc}%"></i></div></a>`; }).join("")}</div>`
    : `<div class="empty" style="margin-top:16px">${S.me.admin ? "Nie ma jeszcze projektów. Dodaj pierwszy poniżej." : "Nie masz jeszcze dostępu do żadnego projektu. Poproś administratora, żeby dodał Twój e-mail: " + esc(S.me.email)}</div>`}
  ${S.me.admin ? `<div class="sec"><h2>Nowy projekt</h2><div class="row"><label class="f">Nazwa<input type="text" id="np-name" placeholder="np. Kuchnia Kowalski"></label><label class="f">Klient<input type="text" id="np-client"></label><label class="f">Adres<input type="text" id="np-addr"></label><button class="btn pri" data-a="newproject">Utwórz</button></div></div>` : ""}`;
}

// ---------- rzuty ----------
function vPlan() {
  const fl = floorsSorted();
  if (!fl.length) return `<div class="empty">Projekt nie ma jeszcze pięter. ${isAdm() ? `Dodaj je w <a href="#/p/${S.pid}/ustawienia">Ustawieniach</a>.` : ""}</div>`;
  const f = floor(S.floorId) || fl[0]; S.floorId = f.id;
  const us = unitsOf(f.id), src = planSrc(f);
  const pins = us.map(u => { const its = itemsOf(u.id), p = prog(tasksOfUnit(u.id)), n = openNotes(u.id); return `<button class="pin${p === 100 && its.length ? " full" : ""}${S.unitId === u.id ? " sel" : ""}" style="left:${+u.x}%;top:${+u.y}%;--p:${p}" data-a="unit" data-u="${u.id}" aria-label="${esc(u.code)}, ${p}% gotowe"><span>${esc(u.code)}</span>${n ? `<i>${n}</i>` : ""}</button>`; }).join("");
  const np = S.newPin ? `<div class="card noprint"><div class="cbody"><h3 style="margin:8px 0">Nowe mieszkanie / pomieszczenie w zaznaczonym miejscu</h3><div class="row"><label class="f">Oznaczenie<input type="text" id="nu-code" placeholder="np. M32 albo Kuchnia"></label><button class="btn pri" data-a="addunit">Dodaj</button><button class="btn" data-a="cancelpin">Anuluj</button></div></div></div>` : "";
  return `<div class="split"><section>
   <div class="floors">${fl.map(x => `<button data-a="floor" data-f="${x.id}" aria-pressed="${x.id === f.id}">${esc(x.name)}</button>`).join("")}
   ${isAdm() ? `<button class="btn sm" data-a="pinedit" aria-pressed="${S.editPins}" style="margin-left:auto">${S.editPins ? "Zakończ edycję" : "Edytuj pinezki"}</button>` : ""}</div>
   ${np}
   <div class="sheet"><div class="board${S.editPins ? " editing" : ""}${src ? "" : " noplan"}" id="board">${src ? `<img src="${esc(src)}" alt="Rzut: ${esc(f.name)}" draggable="false">` : "Brak rzutu – dodaj obraz w Ustawieniach"}${pins}</div></div>
   <p class="note">${S.editPins ? "Przeciągnij pinezkę, żeby ją przesunąć. Kliknij puste miejsce rzutu, żeby dodać nowe mieszkanie." : "Pierścień pinezki pokazuje postęp. Czerwona liczba to otwarte uwagi."}</p>
  </section><section>${S.unitId && unit(S.unitId)?.floor_id === f.id ? vUnit(unit(S.unitId)) : `<div class="empty"><h3>${esc(f.name)}</h3><p>Kliknij mieszkanie na rzucie albo wybierz z listy:</p><div class="chips">${us.map(u => `<button class="chip" data-a="unit" data-u="${u.id}">${esc(u.code)} · ${prog(tasksOfUnit(u.id))}%</button>`).join("") || "<span>Brak mieszkań na tym piętrze.</span>"}</div></div>`}</section></div>`;
}

function vUnit(u) {
  const its = itemsOf(u.id), p = prog(tasksOfUnit(u.id));
  return `<div class="uhead"><div><div class="note">${esc(floor(u.floor_id)?.name || "")}</div><h2>${esc(u.code)}</h2></div>
   <div style="flex:0 1 200px"><div class="pct">${p}% gotowe</div><div class="bar"><i style="width:${p}%"></i></div></div></div>
   ${isAdm() ? `<p class="noprint" style="margin:-4px 0 12px"><button class="x" data-a="renunit" data-u="${u.id}">zmień oznaczenie</button> · <button class="x" data-a="delunit" data-u="${u.id}">usuń mieszkanie</button></p>` : ""}
   ${its.map(itemHTML).join("") || `<div class="empty">Brak mebli.</div>`}
   ${isAdm() ? `<h3 style="margin-top:18px">Dodaj mebel</h3><div class="add"><input type="text" id="newitem" placeholder="Nazwa, np. Szafa w przedpokoju"><button class="btn pri" data-a="additem" data-u="${u.id}">Dodaj</button></div>
   <div class="chips" style="margin:-8px 0 18px">${PRESETS.map(n => `<button class="chip" data-a="additem" data-u="${u.id}" data-n="${esc(n)}">+ ${esc(n)}</button>`).join("")}</div>` : ""}
   ${notesHTML(u.id, null, "Uwagi do całego mieszkania")}`;
}

function itemHTML(it) {
  const ts = tasksOf(it.id), p = prog(ts), open = !S.closed.has(it.id), adm = isAdm(), tick = canTick();
  const rows = ts.map(t => {
    const late = !t.done && !t.na && t.start && t.start < today;
    const lab = t.name;
    const custom = t.from_client || !templateFor(it).includes(t.name);
    const own = t.from_client && t.created_by === S.me.email, editable = custom && (adm || (own && !t.done));
    const box = `<input type="checkbox" data-a="tk" data-t="${t.id}"${t.done ? " checked" : ""}${tick ? "" : " disabled"} aria-label="${esc(lab)}">`;
    const first = editable
      ? `<div class="ck">${box}<input type="text" value="${esc(t.name)}" data-a="tname" data-t="${t.id}" aria-label="Nazwa zadania" style="flex:1 1 140px">${t.from_client ? ` <span class="tag c">od klienta</span>` : ""} <button class="x" data-a="deltask" data-t="${t.id}">usuń</button></div>`
      : `<label class="ck">${box}<span>${esc(lab)}</span>${t.from_client ? ` <span class="tag c">od klienta</span>` : ""}</label>`;
    return `<tr class="${t.done ? "done" : ""}${t.na ? " na" : ""}${late ? " late" : ""}">
     <td>${first}</td>
     <td>${adm ? `<select data-a="tperson" data-t="${t.id}" aria-label="Osoba"><option value="">– osoba –</option>${S.people.map(pp => `<option value="${pp.id}"${pp.id === t.person_id ? " selected" : ""}>${esc(pp.name)}</option>`).join("")}</select>` : `<span class="note">${esc(personName(t.person_id)) || "–"}</span>`}</td>
     <td><input type="date" data-a="tf" data-f="start" data-t="${t.id}" value="${esc(t.start || "")}" aria-label="Start"${tick ? "" : " disabled"}></td>
     <td><input type="number" min="0" step="0.5" inputmode="decimal" data-a="tf" data-f="hours" data-t="${t.id}" value="${t.hours ?? ""}" placeholder="h" aria-label="Godziny"${tick ? "" : " disabled"}></td>
     <td><button class="nd" data-a="na" data-t="${t.id}" aria-pressed="${!!t.na}" title="Nie dotyczy"${tick ? "" : " disabled"}>n/d</button></td></tr>`;
  }).join("");
  const phs = S.photos.filter(x => x.item_id === it.id);
  return `<article class="card" id="it-${it.id}"><div class="chd">
   <input class="nm" type="text" value="${esc(it.name)}" data-a="iname" data-i="${it.id}" aria-label="Nazwa mebla"${adm ? "" : " disabled"}>
   <span class="pct">${p}%</span>
   <button class="btn sm" data-a="tog" data-i="${it.id}" aria-expanded="${open}">${open ? "Zwiń" : "Rozwiń"}</button></div>
   ${open ? `<div class="cbody"><table class="tasks"><thead><tr><th>Zadanie</th><th>Osoba</th><th>Start</th><th>Godz.</th><th></th></tr></thead><tbody>${rows}</tbody></table>
   ${canClientTask() ? `<div class="add noprint" style="margin:10px 0 0"><input type="text" id="nt-${it.id}" placeholder="${isAdm() ? "Dodaj zadanie do tego mebla" : "Zgłoś nowe zadanie, np. dodatkowa półka"}"><button class="btn sm" data-a="addtask" data-i="${it.id}">Dodaj zadanie</button></div>` : ""}
   <div class="ph">${phs.map(x => fileUrl(x.path) ? `<span style="position:relative"><img src="${esc(fileUrl(x.path))}" alt="Zdjęcie: ${esc(it.name)}" data-a="zoom" loading="lazy">${isAdm() || x.author === S.me.email ? `<button class="x" data-a="delphoto" data-p="${x.id}" style="display:block">usuń</button>` : ""}</span>` : "").join("")}
   ${canPhoto() ? `<label>+ zdjęcie<input type="file" accept="image/*" multiple data-a="photo" data-i="${it.id}"></label>` : ""}</div>
   ${notesHTML(it.unit_id, it.id, "Uwagi do mebla")}
   ${adm ? `<p style="text-align:right;margin:10px 0 0"><button class="btn sm ghost" data-a="delitem" data-i="${it.id}">Usuń mebel</button></p>` : ""}</div>` : ""}</article>`;
}

function notesHTML(uid, iid, title) {
  const ns = S.notes.filter(n => n.unit_id === uid && (n.item_id || null) === iid).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const key = iid || uid;
  return `<div class="notes"><h4>${title}${ns.length ? ` (${ns.length})` : ""}</h4>${ns.map(noteHTML).join("")}
  <div class="nadd noprint"><textarea id="nn-${key}" placeholder="Dopisz uwagę…" aria-label="Nowa uwaga"></textarea>
  <input type="file" accept="image/*" id="nf-${key}" aria-label="Zdjęcie do uwagi" style="font-size:13px;max-width:230px">
  <button class="btn sm pri" data-a="addnote" data-u="${uid}" data-i="${iid || ""}">Dodaj uwagę</button></div></div>`;
}
function noteHTML(n) {
  const own = n.author === S.me.email;
  return `<div class="nt${n.ok ? " ok" : ""}"><div class="nmeta"><b>${esc(n.author_name || whoName(n.author))}</b><span>${fmtTs(n.created_at)}</span>${n.ok ? `<span class="tag y">załatwione</span>` : ""}
   ${canTick() ? `<button class="x" data-a="noteok" data-n="${n.id}">${n.ok ? "otwórz ponownie" : "załatwione"}</button>` : ""}${isAdm() || own ? `<button class="x" data-a="notedel" data-n="${n.id}">usuń</button>` : ""}</div>
   <p>${esc(n.text)}</p>${n.photo && fileUrl(n.photo) ? `<img src="${esc(fileUrl(n.photo))}" alt="Zdjęcie do uwagi" data-a="zoom" loading="lazy">` : ""}</div>`;
}

// ---------- tabela ----------
function vGrid() {
  const tpl = allTemplateNames();
  let h = "";
  for (const f of floorsSorted()) {
    h += `<tr class="fl"><td colspan="${tpl.length + 5}">${esc(f.name)}</td></tr>`;
    for (const u of unitsOf(f.id)) {
      const its = itemsOf(u.id);
      if (!its.length) h += `<tr><td><a href="#/p/${S.pid}/rzuty/${u.id}">${esc(u.code)}</a></td><td class="note">brak mebli</td>${"<td></td>".repeat(tpl.length + 3)}</tr>`;
      its.forEach((it, i) => {
        const ts = tasksOf(it.id), byName = Object.fromEntries(ts.filter(t => !t.from_client).map(t => [t.name, t]));
        const extra = ts.filter(t => t.from_client || !templateFor(it).includes(t.name));
        h += `<tr><td>${i ? "" : `<a href="#/p/${S.pid}/rzuty/${u.id}">${esc(u.code)}</a>`}</td><td>${esc(it.name)}</td>${tpl.map(n => {
          const t = byName[n]; if (!t) return `<td class="c note">–</td>`;
          const cl = t.done ? "d" : t.na ? "n" : (t.person_id || t.start) ? "p" : "";
          return `<td class="c"><button class="cell ${cl}" data-a="cyc" data-t="${t.id}" title="${esc(n)}${t.person_id ? " · " + esc(personName(t.person_id)) : ""}${t.start ? " · " + fmtD(t.start) : ""}" aria-label="${esc(n)}"${canTick() ? "" : " disabled"}></button></td>`;
        }).join("")}<td class="num">${extra.length ? extra.filter(t => t.done).length + "/" + extra.length : ""}</td><td class="num"><b>${prog(ts)}%</b></td><td class="num">${i ? "" : openNotes(u.id) || ""}</td></tr>`;
      });
    }
  }
  return `<h2>Tabela zadań</h2><div class="legend"><span><i class="cell d"></i>zrobione</span><span><i class="cell p"></i>zaplanowane</span><span><i class="cell n"></i>nie dotyczy</span><span>${canTick() ? "Kliknięcie: puste → zrobione → n/d → puste." : ""}</span></div>
  <div class="scroll"><table class="grid"><thead><tr><th>Miejsce</th><th>Mebel</th>${tpl.map(n => `<th class="c">${esc(n)}</th>`).join("")}<th class="num">Inne</th><th class="num">%</th><th class="num">Uwagi</th></tr></thead><tbody>${h}</tbody></table></div>`;
}

// ---------- moje zadania ----------
function taskRowsTable(rows, withTick = true) {
  return `<table class="grid stack"><thead><tr><th>Start</th><th>Miejsce</th><th>Mebel</th><th>Zadanie</th><th class="num">Godz.</th><th>Stan</th></tr></thead><tbody>${rows.map(t => {
    const it = item(t.item_id), u = it && unit(it.unit_id), late = !t.done && !t.na && t.start && t.start < today;
    return `<tr><td class="num${late ? " warn" : ""}" data-l="Start">${fmtD(t.start) || "–"}</td><td data-l="Miejsce">${u ? `<a href="#/p/${S.pid}/rzuty/${u.id}">${esc(u.code)}</a>` : ""}</td><td data-l="Mebel">${esc(it?.name)}</td><td data-l="Zadanie">${esc(t.name)}</td><td class="num" data-l="Godz.">${t.hours ? fmtH(t.hours) : ""}</td>
    <td data-l="Stan">${withTick && canTick() ? `<label class="ck"><input type="checkbox" data-a="tk" data-t="${t.id}"${t.done ? " checked" : ""}><span>${t.done ? "zrobione" : t.na ? "n/d" : "do zrobienia"}</span></label>` : t.done ? "zrobione" : t.na ? "n/d" : "do zrobienia"}</td></tr>`;
  }).join("")}</tbody></table>`;
}
function vMine() {
  const myP = S.people.filter(p => p.email && p.email.toLowerCase() === S.me.email).map(p => p.id);
  const mine = S.tasks.filter(t => myP.includes(t.person_id));
  const sortS = (a, b) => (a.start || "9999").localeCompare(b.start || "9999");
  const late = mine.filter(t => !t.done && !t.na && t.start && t.start < today).sort(sortS);
  const next = mine.filter(t => !t.done && !t.na && (!t.start || t.start >= today)).sort(sortS);
  const done = mine.filter(t => t.done).sort((a, b) => String(b.done_at).localeCompare(String(a.done_at))).slice(0, 30);
  if (!myP.length) return `<h2>Moje zadania</h2><div class="empty" style="margin-top:12px">Nie ma tu osoby powiązanej z Twoim e-mailem (${esc(S.me.email)}). ${isAdm() ? "Dodaj ją w zakładce „Osoby i godziny” i wpisz ten e-mail." : "Poproś administratora, żeby powiązał Cię z osobą w projekcie."}</div>`;
  const left = [...late, ...next].reduce((s, t) => s + (+t.hours || 0), 0);
  return `<h2>Moje zadania</h2><p class="note">${fmtH(left)} h do zrobienia</p>
   ${late.length ? `<div class="sec"><h3 class="warn">Zaległe (${late.length})</h3>${taskRowsTable(late)}</div>` : ""}
   <div class="sec"><h3>Do zrobienia (${next.length})</h3>${next.length ? taskRowsTable(next) : `<p class="note">Nic nie czeka.</p>`}</div>
   <div class="sec"><h3>Ostatnio zrobione</h3>${done.length ? taskRowsTable(done) : `<p class="note">Jeszcze nic.</p>`}</div>`;
}

// ---------- osoby ----------
function vPeople() {
  const box = (p, rows) => {
    rows.sort((a, b) => (a.start || "9").localeCompare(b.start || "9"));
    let h = 0, left = 0; for (const t of rows) { const v = +t.hours || 0; h += v; if (!t.done && !t.na) left += v; }
    return `<div class="card"><div class="chd"><h3 style="flex:1">${esc(p ? p.name : "Bez osoby")}${p?.email ? ` <span class="note">${esc(p.email)}</span>` : ""}</h3><span class="pct">${fmtH(left)} h do zrobienia</span><span class="note">z ${fmtH(h)} h</span>
     ${isAdm() && p ? `<button class="x" data-a="delperson" data-p="${p.id}">usuń</button>` : ""}</div>
     <div class="cbody scroll">${rows.length ? taskRowsTable(rows, false) : `<p class="note">Brak zadań.</p>`}</div></div>`;
  };
  const withData = t => t.person_id || t.start || t.hours;
  return `<h2>Osoby i godziny</h2>
   ${isAdm() ? `<div class="row" style="margin:12px 0 18px"><label class="f">Imię lub firma<input type="text" id="np-pname" placeholder="np. Elektryk – Marek"></label><label class="f">E-mail (jeśli loguje się jako wykonawca)<input type="email" id="np-pemail"></label><button class="btn pri" data-a="addperson">Dodaj osobę</button></div>` : ""}
   <div class="cols">${S.people.map(p => box(p, S.tasks.filter(t => t.person_id === p.id))).join("")}${box(null, S.tasks.filter(t => !t.person_id && withData(t)))}</div>`;
}

// ---------- uwagi ----------
function vNotes() {
  const ns = S.notes.filter(n => !S.openOnly || !n.ok).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const where = n => { const u = unit(n.unit_id), it = n.item_id && item(n.item_id); return `${u ? `<a href="#/p/${S.pid}/rzuty/${u.id}">${esc(u.code)}</a>` : ""}${it ? " · " + esc(it.name) : " · całe mieszkanie"}`; };
  return `<h2>Uwagi</h2><div class="floors" style="margin-top:12px"><button data-a="nfilter" data-v="1" aria-pressed="${S.openOnly}">Otwarte</button><button data-a="nfilter" data-v="0" aria-pressed="${!S.openOnly}">Wszystkie</button></div>
  ${ns.length ? ns.map(n => `<div class="card"><div class="cbody"><div class="nmeta" style="margin-top:6px">${where(n)}</div>${noteHTML(n)}</div></div>`).join("") : `<div class="empty">Brak ${S.openOnly ? "otwartych " : ""}uwag.</div>`}`;
}

// ---------- raport ----------
function vReport() {
  const r = S.rep || (S.rep = { scope: "all", floor: "", unit: "", person: "", from: ymd(new Date(Date.now() - 7 * 864e5)), to: today, sec: { sum: true, bytask: true, done: true, plan: true, hours: true, client: true, notes: true }, out: false });
  const SEC = [["sum", "Podsumowanie postępu"], ["bytask", "Postęp wg rodzaju zadania"], ["done", "Wykonane w okresie"], ["plan", "Zaplanowane w okresie"], ["hours", "Godziny wg osób"], ["client", "Zadania zgłoszone przez klienta"], ["notes", "Otwarte uwagi"]];
  const form = `<div class="noprint"><h2>Raport</h2><p class="note">Wybierz zakres i okres, potem „Utwórz raport”. Raport wydrukujesz albo zapiszesz jako PDF przyciskiem „Drukuj / PDF”; zadania pobierzesz też jako plik CSV do Excela.</p>
   <div class="row" style="margin-top:12px">
    <label class="f">Zakres<select id="r-scope"><option value="all"${r.scope === "all" ? " selected" : ""}>Cały projekt</option><option value="floor"${r.scope === "floor" ? " selected" : ""}>Piętro</option><option value="unit"${r.scope === "unit" ? " selected" : ""}>Mieszkanie</option><option value="person"${r.scope === "person" ? " selected" : ""}>Osoba</option></select></label>
    ${r.scope === "floor" ? `<label class="f">Piętro<select id="r-floor">${floorsSorted().map(f => `<option value="${f.id}"${r.floor === f.id ? " selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>` : ""}
    ${r.scope === "unit" ? `<label class="f">Mieszkanie<select id="r-unit">${[...S.units].sort((a, b) => natural(a.code, b.code)).map(u => `<option value="${u.id}"${r.unit === u.id ? " selected" : ""}>${esc(u.code)}</option>`).join("")}</select></label>` : ""}
    ${r.scope === "person" ? `<label class="f">Osoba<select id="r-person">${S.people.map(p => `<option value="${p.id}"${r.person === p.id ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>` : ""}
    <label class="f">Od<input type="date" id="r-from" value="${esc(r.from)}"></label><label class="f">Do<input type="date" id="r-to" value="${esc(r.to)}"></label></div>
   <div class="checks" style="margin:12px 0">${SEC.map(([k, l]) => `<label><input type="checkbox" data-a="rsec" data-k="${k}"${r.sec[k] ? " checked" : ""}> ${l}</label>`).join("")}</div>
   <div class="row"><button class="btn pri" data-a="mkrep">Utwórz raport</button>${r.out ? `<button class="btn" data-a="print">Drukuj / PDF</button><button class="btn" data-a="csv">Pobierz CSV</button>` : ""}</div></div>`;
  return form + (r.out ? reportHTML(r, SEC) : "");
}
function repScope(r) {
  let items = S.items, label = "Cały projekt", pf = null;
  if (r.scope === "floor") { const ids = new Set(unitsOf(r.floor).map(u => u.id)); items = items.filter(i => ids.has(i.unit_id)); label = floor(r.floor)?.name || ""; }
  if (r.scope === "unit") { items = items.filter(i => i.unit_id === r.unit); label = "Mieszkanie " + (unit(r.unit)?.code || ""); }
  const ids = new Set(items.map(i => i.id));
  let tasks = S.tasks.filter(t => ids.has(t.item_id));
  if (r.scope === "person") { tasks = S.tasks.filter(t => t.person_id === r.person); label = "Osoba: " + personName(r.person); pf = r.person; }
  const uids = new Set(items.map(i => i.unit_id));
  const notes = S.notes.filter(n => r.scope === "all" || (r.scope !== "person" && uids.has(n.unit_id)));
  return { items, tasks, label, notes, pf };
}
const tRow = t => { const it = item(t.item_id), u = it && unit(it.unit_id), f = u && floor(u.floor_id); return { f: f?.name || "", u: u?.code || "", it: it?.name || "", t }; };
const sortRows = (a, b) => natural(a.u, b.u) || a.it.localeCompare(b.it) || (a.t.sort - b.t.sort);
function reportHTML(r, SEC) {
  const { items, tasks, label, notes } = repScope(r);
  const inR = d => d && d >= r.from && d <= r.to;
  const out = [];
  out.push(`<div class="report"><div class="note">${esc(S.P.client)}${S.P.address ? " · " + esc(S.P.address) : ""}</div><h1>Raport: ${esc(S.P.name)}</h1>
   <p>${esc(label)} · okres ${fmtD(r.from)} – ${fmtD(r.to)}<br><span class="note">Wygenerowano ${fmtTs(new Date().toISOString())} przez ${esc(whoName(S.me.email))}</span></p>`);
  if (r.sec.sum) {
    const fl = floorsSorted().map(f => { const ids = new Set(unitsOf(f.id).map(u => u.id)); const its = items.filter(i => ids.has(i.unit_id)); const ts = tasks.filter(t => its.some(i => i.id === t.item_id)); return { f, its, ts }; }).filter(x => x.its.length);
    out.push(`<h2>Podsumowanie postępu</h2><p><b>${prog(tasks)}%</b> zadań wykonanych · ${tasks.filter(t => t.done).length} z ${tasks.filter(t => !t.na).length} · gotowe meble: ${items.filter(finished).length} z ${items.length}</p>
     ${r.scope !== "person" ? `<table class="stack"><thead><tr><th>Piętro</th><th class="num">Mieszkań</th><th class="num">Mebli</th><th class="num">Zadania</th><th class="num">%</th></tr></thead><tbody>${fl.map(x => `<tr><td data-l="Piętro">${esc(x.f.name)}</td><td class="num" data-l="Mieszkań">${new Set(x.its.map(i => i.unit_id)).size}</td><td class="num" data-l="Mebli">${x.its.length}</td><td class="num" data-l="Zadania">${x.ts.filter(t => t.done).length} / ${x.ts.filter(t => !t.na).length}</td><td class="num" data-l="%"><b>${prog(x.ts)}%</b></td></tr>`).join("")}</tbody></table>` : ""}`);
  }
  if (r.sec.bytask) {
    const names = [...new Set([...allTemplateNames(), ...tasks.map(t => t.from_client ? "Zgłoszone przez klienta" : t.name)])];
    const grp = n => tasks.filter(t => (t.from_client ? "Zgłoszone przez klienta" : t.name) === n);
    out.push(`<h2>Postęp wg rodzaju zadania</h2><table class="stack"><thead><tr><th>Zadanie</th><th class="num">Zrobione</th><th class="num">Wszystkie (bez n/d)</th><th class="num">%</th></tr></thead><tbody>${names.map(n => { const g = grp(n); return g.length ? `<tr><td data-l="Zadanie">${esc(n)}</td><td class="num" data-l="Zrobione">${g.filter(t => t.done).length}</td><td class="num" data-l="Wszystkie">${g.filter(t => !t.na).length}</td><td class="num" data-l="%">${prog(g)}%</td></tr>` : ""; }).join("")}</tbody></table>`);
  }
  const list = (rows, cols) => rows.length ? `<table class="stack"><thead><tr>${cols.map(c => `<th${c[2] ? ' class="num"' : ""}>${c[0]}</th>`).join("")}</tr></thead><tbody>${rows.map(x => `<tr>${cols.map(c => `<td${c[2] ? ' class="num"' : ""} data-l="${c[0]}">${c[1](x)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : `<p class="note">Brak.</p>`;
  const cDone = [["Data", x => fmtD(tsDay(x.t.done_at))], ["Miejsce", x => esc(x.u)], ["Mebel", x => esc(x.it)], ["Zadanie", x => esc(x.t.name)], ["Osoba", x => esc(personName(x.t.person_id) || whoName(x.t.done_by))], ["Godz.", x => x.t.hours ? fmtH(x.t.hours) : "", 1]];
  if (r.sec.done) { const rows = tasks.filter(t => t.done && inR(tsDay(t.done_at))).map(tRow).sort((a, b) => String(a.t.done_at).localeCompare(String(b.t.done_at))); out.push(`<h2>Wykonane w okresie (${rows.length})</h2>` + list(rows, cDone)); }
  if (r.sec.plan) { const rows = tasks.filter(t => !t.done && !t.na && inR(t.start)).map(tRow).sort((a, b) => a.t.start.localeCompare(b.t.start) || sortRows(a, b)); out.push(`<h2>Zaplanowane w okresie (${rows.length})</h2>` + list(rows, [["Start", x => fmtD(x.t.start)], ...cDone.slice(1)])); }
  if (r.sec.hours) {
    const ppl = [...S.people.map(p => p.id), null];
    const rows = ppl.map(id => { const ts = tasks.filter(t => (t.person_id || null) === id); let pl = 0, dn = 0, per = 0; for (const t of ts) { const h = +t.hours || 0; pl += h; if (t.done) dn += h; if (t.done && inR(tsDay(t.done_at))) per += h; } return { n: id ? personName(id) : "Bez osoby", pl, dn, per, cnt: ts.length }; }).filter(x => x.pl || x.cnt && x.n !== "Bez osoby");
    out.push(`<h2>Godziny wg osób</h2>` + list(rows, [["Osoba", x => esc(x.n)], ["Zaplanowane h", x => fmtH(x.pl), 1], ["Wykonane h (łącznie)", x => fmtH(x.dn), 1], ["Wykonane h w okresie", x => fmtH(x.per), 1], ["Pozostało h", x => fmtH(x.pl - x.dn), 1]]));
  }
  if (r.sec.client) { const rows = tasks.filter(t => t.from_client).map(tRow).sort(sortRows); out.push(`<h2>Zadania zgłoszone przez klienta (${rows.length})</h2>` + list(rows, [["Zgłoszono", x => fmtD(tsDay(x.t.created_at))], ["Miejsce", x => esc(x.u)], ["Mebel", x => esc(x.it)], ["Zadanie", x => esc(x.t.name)], ["Stan", x => x.t.done ? "zrobione " + fmtD(tsDay(x.t.done_at)) : x.t.na ? "n/d" : "otwarte"]])); }
  if (r.sec.notes) { const rows = notes.filter(n => !n.ok).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))); out.push(`<h2>Otwarte uwagi (${rows.length})</h2>` + list(rows, [["Data", n => fmtD(tsDay(n.created_at))], ["Miejsce", n => esc(unit(n.unit_id)?.code)], ["Mebel", n => esc(n.item_id ? item(n.item_id)?.name : "całe mieszkanie")], ["Autor", n => esc(n.author_name)], ["Treść", n => esc(n.text)]])); }
  out.push(`</div>`);
  return out.join("");
}
function downloadCSV() {
  const r = S.rep, { tasks } = repScope(r);
  const cell = v => { const s = String(v ?? ""); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const head = ["Piętro", "Mieszkanie", "Mebel", "Zadanie", "Od klienta", "Stan", "Osoba", "Start", "Godziny", "Wykonano", "Kto odhaczył"];
  const rows = tasks.map(tRow).sort((a, b) => natural(a.f, b.f) || sortRows(a, b)).map(x => [x.f, x.u, x.it, x.t.name, x.t.from_client ? "tak" : "", x.t.done ? "zrobione" : x.t.na ? "n/d" : "do zrobienia", personName(x.t.person_id), x.t.start || "", x.t.hours != null ? String(x.t.hours).replace(".", ",") : "", x.t.done_at ? tsDay(x.t.done_at) : "", whoName(x.t.done_by)]);
  const csv = "﻿" + [head, ...rows].map(r => r.map(cell).join(";")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = (S.P.name + " zadania " + today).replace(/[^\p{L}\p{N} _-]/gu, "") + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- ustawienia ----------
function vSettings() {
  const P = S.P;
  return `<div class="sec"><h2>Projekt</h2><div class="row"><label class="f">Nazwa<input type="text" id="s-name" value="${esc(P.name)}"></label><label class="f">Klient<input type="text" id="s-client" value="${esc(P.client)}"></label><label class="f">Adres<input type="text" id="s-addr" value="${esc(P.address)}"></label></div>
   <div class="row" style="margin-top:10px"><label class="note" style="flex:0 1 auto"><input type="checkbox" id="s-arch"${P.archived ? " checked" : ""}> zarchiwizowany (ukryty na liście)</label><button class="btn pri" data-a="saveproj">Zapisz</button></div></div>

  <div class="sec"><h2>Dostęp</h2><p class="note">Osoba loguje się podanym e-mailem i widzi tylko ten projekt. Administratorów dodaje się w bazie (README).</p>
   <table class="grid stack"><thead><tr><th>E-mail</th><th>Imię / nazwa</th><th>Rola</th><th></th></tr></thead><tbody>${S.members.map(m => `<tr><td data-l="E-mail">${esc(m.email)}</td><td data-l="Imię">${esc(m.name)}</td><td data-l="Rola"><select data-a="mrole" data-e="${esc(m.email)}"><option value="wykonawca"${m.role === "wykonawca" ? " selected" : ""}>Wykonawca</option><option value="klient"${m.role === "klient" ? " selected" : ""}>Klient</option></select></td><td><button class="x" data-a="delmember" data-e="${esc(m.email)}">odbierz dostęp</button></td></tr>`).join("") || `<tr><td colspan="4" class="note">Nikt poza administratorem.</td></tr>`}</tbody></table>
   <div class="row" style="margin-top:12px"><label class="f">E-mail<input type="email" id="m-email"></label><label class="f">Imię / nazwa<input type="text" id="m-name"></label><label class="f">Rola<select id="m-role"><option value="wykonawca">Wykonawca</option><option value="klient">Klient</option></select></label><button class="btn pri" data-a="addmember">Dodaj</button></div>
   <p class="note">Wykonawcę powiąż też z osobą w zakładce „Osoby i godziny” (ten sam e-mail), żeby widział „Moje zadania”.</p></div>

  <div class="sec"><h2>Piętra i rzuty</h2>
   <table class="grid stack"><thead><tr><th>Kolejność</th><th>Nazwa</th><th>Rzut</th><th>Mieszkań</th><th></th></tr></thead><tbody>${floorsSorted().map(f => `<tr><td data-l="Kolejność"><input type="number" value="${f.sort}" data-a="fsort" data-f="${f.id}" style="width:70px" aria-label="Kolejność"></td><td data-l="Nazwa"><input type="text" value="${esc(f.name)}" data-a="fname" data-f="${f.id}" aria-label="Nazwa piętra"></td>
    <td data-l="Rzut">${f.plan_url ? `<span class="okc">jest</span>` : `<span class="warn">brak</span>`} <label class="btn sm ghost">zmień obraz<input type="file" accept="image/*" class="hidefile" data-a="fplan" data-f="${f.id}"></label></td><td class="num" data-l="Mieszkań">${unitsOf(f.id).length}</td><td><button class="x" data-a="delfloor" data-f="${f.id}">usuń</button></td></tr>`).join("") || `<tr><td colspan="5" class="note">Brak pięter.</td></tr>`}</tbody></table>
   <div class="row" style="margin-top:12px"><label class="f">Nowe piętro / część<input type="text" id="f-name" placeholder="np. Piętro 1 albo Parter"></label><label class="f">Rzut (JPG/PNG)<input type="file" accept="image/*" id="f-plan"></label><button class="btn pri" data-a="addfloor">Dodaj piętro</button></div>
   <p class="note">Rzut w PDF: zapisz stronę jako obraz albo wyślij PDF do Claude, który doda go do repozytorium. Mieszkania dodajesz w „Rzutach” → „Edytuj pinezki”.</p></div>

  <div class="sec"><h2>Szablony zadań</h2><p class="note">Nowy mebel dostaje zadania z szablonu o tej samej nazwie (np. „Szafa ubraniowa”), a jeśli takiego nie ma – z domyślnego. Jedno zadanie w linii. Zmiana nie rusza istniejących mebli – użyj przycisku na dole, żeby dopisać brakujące.</p>
   <div class="cols"><label class="f">Domyślny (każdy inny mebel)<textarea id="s-tpl" rows="10">${esc((P.task_template || []).join("\n"))}</textarea></label>
   ${Object.entries(P.item_templates || {}).map(([n, v], i) => `<label class="f"><span>${esc(n)} <button class="x" data-a="deltpl" data-n="${esc(n)}">usuń szablon</button></span><textarea data-tpl="${esc(n)}" rows="10">${esc((Array.isArray(v) ? v : []).join("\n"))}</textarea></label>`).join("")}</div>
   <div class="row" style="margin-top:10px"><label class="f">Nowy szablon dla mebla o nazwie<input type="text" id="s-newtpl" placeholder="np. Szafka łazienkowa"></label><button class="btn" data-a="addtpl">Dodaj szablon</button></div>
   <div class="row" style="margin-top:10px"><button class="btn pri" data-a="savetpl">Zapisz szablony</button><button class="btn" data-a="filltpl">Dopisz brakujące zadania do istniejących mebli</button></div></div>

  <div class="sec"><h2>Usunięcie projektu</h2><button class="btn ghost" data-a="delproj">Usuń cały projekt</button> <span class="note">Usuwa piętra, meble, zadania i uwagi. Nie da się cofnąć.</span></div>`;
}

// ---------- akcje ----------
function arm(b, label) {
  if (b.dataset.arm === "1") return true;
  const old = b.textContent; b.dataset.arm = "1"; b.textContent = label || "Na pewno?";
  setTimeout(() => { b.dataset.arm = ""; b.textContent = old; }, 4000);
  return false;
}
async function setTask(id, patch) {
  const t = S.tasks.find(x => x.id === id); if (!t) return;
  const prev = { ...t }; Object.assign(t, patch); render();
  const { data, error } = await sb.from("tasks").update(patch).eq("id", id).select().maybeSingle();
  if (error || !data) { Object.assign(t, prev); fail(error || "Brak uprawnień do tego zadania."); return; }
  upsertLocal("tasks", data); render();
}
async function insert(table, row, arr = table) {
  const data = await q(sb.from(table).insert(row).select().single());
  upsertLocal(arr, data); return data;
}
async function del(table, id) { await q(sb.from(table).delete().eq("id", id)); S[table] = S[table].filter(x => x.id !== id); render(); }
async function reloadTasks() { S.tasks = await fetchAll("tasks", S.pid); render(); }

document.addEventListener("click", async e => {
  const b = e.target.closest("[data-a]"); if (!b || b.tagName === "INPUT" && b.type !== "checkbox" && b.type !== "button") return;
  const a = b.dataset.a;
  if (b.tagName === "INPUT" && b.type === "checkbox") return; // obsługa w "change"
  try {
    switch (a) {
      case "clearerr": S.err = ""; S.info = ""; render(); break;
      case "login": case "signup": {
        e.preventDefault(); S.err = ""; S.info = "";
        const em = $("#lem").value.trim().toLowerCase(), pw = $("#lpw").value;
        if (!em) { $("#lem").focus(); return; }
        if (a === "signup") { if (pw.length < 8) { S.err = "Hasło musi mieć co najmniej 8 znaków."; return render(); } const { error } = await sb.auth.signUp({ email: em, password: pw, options: { emailRedirectTo: location.origin + location.pathname } }); if (error) S.err = error.message; else S.info = "Konto założone. Jeśli przyszedł e-mail z potwierdzeniem – kliknij link, potem zaloguj się."; return render(); }
        if (pw) { const { error } = await sb.auth.signInWithPassword({ email: em, password: pw }); if (error) { S.err = "Nieprawidłowy e-mail lub hasło."; render(); } }
        else { const { error } = await sb.auth.signInWithOtp({ email: em, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } }); if (error) S.err = error.message; else S.info = "Wysłaliśmy link logowania na " + em + ". Otwórz go na tym urządzeniu."; render(); }
        break;
      }
      case "logout": await sb.auth.signOut(); location.hash = "#/"; location.reload(); break;
      case "newproject": {
        const name = $("#np-name").value.trim(); if (!name) return $("#np-name").focus();
        const p = await q(sb.from("projects").insert({ name, client: $("#np-client").value.trim(), address: $("#np-addr").value.trim() }).select().single());
        go(`#/p/${p.id}/ustawienia`); break;
      }
      case "floor": S.floorId = b.dataset.f; S.unitId = null; S.newPin = null; render(); break;
      case "unit": if (S.editPins) return; S.unitId = b.dataset.u; history.replaceState(null, "", `#/p/${S.pid}/rzuty/${S.unitId}`); render(); break;
      case "pinedit": S.editPins = !S.editPins; S.newPin = null; render(); break;
      case "cancelpin": S.newPin = null; render(); break;
      case "addunit": {
        const code = $("#nu-code").value.trim(); if (!code) return $("#nu-code").focus();
        const u = await insert("units", { floor_id: S.floorId, code: code.slice(0, 40), x: S.newPin.x, y: S.newPin.y, sort: S.units.length + 1 });
        S.newPin = null; S.unitId = u.id; render(); break;
      }
      case "renunit": { const u = unit(b.dataset.u); const inp = document.createElement("input"); inp.type = "text"; inp.value = u.code; inp.dataset.a = "ucode"; inp.dataset.u = u.id; inp.setAttribute("aria-label", "Oznaczenie"); b.replaceWith(inp); inp.focus(); break; }
      case "delunit": if (!arm(b, "Na pewno? Usunie meble i zadania")) return; await del("units", b.dataset.u); S.items = S.items.filter(i => i.unit_id !== b.dataset.u); S.unitId = null; render(); break;
      case "tog": S.closed.has(b.dataset.i) ? S.closed.delete(b.dataset.i) : S.closed.add(b.dataset.i); render(); break;
      case "additem": {
        const inp = $("#newitem"), n = (b.dataset.n || inp?.value || "").trim(); if (!n) return inp?.focus();
        const it = await insert("items", { unit_id: b.dataset.u, name: n.slice(0, 120), sort: itemsOf(b.dataset.u).length });
        if (inp) inp.value = ""; const ts = await q(sb.from("tasks").select("*").eq("item_id", it.id)); ts.forEach(t => upsertLocal("tasks", t)); render(); break;
      }
      case "delitem": if (!arm(b, "Na pewno usunąć mebel?")) return; await del("items", b.dataset.i); S.tasks = S.tasks.filter(t => t.item_id !== b.dataset.i); render(); break;
      case "addtask": {
        const inp = document.getElementById("nt-" + b.dataset.i), n = (inp?.value || "").trim(); if (!n) return inp?.focus();
        await insert("tasks", { item_id: b.dataset.i, name: n.slice(0, 200), sort: 1000, from_client: S.role === "klient" }); inp.value = ""; render(); break;
      }
      case "deltask": if (!arm(b, "na pewno?")) return; await del("tasks", b.dataset.t); break;
      case "na": { const t = S.tasks.find(x => x.id === b.dataset.t); await setTask(t.id, { na: !t.na, done: false }); break; }
      case "cyc": { const t = S.tasks.find(x => x.id === b.dataset.t); await setTask(t.id, t.done ? { done: false, na: true } : t.na ? { na: false } : { done: true, na: false }); break; }
      case "zoom": { const d = $("#lb"); d.querySelector("img").src = b.src; d.showModal(); break; }
      case "addnote": {
        const key = b.dataset.i || b.dataset.u, ta = document.getElementById("nn-" + key), fi = document.getElementById("nf-" + key);
        const text = (ta?.value || "").trim(), file = fi?.files[0]; if (!text && !file) return ta?.focus();
        b.disabled = true; b.textContent = "Zapisuję…";
        try { const photo = file ? await upload(file, "notes") : ""; await insert("notes", { unit_id: b.dataset.u, item_id: b.dataset.i || null, text: text.slice(0, 4000), photo }); if (photo) await signUrls([photo]); ta.value = ""; }
        finally { b.disabled = false; b.textContent = "Dodaj uwagę"; render(); }
        break;
      }
      case "noteok": { const n = S.notes.find(x => x.id === b.dataset.n); const d = await q(sb.from("notes").update({ ok: !n.ok }).eq("id", n.id).select().single()); upsertLocal("notes", d); render(); break; }
      case "notedel": if (!arm(b, "na pewno?")) return; await del("notes", b.dataset.n); break;
      case "delphoto": if (!arm(b, "na pewno?")) return; { const p = S.photos.find(x => x.id === b.dataset.p); await del("photos", p.id); sb.storage.from("files").remove([p.path]); } break;
      case "nfilter": S.openOnly = b.dataset.v === "1"; render(); break;
      case "addperson": { const n = $("#np-pname").value.trim(); if (!n) return $("#np-pname").focus(); await insert("people", { project_id: S.pid, name: n.slice(0, 80), email: $("#np-pemail").value.trim().toLowerCase() }); render(); break; }
      case "delperson": if (!arm(b, "na pewno?")) return; await del("people", b.dataset.p); S.tasks.forEach(t => { if (t.person_id === b.dataset.p) t.person_id = null; }); render(); break;
      case "mkrep": readRep(); S.rep.out = true; render(); break;
      case "print": window.print(); break;
      case "csv": downloadCSV(); break;
      case "saveproj": { const d = await q(sb.from("projects").update({ name: $("#s-name").value.trim() || S.P.name, client: $("#s-client").value.trim(), address: $("#s-addr").value.trim(), archived: $("#s-arch").checked }).eq("id", S.pid).select().single()); S.P = d; S.info = "Zapisano."; render(); break; }
      case "addmember": {
        const em = $("#m-email").value.trim().toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(em)) return $("#m-email").focus();
        const d = await q(sb.from("members").upsert({ project_id: S.pid, email: em, name: $("#m-name").value.trim(), role: $("#m-role").value }).select().single());
        S.members = S.members.filter(m => m.email !== em).concat(d); S.info = `Dodano ${em}. Przekaż tej osobie adres strony – loguje się tym e-mailem.`; render(); break;
      }
      case "delmember": if (!arm(b, "na pewno?")) return; await q(sb.from("members").delete().eq("project_id", S.pid).eq("email", b.dataset.e)); S.members = S.members.filter(m => m.email !== b.dataset.e); render(); break;
      case "addfloor": {
        const n = $("#f-name").value.trim(); if (!n) return $("#f-name").focus(); const file = $("#f-plan").files[0];
        b.disabled = true; let plan = ""; if (file) { const p = await upload(file, "plans", 2600); plan = "storage:" + p; await signUrls([p]); }
        await insert("floors", { project_id: S.pid, name: n.slice(0, 60), sort: S.floors.length + 1, plan_url: plan }); b.disabled = false; render(); break;
      }
      case "delfloor": if (!arm(b, "Usunie mieszkania i meble!")) return; await del("floors", b.dataset.f); { const ids = new Set(S.units.filter(u => u.floor_id === b.dataset.f).map(u => u.id)); S.units = S.units.filter(u => !ids.has(u.id)); S.items = S.items.filter(i => !ids.has(i.unit_id)); } render(); break;
      case "savetpl": case "addtpl": case "deltpl": {
        const lines = v => v.split("\n").map(s => s.trim()).filter(Boolean).slice(0, 60);
        const it = {}; document.querySelectorAll("textarea[data-tpl]").forEach(ta => { it[ta.dataset.tpl] = lines(ta.value); });
        if (a === "addtpl") { const n = $("#s-newtpl").value.trim().slice(0, 120); if (!n) return $("#s-newtpl").focus(); if (!it[n]) it[n] = []; }
        if (a === "deltpl") { if (!arm(b, "na pewno?")) return; delete it[b.dataset.n]; }
        const d = await q(sb.from("projects").update({ task_template: lines($("#s-tpl").value), item_templates: it }).eq("id", S.pid).select().single());
        S.P = d; S.info = a === "addtpl" ? "Dodano szablon – wpisz zadania i zapisz." : "Szablony zapisane."; render(); break;
      }
      case "filltpl": {
        const rows = [];
        for (const it of S.items) { const have = new Set(tasksOf(it.id).map(t => t.name)); templateFor(it).forEach((n, i) => { if (!have.has(n)) rows.push({ item_id: it.id, name: n, sort: i + 1 }); }); }
        for (let i = 0; i < rows.length; i += 500) await q(sb.from("tasks").insert(rows.slice(i, i + 500)));
        await reloadTasks(); S.info = `Dopisano ${rows.length} zadań.`; render(); break;
      }
      case "delproj": if (!arm(b, "Na pewno usunąć CAŁY projekt?")) return; await q(sb.from("projects").delete().eq("id", S.pid)); go("#/"); break;
    }
  } catch (err) { console.error(err); }
});

function readRep() {
  const r = S.rep; r.scope = $("#r-scope").value; r.from = $("#r-from").value || r.from; r.to = $("#r-to").value || r.to;
  if ($("#r-floor")) r.floor = $("#r-floor").value; if ($("#r-unit")) r.unit = $("#r-unit").value; if ($("#r-person")) r.person = $("#r-person").value;
  if (r.scope === "floor" && !r.floor) r.floor = floorsSorted()[0]?.id || "";
  if (r.scope === "unit" && !r.unit) r.unit = S.units[0]?.id || "";
  if (r.scope === "person" && !r.person) r.person = S.people[0]?.id || "";
}

document.addEventListener("change", async e => {
  const t = e.target, a = t.dataset.a;
  try {
    if (t.id === "r-scope" || t.id === "r-floor" || t.id === "r-unit" || t.id === "r-person" || t.id === "r-from" || t.id === "r-to") { readRep(); S.rep.out = false; return setTimeout(render); }
    if (!a) return;
    switch (a) {
      case "showarch": S.showArch = t.checked; render(); break;
      case "tk": await setTask(t.dataset.t, t.checked ? { done: true, na: false } : { done: false }); break;
      case "tf": { let v = t.value; if (t.dataset.f === "hours") v = v === "" ? null : Math.max(0, Math.round(parseFloat(v.replace(",", ".")) * 10) / 10) || 0; else v = v || null; await setTask(t.dataset.t, { [t.dataset.f]: v }); break; }
      case "tperson": await setTask(t.dataset.t, { person_id: t.value || null }); break;
      case "tname": { const n = t.value.trim(); if (n) await setTask(t.dataset.t, { name: n.slice(0, 200) }); break; }
      case "iname": { const n = t.value.trim(); if (n) upsertLocal("items", await q(sb.from("items").update({ name: n.slice(0, 120) }).eq("id", t.dataset.i).select().single())); break; }
      case "ucode": { const n = t.value.trim(); if (n) upsertLocal("units", await q(sb.from("units").update({ code: n.slice(0, 40) }).eq("id", t.dataset.u).select().single())); setTimeout(render); break; }
      case "rsec": S.rep.sec[t.dataset.k] = t.checked; break;
      case "mrole": await q(sb.from("members").update({ role: t.value }).eq("project_id", S.pid).eq("email", t.dataset.e)); S.members.find(m => m.email === t.dataset.e).role = t.value; break;
      case "fname": upsertLocal("floors", await q(sb.from("floors").update({ name: t.value.trim() || "Piętro" }).eq("id", t.dataset.f).select().single())); break;
      case "fsort": upsertLocal("floors", await q(sb.from("floors").update({ sort: parseInt(t.value) || 0 }).eq("id", t.dataset.f).select().single())); break;
      case "fplan": { const f = t.files[0]; if (!f) return; const p = await upload(f, "plans", 2600); upsertLocal("floors", await q(sb.from("floors").update({ plan_url: "storage:" + p }).eq("id", t.dataset.f).select().single())); await signUrls([p]); S.info = "Rzut zmieniony."; render(); break; }
      case "photo": {
        const files = [...t.files]; t.parentElement.firstChild.textContent = "Wysyłam…";
        for (const f of files) { const p = await upload(f, "photos"); await insert("photos", { item_id: t.dataset.i, path: p }); await signUrls([p]); }
        render(); break;
      }
    }
  } catch (err) { console.error(err); render(); }
});
document.addEventListener("focusout", () => setTimeout(() => { if (pending) render(); }, 0));
document.addEventListener("submit", e => { e.preventDefault(); if (e.target.id === "loginf") document.querySelector('[data-a="login"]').click(); });
$("#lb").addEventListener("click", () => $("#lb").close());

// przeciąganie i dodawanie pinezek
let drag = null;
document.addEventListener("pointerdown", e => {
  if (!S.editPins) return; const board = e.target.closest("#board"); if (!board) return;
  const p = e.target.closest(".pin");
  if (p) { e.preventDefault(); drag = { el: p, u: p.dataset.u }; p.setPointerCapture(e.pointerId); return; }
  const r = board.getBoundingClientRect();
  S.newPin = { x: Math.round((e.clientX - r.left) / r.width * 1000) / 10, y: Math.round((e.clientY - r.top) / r.height * 1000) / 10 }; render();
  setTimeout(() => $("#nu-code")?.focus(), 0);
});
document.addEventListener("pointermove", e => {
  if (!drag) return; const r = $("#board").getBoundingClientRect();
  drag.x = Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100)); drag.y = Math.min(100, Math.max(0, (e.clientY - r.top) / r.height * 100));
  drag.el.style.left = drag.x + "%"; drag.el.style.top = drag.y + "%";
});
document.addEventListener("pointerup", async () => {
  if (!drag) return; const d = drag; drag = null; if (d.x == null) return;
  try { upsertLocal("units", await q(sb.from("units").update({ x: Math.round(d.x * 10) / 10, y: Math.round(d.y * 10) / 10 }).eq("id", d.u).select().single())); } catch { }
  render();
});

// ---------- start ----------
let booting = null;
function boot() { if (!booting) booting = (async () => { await loadMe(); S.err = ""; S.info = ""; await route(); })(); return booting; }
sb.auth.onAuthStateChange((ev, session) => {
  if (ev === "SIGNED_OUT") { S.me = null; booting = null; render(); return; }
  if (session && !S.me) setTimeout(boot, 0);
  else if (!session && ev === "INITIAL_SESSION") render();
});
