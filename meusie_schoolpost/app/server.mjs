// Meusie Schoolpost – het scherm in Home Assistant en de planner.
// Het scherm is alleen bereikbaar via Home Assistant zelf (ingress); er staat geen poort open naar buiten.
import http from "node:http";
import { instellingen, lees, bewaar, log } from "./opslag.mjs";
import { open, sluit, afsluiten, houdOpen, openGehouden, bezigMet, nogEven, wacht } from "./browser.mjs";
import { rondeParro, wakkerParro, parroInloggen, Uitgelogd } from "./parro.mjs";
import crypto from "node:crypto";
import { rondeIsy, wakkerIsy } from "./isy.mjs";

const POORT = 8099;
const HA_INGRESS = ["172.30.32.2", "::ffff:172.30.32.2"];

/* ---------- versturen naar Meusie ---------- */
async function naarMeusie(body) {
  const o = instellingen();
  if (!o.gezin_code || !o.brievenbus) throw new Error("Vul eerst de gezinscode en het adres van Meusie in bij de instellingen van de add-on.");
  const r = await fetch(o.brievenbus, { method: "POST", headers: { "content-type": "application/json", "x-gezin-token": o.gezin_code }, body: JSON.stringify(body) });
  if (r.status === 401) throw new Error("De gezinscode klopt niet. Controleer de instellingen van de add-on.");
  if (!r.ok) throw new Error(`Meusie gaf een fout (${r.status}).`);
  return r.json().catch(() => ({}));
}

/* ---------- logboek naar Meusie (zodat problemen op afstand te zien zijn) ---------- */
// De laatste regels van het logboek, zonder e-mailadressen en zonder de lange lijsten met Parro-gegevens.
const VERSIE = "0.7.5"; // gelijk houden met config.yaml
async function logNaarMeusie() {
  const regels = (lees().log || []).slice(-40)
    .map((r) => r.replace(/\S+@\S+/g, "[e-mail]"))
    .map((r) => (/Parro-gegevens gezien/.test(r) ? r.slice(0, 60) + " …" : r.slice(0, 400)));
  const tekst = `versie ${VERSIE}\n` + regels.join("\n");
  await naarMeusie({ type: "status", bron: "schoolpost_log", ok: true, bericht: tekst.slice(-5800) }).catch(() => {});
}

/* ---------- automatisch opnieuw inloggen bij Parro ---------- */
// Alleen als e-mailadres en wachtwoord zijn ingevuld. Niet vaker dan eens per 20 minuten, en na een mislukte
// poging (bijvoorbeeld een verkeerd wachtwoord) pas na 12 uur opnieuw, zodat het account niet geblokkeerd raakt.
const sleutelVan = (o) => crypto.createHash("sha256").update(o.parroEmail + "\n" + o.parroWachtwoord).digest("hex").slice(0, 16);
async function parroAutoInlog(ctx, o, s, waarom) {
  if (!o.parroEmail || !o.parroWachtwoord) return false;
  const nu = Date.now();
  const a = s.autoInlog || {};
  // alleen bij een geweigerd wachtwoord of een extra code 12 uur wachten (anders kan het account geblokkeerd raken)
  if (a.ok === false && a.blok && a.sleutel === sleutelVan(o) && nu - a.tijd < 12 * 3600e3) {
    log("Automatisch inloggen bij Parro sla ik over: het lukte eerder niet. Pas het wachtwoord aan of log zelf in.");
    return false;
  }
  if (a.tijd && nu - a.tijd < 20 * 60000) return false;
  log(`Parro was uitgelogd; ik log automatisch opnieuw in (${waarom}).`);
  try {
    const r = await parroInloggen(ctx, o.parroEmail, o.parroWachtwoord);
    s.autoInlog = { tijd: nu, ok: true };
    log(r === "al ingelogd" ? "Parro bleek toch nog ingelogd." : "Automatisch inloggen bij Parro gelukt.");
    bewaar();
    return true;
  } catch (e) {
    s.autoInlog = { tijd: nu, ok: false, fout: e.message, sleutel: sleutelVan(o), blok: /accepteerde|extra code/.test(e.message) };
    log(`Automatisch inloggen bij Parro mislukt: ${e.message}.`);
    bewaar();
    return false;
  }
}
// Kan de add-on het zelf herstellen? Dan is uitgelogd zijn geen probleem voor Meusie (geen melding),
// tenzij het drie keer achter elkaar niet lukte of het wachtwoord werd geweigerd.
const zelfHerstel = (o, s) => !!(o.parroEmail && o.parroWachtwoord) && !(s.autoInlog && s.autoInlog.blok) && (s.parroHerstelFouten || 0) < 3;
const uitTekst = (s) => s.autoInlog && s.autoInlog.ok === false && Date.now() - s.autoInlog.tijd < 12 * 3600e3
  ? `Parro: uitgelogd en automatisch inloggen lukte niet (${s.autoInlog.fout}), log opnieuw in via Home Assistant > Schoolpost`
  : "Parro: uitgelogd, log opnieuw in via Home Assistant > Schoolpost";

/* ---------- een ronde ---------- */
let laatsteRonde = null;
export async function ronde(waarom) {
  const o = instellingen();
  const s = lees();
  const resultaat = { start: new Date().toISOString(), waarom, delen: [], ok: true, nieuw: 0 };
  laatsteRonde = resultaat;
  log(`Ronde gestart (${waarom}).`);
  try {
    const ctx = await open("ronde");
    if (o.parro) {
      try {
        const eersteKeer = !Object.keys(s.gezien).some((k) => k.startsWith("parro:"));
        let r;
        try { r = await rondeParro(ctx, o, (ref) => !!s.gezien[ref], eersteKeer); }
        catch (e) {
          if (!(e instanceof Uitgelogd) || !(await parroAutoInlog(ctx, o, s, waarom))) throw e;
          r = await rondeParro(ctx, o, (ref) => !!s.gezien[ref], eersteKeer);
        }
        let doorgestuurd = 0;
        for (const b of r.berichten) {
          await naarMeusie(b);
          s.gezien[b.id] = Date.now();
          doorgestuurd++;
          await wacht(400);
        }
        s.bronnen.parro = { ok: true, tijd: Date.now(), bericht: `${r.groepen === 1 ? "1 groep" : r.groepen + " groepen"} en ${r.chats === 1 ? "1 chat" : r.chats + " chats"} bekeken, ${doorgestuurd} nieuw.` };
        s.parroHerstelFouten = 0;
        resultaat.delen.push(`Parro: ${doorgestuurd === 0 ? "niets nieuws" : doorgestuurd === 1 ? "1 nieuw bericht" : doorgestuurd + " nieuwe berichten"}`);
        resultaat.nieuw += doorgestuurd;
      } catch (e) {
        const uit = e instanceof Uitgelogd;
        s.bronnen.parro = { ok: false, uitgelogd: uit, tijd: Date.now(), bericht: e.message };
        if (uit) s.parroHerstelFouten = (s.parroHerstelFouten || 0) + 1;
        if (uit && zelfHerstel(o, s)) {
          // geen alarm: bij de volgende controle logt de add-on opnieuw in
          resultaat.delen.push("Parro: even uitgelogd, ik log bij de volgende controle vanzelf weer in");
        } else {
          resultaat.ok = false;
          resultaat.delen.push(uit ? uitTekst(s) : `Parro: ${e.message}`);
        }
        log(`Parro mislukt: ${e.message}`);
      }
    }
    if (o.isy) {
      try {
        const eersteKeer = !Object.keys(s.gezien).some((k) => k.startsWith("isy:"));
        const r = await rondeIsy(ctx, o, (ref) => !!s.gezien[ref], eersteKeer);
        for (const ref of r.overslaan) s.gezien[ref] = Date.now();
        let doorgestuurd = 0;
        const opnieuw = new Set(s.opnieuw || []);
        for (const b of r.berichten) {
          const { extraGezien, ...body } = b;
          if (opnieuw.has(b.id)) body.opnieuw = true; // Meusie leest hem opnieuw en vervangt de oude vragen
          await naarMeusie(body);
          for (const ref of [b.id, ...(extraGezien || [])]) s.gezien[ref] = Date.now();
          bewaar();
          doorgestuurd++;
          await wacht(400);
        }
        s.opnieuw = [];
        s.bronnen.isy = { ok: true, tijd: Date.now(), bericht: `${r.verslag.join(", ")}. ${doorgestuurd === 0 ? "Niets nieuws doorgestuurd." : doorgestuurd + " doorgestuurd naar Meusie."}` };
        resultaat.delen.push(`Isy: ${doorgestuurd === 0 ? "niets nieuws" : doorgestuurd === 1 ? "1 nieuw bericht" : doorgestuurd + " nieuwe berichten"}`);
        resultaat.nieuw += doorgestuurd;
      } catch (e) {
        resultaat.ok = false;
        const uit = e instanceof Uitgelogd;
        s.bronnen.isy = { ok: false, uitgelogd: uit, tijd: Date.now(), bericht: e.message };
        resultaat.delen.push(uit ? "Isy: uitgelogd, log opnieuw in via Home Assistant > Schoolpost" : `Isy: ${e.message}`);
        log(`Isy mislukt: ${e.message}`);
      }
    }
  } catch (e) {
    resultaat.ok = false;
    resultaat.delen.push(e.message);
    log(`Ronde mislukt: ${e.message}`);
  } finally {
    if (bezigMet() === "ronde") await sluit();
  }
  resultaat.eind = new Date().toISOString();
  s.laatste = resultaat;
  log(`Ronde klaar: ${resultaat.delen.join(" | ") || "niets te doen"}`);
  logNaarMeusie();
  bewaar();
  await naarMeusie({ type: "status", bron: "schoolpost", ok: resultaat.ok, aantal: resultaat.nieuw, bericht: resultaat.delen.join(". ") + "." }).catch((e) => log(`Status naar Meusie lukte niet: ${e.message}`));
  return resultaat;
}

/* ---------- nachtcontrole: alleen even laten zien dat we er nog zijn ---------- */
// Parro en Isy sluiten de inlog na een lange stilte (de nacht van 17:30 tot 7:15 is te lang).
// Hier wordt alleen een beginpagina geopend: niets gelezen, niets aangetikt, niets naar Meusie
// behalve een melding als de inlog toch al weg blijkt te zijn.
export async function wakker(waarom) {
  const o = instellingen();
  const s = lees();
  const fout = [];
  log(`Nachtcontrole gestart (${waarom}).`);
  try {
    const ctx = await open("ronde");
    if (o.parro) {
      try {
        try { await wakkerParro(ctx); }
        catch (e) {
          if (!(e instanceof Uitgelogd) || !(await parroAutoInlog(ctx, o, s, "nachtcontrole"))) throw e;
          await wakkerParro(ctx);
        }
        s.parroHerstelFouten = 0;
      } catch (e) {
        const uit = e instanceof Uitgelogd;
        if (uit) {
          s.bronnen.parro = { ok: false, uitgelogd: true, tijd: Date.now(), bericht: e.message };
          s.parroHerstelFouten = (s.parroHerstelFouten || 0) + 1;
        }
        // kan de add-on het zelf herstellen, dan geen melding (alleen in het logboek)
        if (uit && zelfHerstel(o, s)) log("Parro is even uitgelogd; bij de volgende controle log ik vanzelf weer in.");
        else fout.push(uit ? uitTekst(s) : `Parro: ${e.message}`);
      }
    }
    if (o.isy) {
      try { await wakkerIsy(ctx, o); }
      catch (e) {
        const uit = e instanceof Uitgelogd;
        if (uit) s.bronnen.isy = { ok: false, uitgelogd: true, tijd: Date.now(), bericht: e.message };
        fout.push(uit ? "Isy: uitgelogd, log opnieuw in via Home Assistant > Schoolpost" : `Isy: ${e.message}`);
      }
    }
  } catch (e) {
    fout.push(e.message);
  } finally {
    if (bezigMet() === "ronde") await sluit();
  }
  s.wakker = { tijd: Date.now(), ok: !fout.length };
  log(`Nachtcontrole klaar: ${fout.length ? fout.join(" | ") : "nog ingelogd"}`);
  logNaarMeusie();
  bewaar();
  // alleen als de inlog al weg is, hoort Meusie het (dan zie je het 's ochtends meteen)
  const uitgelogd = fout.filter((f) => f.includes("uitgelogd"));
  if (uitgelogd.length) await naarMeusie({ type: "status", bron: "schoolpost", ok: false, aantal: 0, bericht: uitgelogd.join(". ") + "." }).catch((e) => log(`Status naar Meusie lukte niet: ${e.message}`));
}

/* ---------- planner: op de ingestelde tijden, met een paar minuten speling ---------- */
const nu = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Amsterdam", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { datum: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
};
function speling(datum, tijd) {
  // vaste maar per dag andere speling van 0 tot 9 minuten
  let h = 0;
  for (const c of datum + tijd) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 10;
}
setInterval(async () => {
  const o = instellingen();
  const s = lees();
  const { datum, min } = nu();
  s.gedaan ||= {};
  for (const t of o.tijden) {
    const [hh, mm] = t.split(":").map(Number);
    const doel = hh * 60 + mm + speling(datum, t);
    const sleutel = `${datum} ${t}`;
    if (min >= doel && min < doel + 60 && !s.gedaan[sleutel] && !bezigMet()) {
      s.gedaan[sleutel] = Date.now();
      for (const k of Object.keys(s.gedaan)) if (!k.startsWith(datum)) delete s.gedaan[k];
      bewaar();
      await ronde(`gepland, ${t}`).catch(() => {});
    }
  }
  for (const t of o.wakker) {
    const [hh, mm] = t.split(":").map(Number);
    const doel = hh * 60 + mm + speling(datum, t);
    const sleutel = `${datum} wakker ${t}`;
    if (min >= doel && min < doel + 60 && !s.gedaan[sleutel] && !bezigMet()) {
      s.gedaan[sleutel] = Date.now();
      bewaar();
      await wakker(`gepland, ${t}`).catch(() => {});
    }
  }
}, 30000);

/* ---------- inloggen via het scherm in Home Assistant ---------- */
let loginPage = null;
const SITES = { parro: "https://talk.parro.com/", isy: () => instellingen().isy_adres + "/login" };

async function startInloggen(bron) {
  const url = typeof SITES[bron] === "function" ? SITES[bron]() : SITES[bron];
  if (bron === "isy" && !/^https:\/\/[a-z0-9-]+\.isy-school\.nl\/login$/i.test(url)) throw new Error("Vul eerst bij Instellingen van deze add-on het adres van Isy in, bijvoorbeeld https://bsdeschatgraver.isy-school.nl");
  const ctx = await open("inloggen");
  nogEven();
  if (!loginPage || loginPage.isClosed()) loginPage = await ctx.newPage();
  await loginPage.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await wacht(2500);
}
async function stopInloggen() {
  loginPage = null;
  if (bezigMet() === "inloggen") await sluit();
}

/* ---------- het scherm ---------- */
const PAGINA = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Meusie Schoolpost</title>
<style>
:root{--paars:#4B45D1;--zacht:#F4F5F8;--tekst:#1E2230;--grijs:#6B7180}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--tekst);background:#F7F7FB}
main{max-width:760px;margin:0 auto;padding:20px 16px 40px;display:flex;flex-direction:column;gap:14px}
h1{font-size:22px;margin:0}.kaart{background:#fff;border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:10px;box-shadow:0 1px 2px rgba(0,0,0,.05)}
.rij{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.klein{font-size:13px;color:var(--grijs)}
button{font:inherit;font-weight:700;border:0;border-radius:12px;padding:10px 16px;cursor:pointer;background:var(--paars);color:#fff}
button.zacht{background:#ECEBFB;color:#2E2A8C}button:disabled{opacity:.5;cursor:default}
.lamp{width:10px;height:10px;border-radius:50%;display:inline-block;flex:none}
#scherm{width:100%;max-width:560px;border-radius:10px;border:1px solid #E3E5EC;cursor:crosshair;display:block}
input{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid #D6D9E2;flex:1;min-width:180px}
pre{white-space:pre-wrap;font-size:12px;background:var(--zacht);border-radius:10px;padding:10px;max-height:260px;overflow:auto;margin:0}
</style></head><body><main>
<h1>Meusie Schoolpost</h1>
<p class="klein" style="margin:0">Deze browser blijft ingelogd bij Parro en Isy en kijkt een paar keer per dag of er iets nieuws is. Nieuwe berichten gaan naar Meusie. Je wachtwoord wordt nergens opgeslagen.</p>
<section class="kaart" id="status">Laden…</section>
<section class="kaart" id="login">
  <b>Inloggen</b>
  <span class="klein">Log hier één keer zelf in. Daarna blijft de browser ingelogd, ook na een herstart.</span>
  <div class="rij"><button onclick="inloggen('parro')">Inloggen bij Parro</button><button onclick="inloggen('isy')">Inloggen bij Isy</button></div>
  <div id="venster" style="display:none;flex-direction:column;gap:10px">
    <span class="klein">Klik in het plaatje op een invulveld, typ dan hieronder en druk op Versturen. Je wachtwoord wordt niet bewaard; alleen de ingelogde sessie blijft staan.</span>
    <img id="scherm" alt="Scherm van de browser" onclick="klik(event)">
    <div class="rij"><input id="tekst" type="password" placeholder="Typ hier (verborgen)" autocomplete="off"><button onclick="typ()">Versturen</button>
      <button class="zacht" onclick="toon()">Toon</button></div>
    <div class="rij"><button class="zacht" onclick="toets('Enter')">Enter</button><button class="zacht" onclick="toets('Tab')">Tab</button><button class="zacht" onclick="toets('Backspace')">Wis teken</button>
      <button onclick="klaar()" style="margin-left:auto">Klaar met inloggen</button></div>
  </div>
</section>
<section class="kaart"><b>Logboek</b><pre id="log"></pre></section>
</main>
<script>
const basis = location.pathname.replace(/\\/$/, '');
const api = (p, body) => fetch(basis + '/api/' + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(r => r.json());
let timer = null;
async function status() {
  const s = await api('status');
  const lamp = (naam, p, uit) => '<div class="rij"><span class="lamp" style="background:' + (!p ? '#C8CCD6' : p.ok ? '#3CB98A' : '#F0A020') + '"></span><span><b>' + naam + '</b> · ' + (p ? esc(p.bericht) : uit) + '</span></div>';
  document.getElementById('status').innerHTML =
    '<b>Status</b>' +
    lamp('Parro', s.bronnen.parro, 'Nog niet gebruikt.') +
    lamp('Isy', s.bronnen.isy, s.isyAan ? 'Nog niet gebruikt.' : 'Staat uit. Zet Isy aan bij Instellingen van deze add-on.') +
    (s.laatste ? '<span class="klein">Laatste ronde: ' + new Date(s.laatste.eind || s.laatste.start).toLocaleString('nl-NL') + ' · ' + esc((s.laatste.delen || []).join(', ')) + '</span>' : '') +
    '<span class="klein">Vaste tijden: ' + s.tijden.join(' en ') + ' (met een paar minuten speling). ' + (s.parroOpen ? 'Parro blijft tussendoor open staan' + (s.parroIsOpen ? '' : ' (nu niet, wordt zo opnieuw geprobeerd)') + '. ' : '') + (s.wakker && s.wakker.length ? 'Nachtcontrole om ' + s.wakker.join(' en ') + ': alleen kijken of de inlog er nog is' + (s.wakkerLaatst ? ' (laatst: ' + new Date(s.wakkerLaatst.tijd).toLocaleString('nl-NL') + ', ' + (s.wakkerLaatst.ok ? 'nog ingelogd' : 'niet gelukt') + ')' : '') + '. ' : '') + (s.codeIngevuld ? '' : '<b style="color:#B9441B">Vul de gezinscode en het adres van Meusie in bij Instellingen van deze add-on.</b>') + '</span>' +
    '<div class="rij"><button ' + (s.bezig ? 'disabled' : '') + ' onclick="ronde()">' + (s.bezig === 'ronde' ? 'Bezig met kijken…' : 'Nu kijken') + '</button>' +
    (s.isyAan ? '<button class="zacht" ' + (s.bezig ? 'disabled' : '') + ' onclick="opnieuw()">Isy-nieuws opnieuw laten lezen</button>' : '') + '</div>';
  document.getElementById('log').textContent = s.log.slice(-40).join('\\n');
}
const esc = (t) => String(t || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function ronde() { await api('ronde', {}); setTimeout(status, 500); }
async function opnieuw() {
  if (!confirm('Het Isy-nieuws van de afgelopen 14 dagen nog een keer naar Meusie sturen? Vragen die nog openstaan over die berichten worden vervangen; wat al in de agenda of op de takenlijst staat, blijft staan.')) return;
  const r = await api('opnieuw', {}); if (!r.ok) return alert(r.fout); setTimeout(status, 500);
}
async function inloggen(bron) {
  const r = await api('inloggen', { bron }); if (!r.ok) return alert(r.fout);
  document.getElementById('venster').style.display = 'flex'; ververs();
}
function ververs() { clearInterval(timer); timer = setInterval(() => { document.getElementById('scherm').src = basis + '/api/scherm?t=' + Date.now(); }, 900); }
async function klik(e) { const r = e.target.getBoundingClientRect(); await api('klik', { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }); }
async function typ() { const i = document.getElementById('tekst'); if (!i.value) return; await api('typ', { tekst: i.value }); i.value = ''; }
async function toets(t) { await api('toets', { toets: t }); }
function toon() { const i = document.getElementById('tekst'); i.type = i.type === 'password' ? 'text' : 'password'; }
async function klaar() { clearInterval(timer); document.getElementById('venster').style.display = 'none'; const r = await api('klaar', {}); alert(r.bericht || 'Klaar.'); status(); }
status(); setInterval(status, 5000);
</script></body></html>`;

const lijf = (req) => new Promise((ok) => { let d = ""; req.on("data", (c) => { d += c; if (d.length > 20000) req.destroy(); }); req.on("end", () => { try { ok(JSON.parse(d || "{}")); } catch { ok({}); } }); });
const stuur = (res, code, body, type = "application/json") => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(type === "application/json" ? JSON.stringify(body) : body); };

http.createServer(async (req, res) => {
  // alleen Home Assistant zelf mag dit scherm tonen
  if (!HA_INGRESS.includes(req.socket.remoteAddress || "")) return stuur(res, 403, { ok: false, fout: "Alleen via Home Assistant." });
  const pad = (req.url || "/").split("?")[0].replace(/^.*\/api\//, "/api/");
  try {
    if (!pad.startsWith("/api/")) return stuur(res, 200, PAGINA, "text/html; charset=utf-8");
    if (pad === "/api/status") {
      const s = lees(), o = instellingen();
      return stuur(res, 200, { bronnen: s.bronnen, laatste: s.laatste || null, log: s.log, tijden: o.tijden, parroOpen: o.parro && o.parroOpen, parroIsOpen: openGehouden(), wakker: o.wakker, wakkerLaatst: s.wakker || null, bezig: bezigMet(), codeIngevuld: !!(o.gezin_code && o.brievenbus), isyAan: o.isy && !!o.isy_adres });
    }
    if (req.method !== "POST" && pad !== "/api/scherm") return stuur(res, 405, { ok: false });
    if (pad === "/api/ronde") {
      if (bezigMet()) return stuur(res, 200, { ok: false, fout: "Even geduld, de browser is bezig." });
      ronde("met de hand").catch(() => {});
      return stuur(res, 200, { ok: true });
    }
    if (pad === "/api/opnieuw") {
      // Isy-nieuws van de laatste 14 dagen nog een keer naar Meusie sturen (bijvoorbeeld als Meusie slimmer is geworden)
      if (bezigMet()) return stuur(res, 200, { ok: false, fout: "Even geduld, de browser is bezig." });
      const s = lees(), grens = Date.now() - 14 * 864e5;
      const refs = Object.entries(s.gezien).filter(([k, t]) => k.startsWith("isy:nieuws:") && t >= grens).map(([k]) => k);
      for (const k of refs) delete s.gezien[k];
      s.opnieuw = refs;
      bewaar();
      log(`Isy-nieuws opnieuw laten lezen: ${refs.length} berichten.`);
      ronde("opnieuw lezen").catch(() => {});
      return stuur(res, 200, { ok: true, aantal: refs.length });
    }
    if (pad === "/api/inloggen") {
      const { bron } = await lijf(req);
      if (!SITES[bron]) return stuur(res, 400, { ok: false, fout: "Onbekende bron." });
      await startInloggen(bron);
      return stuur(res, 200, { ok: true });
    }
    if (!loginPage || loginPage.isClosed()) return stuur(res, 200, { ok: false, fout: "Er staat geen inlogscherm open." });
    nogEven();
    if (pad === "/api/scherm") {
      const png = await loginPage.screenshot({ type: "jpeg", quality: 70 });
      res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "no-store" });
      return res.end(png);
    }
    const b = await lijf(req);
    if (pad === "/api/klik") {
      const v = loginPage.viewportSize() || { width: 560, height: 900 };
      await loginPage.mouse.click(Math.max(0, Math.min(1, +b.x)) * v.width, Math.max(0, Math.min(1, +b.y)) * v.height);
      return stuur(res, 200, { ok: true });
    }
    if (pad === "/api/typ") { await loginPage.keyboard.type(String(b.tekst || "").slice(0, 300), { delay: 40 }); return stuur(res, 200, { ok: true }); }
    if (pad === "/api/toets") {
      if (!["Enter", "Tab", "Backspace"].includes(b.toets)) return stuur(res, 400, { ok: false });
      await loginPage.keyboard.press(b.toets); return stuur(res, 200, { ok: true });
    }
    if (pad === "/api/klaar") {
      await stopInloggen();
      log("Inlogscherm gesloten. Ik kijk nu meteen of het inloggen gelukt is.");
      const r = await ronde("na inloggen");
      return stuur(res, 200, { ok: true, bericht: r.ok ? "Gelukt: de browser is ingelogd." : "Nog niet gelukt: " + r.delen.join(", ") });
    }
    return stuur(res, 404, { ok: false });
  } catch (e) {
    log(`Fout: ${e.message}`);
    return stuur(res, 500, { ok: false, fout: e.message });
  }
}).listen(POORT, () => log(`Meusie Schoolpost ${VERSIE} staat klaar. Vaste tijden: ${instellingen().tijden.join(", ")}. Nachtcontrole: ${instellingen().wakker.join(", ") || "uit"}.`));

process.on("SIGTERM", async () => { await afsluiten(); process.exit(0); });

// Parro tussen de rondes open laten staan, zoals de app op je telefoon: Parro sluit de inlog
// na ongeveer 8 uur, maar een open pagina kan hem zelf vernieuwen.
setTimeout(async () => {
  const o = instellingen();
  if (o.parro && o.parroOpen) {
    await houdOpen("https://talk.parro.com/");
    log(openGehouden() ? "Parro blijft tussen de rondes open staan in de browser." : "Parro open laten staan lukte nog niet; ik probeer het over een half uur opnieuw.");
  }
}, 15000);
