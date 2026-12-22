// Parro: lees de groepsberichten en het chatoverzicht, zoals de Parro-website ze zelf ophaalt.
// De browser doet wat jij ook zou doen: Parro openen, een groep aantikken, terug. Meusie kijkt mee
// naar wat de website binnenkrijgt en geeft alleen nieuwe berichten door.
import { semantiekAan, klikOpTekst, knoppen, wacht } from "./browser.mjs";
import { log, instellingen } from "./opslag.mjs";

export class Uitgelogd extends Error {}

const API = "https://rest-v2.parro.com/rest/v2/";
const items = (j) => (Array.isArray(j?.items) ? j.items : Array.isArray(j) ? j : []);
const idVan = (x) => x?.links?.[0]?.id ?? x?.id ?? null;
const naamVan = (p) => [p?.firstname, p?.surname].filter(Boolean).join(" ");
export const schoon = (s) => String(s || "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/\n{3,}/g, "\n\n").trim();
const tekstVan = (m) => schoon(m?.contents ?? m?.content ?? m?.text ?? m?.message ?? m?.body ?? "");

// Kijkt mee hoe Parro zijn opslag in de browser opent (workers en databank). Alleen voor het logboek.
const DIAG = `(() => {
  const meld = (t) => { try { console.info("MEUSIE-DIAG " + t); } catch (e) {} };
  const kort = (u) => String(u).replace(/^https?:\\/\\/[^/]+/, "").slice(0, 60);
  for (const naam of ["Worker", "SharedWorker"]) {
    const Oud = self[naam];
    if (!Oud) { meld(naam + " ontbreekt"); continue; }
    self[naam] = function (url, opt) {
      meld(naam + " start " + kort(url));
      try {
        const w = new Oud(url, opt);
        w.addEventListener && w.addEventListener("error", (e) => meld(naam + " fout " + kort(url) + ": " + (e.message || "onbekend")));
        return w;
      } catch (e) { meld(naam + " kon niet starten " + kort(url) + ": " + e); throw e; }
    };
    self[naam].prototype = Oud.prototype;
  }
  const open = indexedDB.open.bind(indexedDB);
  indexedDB.open = (n, v) => {
    const q = open(n, v); const t0 = Date.now();
    meld("indexedDB open " + String(n).slice(0, 30));
    q.addEventListener("success", () => meld("indexedDB klaar " + String(n).slice(0, 30) + " na " + (Date.now() - t0) + "ms"));
    q.addEventListener("error", () => meld("indexedDB fout " + String(n).slice(0, 30)));
    q.addEventListener("blocked", () => meld("indexedDB geblokkeerd " + String(n).slice(0, 30)));
    return q;
  };
  meld("start; crossOriginIsolated=" + self.crossOriginIsolated + "; opfs=" + !!(navigator.storage && navigator.storage.getDirectory));
})();`;

function vanger(page) {
  const vangst = [];
  // voor het logboek: welke verzoeken Parro deed en welke mislukten (alleen het pad, geen inhoud)
  vangst.verzoeken = [];
  const kort = (u) => { try { const x = new URL(u); return (x.host === "rest-v2.parro.com" ? "" : x.host) + x.pathname.replace("/rest/v2/", "").replace(/\d{3,}/g, "#") + (x.search.includes("archived") ? "?archived" : ""); } catch { return "?"; } };
  page.on("request", (q) => { if (!/talk\.parro\.com\/(assets|canvaskit|splash)|fonts|gstatic|googletag|google-analytics/.test(q.url())) vangst.verzoeken.push({ t: Date.now(), pad: kort(q.url()), soort: "verzoek" }); });
  page.on("requestfailed", (q) => vangst.verzoeken.push({ t: Date.now(), pad: kort(q.url()), soort: "mislukt: " + (q.failure()?.errorText || "?") }));
  vangst.diag = [];
  page.on("console", (m) => { const t = m.text(); if (t.startsWith("MEUSIE-DIAG ")) vangst.diag.push(t.slice(12)); });
  page.on("console", (m) => { if (m.type() === "error") vangst.verzoeken.push({ t: Date.now(), pad: "console", soort: m.text().replace(/https?:\/\/\S+/g, "[adres]").slice(0, 160) }); });
  page.on("pageerror", (e) => vangst.verzoeken.push({ t: Date.now(), pad: "fout", soort: String(e?.message || e).slice(0, 160) }));
  page.on("worker", (w) => vangst.verzoeken.push({ t: Date.now(), pad: "worker " + kort(w.url()), soort: "gestart" }));
  page.on("response", (x) => { if (x.status() >= 400) vangst.verzoeken.push({ t: Date.now(), pad: kort(x.url()), soort: "status " + x.status() }); });
  page.on("response", async (r) => {
    const u = r.url();
    if (!u.startsWith(API)) return;
    try {
      const url = new URL(u);
      vangst.push({ pad: url.pathname.replace("/rest/v2/", ""), query: url.search, json: await r.json(), t: Date.now() });
    } catch { /* geen JSON */ }
  });
  return vangst;
}

// Automatisch opnieuw inloggen, zoals je het zelf zou doen: Parro openen, Inloggen, e-mailadres en wachtwoord
// invullen op het inlogscherm van ParnasSys. Het wachtwoord gaat nergens anders heen en komt niet in het logboek.
export async function parroInloggen(ctx, email, wachtwoord) {
  const page = await ctx.newPage();
  const schoon = (t) => String(t || "").replace(/\S+@\S+/g, "[e-mail]").replace(/\s+/g, " ").trim().slice(0, 160);
  // waar staan we? (voor het logboek als het misgaat; zonder e-mailadressen)
  const waar = async () => {
    const u = new URL(page.url());
    const k = (await knoppen(page)).map((x) => x.tekst).slice(0, 8).join(", ");
    const tekst = await page.evaluate(() => document.body?.innerText || "").catch(() => "");
    return `pagina ${u.host}${u.pathname}${k ? ", knoppen: " + schoon(k) : ""}${tekst ? ", tekst: " + schoon(tekst) : ""}`;
  };
  // naar het formulier van ParnasSys; geeft "formulier", "binnen" of null
  const zoekFormulier = async (ms) => {
    let geklikt = 0;
    return wachtTot(async () => {
      if (page.url().includes("inloggen.parnassys.net")) {
        // het gewone formulier, of het scherm "Je sessie is verlopen – vul je wachtwoord opnieuw in"
        if (await page.locator("input[type=password]:visible").count().catch(() => 0)) return "formulier";
        // soms eerst alleen het e-mailadres
        const mail = page.locator("#signin-email:visible, input[type=email]:visible").first();
        if (await mail.count().catch(() => 0) && Date.now() - geklikt > 8000) {
          geklikt = Date.now();
          await mail.fill(email).catch(() => {});
          await mail.press("Enter").catch(() => {});
        }
        return null;
      }
      await semantiekAan(page);
      const k = await knoppen(page);
      if (k.some((x) => /^chats/i.test(x.tekst))) return "binnen";
      // "Inloggen", "Opnieuw inloggen", "Log in" ...
      const knop = k.find((x) => /inloggen|log ?in\b/i.test(x.tekst));
      if (knop && Date.now() - geklikt > 8000) { geklikt = Date.now(); await page.mouse.click(knop.x, knop.y); }
      return null;
    }, ms);
  };
  try {
    await page.goto("https://talk.parro.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
    let plek = await zoekFormulier(30000);
    if (!plek) {
      // Parro blijft hangen op een oude, verlopen inlog: de opgeslagen gegevens van Parro zelf wissen
      // (niet die van ParnasSys of Isy) en opnieuw beginnen, zoals een verse browser
      log(`Parro-inlog: geen inlogscherm (${await waar()}). Ik begin opnieuw met een schone Parro.`);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Storage.clearDataForOrigin", { origin: "https://talk.parro.com", storageTypes: "local_storage,indexeddb,cache_storage,service_workers,file_systems,storage_buckets" }).catch(() => {});
      await cdp.detach().catch(() => {});
      await page.goto("about:blank").catch(() => {});
      await page.goto("https://talk.parro.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
      plek = await zoekFormulier(45000);
    }
    if (plek === "binnen") return "al ingelogd";
    if (plek !== "formulier") {
      log(`Parro-inlog: nog steeds geen inlogscherm (${await waar()}).`);
      throw new Error("het inlogscherm van Parro kwam niet in beeld");
    }
    // e-mailadres alleen als dat veld er (zichtbaar en leeg) staat; bij "sessie verlopen" vraagt ParnasSys alleen het wachtwoord
    const mailVeld = page.locator("#signin-email:visible, input[name=emailadres]:visible").first();
    if (await mailVeld.count().catch(() => 0)) {
      const waarde = await mailVeld.inputValue().catch(() => "");
      if (!waarde && await mailVeld.isEditable().catch(() => false)) await mailVeld.fill(email).catch(() => {});
    }
    const wwVeld = page.locator("input[type=password]:visible").first();
    await wwVeld.fill(wachtwoord);
    // de knop is op ParnasSys een link (data-testid="inloggen") of een knop "Inloggen"/"Doorgaan"; anders Enter
    let knop = page.locator('[data-testid="inloggen"]:visible').first();
    if (!(await knop.count().catch(() => 0))) knop = page.locator("button:visible, a.btn:visible, input[type=submit]:visible").filter({ hasText: /inloggen|doorgaan|verder|ga verder|log in/i }).first();
    if (await knop.count().catch(() => 0)) await knop.click();
    else await wwVeld.press("Enter");
    const uitkomst = await wachtTot(async () => {
      const url = page.url();
      if (url.startsWith("https://talk.parro.com") && !url.includes("/login")) return "ok";
      if (!url.includes("inloggen.parnassys.net")) return null;
      const tekst = await page.evaluate(() => document.body?.innerText || "").catch(() => "");
      const formulier = await page.locator("input[type=password]:visible").count().catch(() => 0);
      if (formulier && /onjuist|ongeldig|niet correct|klopt niet|mislukt|geblokkeerd/i.test(tekst)) return "fout";
      if (!formulier && /verificatie|code|authenticator|tweestaps|twee-staps/i.test(tekst)) return "code";
      return null;
    }, 45000);
    if (uitkomst === "fout") throw new Error("ParnasSys accepteerde het e-mailadres of wachtwoord niet");
    if (uitkomst === "code") throw new Error("Parro vraagt om een extra code; dan kan automatisch inloggen niet");
    if (uitkomst !== "ok") { log(`Parro-inlog: na het inloggen ${await waar()}.`); throw new Error("na het inloggen kwam Parro niet terug"); }
    // Parro rondt het inloggen zelf af (op de Pi kan dat even duren): wachten tot het beginscherm er echt staat,
    // anders sluiten we de pagina voordat Parro de inlog heeft bewaard
    const binnen = await wachtTot(async () => {
      if (page.url().includes("inloggen.parnassys.net")) return null;
      await semantiekAan(page);
      const k = await knoppen(page);
      return k.some((x) => /^chats/i.test(x.tekst)) ? "ja" : null;
    }, 90000);
    if (!binnen) { log(`Parro-inlog: wachtwoord geaccepteerd, maar Parro kwam niet op het beginscherm (${await waar()}).`); throw new Error("Parro kwam na het inloggen niet op het beginscherm"); }
    await wacht(3000); // nog even, zodat Parro alles heeft weggeschreven
    return "ingelogd";
  } finally {
    await page.close().catch(() => {});
  }
}

async function wachtTot(fn, ms) {
  const eind = Date.now() + ms;
  while (Date.now() < eind) {
    const v = await fn();
    if (v) return v;
    await wacht(500);
  }
  return null;
}

const NIET_GROEP = /^(vorige schooljaren|absenties|privacy|markeer|parro nieuws|home|agenda|chats|instellingen|open accountoverzicht|zoeken)/i;
async function groepenOpScherm(page) {
  const alle = await knoppen(page);
  const grens = alle.find((k) => /^vorige schooljaren/i.test(k.tekst))?.top ?? Infinity;
  const uit = [];
  for (const k of alle) {
    const naam = k.tekst.split("\n")[0].trim();
    if (!naam || NIET_GROEP.test(naam) || k.top >= grens || !k.tekst.includes("\n")) continue;
    if (!uit.some((g) => g.naam === naam)) uit.push({ naam });
  }
  return uit;
}

// Voor het logboek op de Pi: welke gegevens kwamen er langs (alleen namen van velden, nooit de inhoud)
function logVorm(vangst) {
  const per = {};
  for (const v of vangst) {
    const pad = (v.pad + v.query).replace(/\d{3,}/g, "#").slice(0, 70);
    const it = items(v.json);
    per[pad] = `${it.length} stuks${it[0] && typeof it[0] === "object" ? ", velden: " + Object.keys(it[0]).slice(0, 14).join(" ") : ""}`;
  }
  log("Parro-gegevens gezien: " + Object.entries(per).map(([p, t]) => `${p} (${t})`).join("; "));
}

async function naarChats(page, vangst) {
  // het chatoverzicht is er als Parro het ophaalt, of als de rijen al op het scherm staan
  const opties = instellingen();
  const toegestaan = (t) => opties.parro_chats_toestaan.some((w) => String(t || "").toLowerCase().includes(w));
  const sinds = Date.now();
  for (let poging = 1; poging <= 3; poging++) {
    await wacht(1500); // eventuele schuifanimatie laten uitlopen
    await semantiekAan(page);
    const voor = vangst.length;
    if (!(await klikOpTekst(page, "Chats"))) continue;
    const kwam = await wachtTot(async () =>
      vangst.slice(voor).some((v) => v.pad === "chatroom" && !/archived=true/i.test(v.query)) ||
      (await chatRijen(page, toegestaan)).length > 0, poging === 3 ? 40000 : 15000);
    if (kwam) {
      await wacht(2500);
      await semantiekAan(page);
      return "ok";
    }
  }
  const k = (await knoppen(page)).map((x) => x.tekst.split("\n")[0]).filter((t) => t.length <= 20).slice(0, 15);
  const vz = vangst.verzoeken.filter((v) => v.t >= sinds).map((v) => `${v.pad} ${v.soort === "verzoek" ? "" : "(" + v.soort + ")"}`.trim());
  const opstart = vangst.verzoeken.filter((v) => v.t < sinds && (v.pad.startsWith("talk.parro.com") || v.soort !== "verzoek")).map((v) => `${v.pad}${v.soort === "verzoek" ? "" : " (" + v.soort + ")"}`);
  const dg = [...new Set(vangst.diag)];
  return `Chats: overzicht kwam niet binnen (knoppen op het scherm: ${k.join(", ") || "geen"}; verzoeken sinds klik: ${vz.slice(0, 25).join(", ") || "geen"}; bij het openen: ${opstart.slice(0, 20).join(", ") || "niets bijzonders"}; opslag: ${dg.slice(0, 25).join(" | ") || "geen meldingen"})`;
}

// de rijen in het chatoverzicht waarvan de naam mag (de naam staat in het label van de rij)
async function chatRijen(page, toegestaan) {
  const rijen = await page.evaluate(() => [...document.querySelectorAll("flt-semantics[role=button][aria-label]")].map((e) => {
    const r = e.getBoundingClientRect();
    return { titel: (e.getAttribute("aria-label") || "").split("\n")[0].trim(), x: r.left + Math.min(r.width / 3, 140), y: r.top + r.height / 2, top: r.top };
  })).catch(() => []);
  return rijen.filter((r) => r.titel && toegestaan(r.titel)).sort((a, b) => a.top - b.top);
}

const thuisKlaar = async (page) => {
  const k = await knoppen(page);
  return k.some((x) => /^chats/i.test(x.tekst)) && k.some((x) => /^vorige schooljaren|^absenties/i.test(x.tekst));
};

// Parro vers openen op het beginscherm. Eerst een lege pagina, zodat het echt opnieuw laadt.
async function naarHome(page, vangst, waar = "start") {
  const voor = vangst.length;
  const begin = Date.now();
  let viaParnassys = 0;
  await page.goto("about:blank").catch(() => {});
  await page.goto("https://talk.parro.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
  const uitkomst = await wachtTot(async () => {
    const url = page.url();
    // Parro stuurt de browser soms even langs ParnasSys om stilletjes opnieuw in te loggen.
    // Pas "uit" als daar echt een wachtwoordveld staat, of als hij er na 20 seconden nog is.
    if (url.includes("inloggen.parnassys.net")) {
      viaParnassys ||= Date.now();
      const wachtwoord = await page.locator('input[type="password"]').count().catch(() => 0);
      if (wachtwoord > 0 || Date.now() - viaParnassys > 20000) return "uit";
      return null;
    }
    if (url.includes("/login")) return "uit";
    if (vangst.slice(voor).some((v) => v.pad === "account/me")) return "ok";
    if (Date.now() - begin > 4000) {
      await semantiekAan(page);
      if (await thuisKlaar(page)) return "ok";
      const tekst = await page.evaluate(() => document.body?.innerText || "").catch(() => "");
      if (/Welkom bij Parro/i.test(tekst) && /Inloggen/i.test(tekst) && !/Chats/.test(tekst)) return "uit";
    }
    return null;
  }, 60000);
  if (uitkomst === "uit") throw new Uitgelogd("Parro is uitgelogd. Log opnieuw in via Home Assistant > Schoolpost.");
  if (uitkomst !== "ok") {
    const u = new URL(page.url());
    throw new Error(`Parro laadde niet goed (bij ${waar}, pagina ${u.host}${u.pathname}).`);
  }
  // wachten tot Parro het beginscherm echt heeft getekend (op een Pi kan dat even duren)
  await wachtTot(async () => { await semantiekAan(page); return thuisKlaar(page); }, 30000);
  await wacht(1500);
}

// Terug binnen Parro zelf (de knop "Terug"), zonder de pagina opnieuw te laden.
// Lukt dat niet, dan alsnog Parro opnieuw openen.
async function terug(page, vangst, klaar, opnieuw) {
  for (let i = 0; i < 3; i++) {
    if (await klaar()) return;
    await semantiekAan(page);
    if (!(await klikOpTekst(page, "Terug"))) break;
    if (await wachtTot(klaar, 8000)) { await wacht(1500); return; }
  }
  log("Terug met de knop lukte niet, ik open Parro opnieuw.");
  await opnieuw();
}

/**
 * Haalt nieuwe berichten op. `gezien(ref)` zegt of iets al eerder is doorgestuurd.
 * Geeft een lijst berichten terug in de vorm die de brievenbus van Meusie verwacht.
 */
// Nachtcontrole: alleen het beginscherm openen, zodat Parro ziet dat we er nog zijn.
// Er wordt niets gelezen, geen chat geopend en niets doorgestuurd.
export async function wakkerParro(ctx) {
  const page = await ctx.newPage();
  const vangst = vanger(page);
  try { await naarHome(page, vangst, "nachtcontrole"); } finally { await page.close().catch(() => {}); }
}

export async function rondeParro(ctx, opties, gezien, eersteKeer) {
  const page = await ctx.newPage();
  await page.addInitScript(DIAG);
  const vangst = vanger(page);
  const uit = [];
  const vers = (iso) => !iso || Date.now() - new Date(iso).getTime() < (eersteKeer ? 7 : 21) * 864e5;
  try {
    await naarHome(page, vangst, "start");
    const ik = vangst.find((v) => v.pad === "account/me")?.json || {};
    const mijnNaam = naamVan(ik) || naamVan(ik?.identity) || "";
    const isEigen = (p) => /guardian|ouder|parent|verzorger/i.test(String(p?.role || "")) || (mijnNaam && naamVan(p) === mijnNaam);

    // 1. Groepen: de knoppen onder "Groepen" op het beginscherm (naam op de eerste regel)
    const groepen = await groepenOpScherm(page);
    if (!groepen.length) {
      for (const v of vangst.filter((v) => v.pad === "group" && !v.query.includes("PREVIOUS"))) for (const g of items(v.json)) {
        const naam = g?.name ?? g?.title ?? g?.displayName ?? g?.naam;
        if (naam && !groepen.some((x) => x.naam === naam)) groepen.push({ naam });
      }
    }
    const verslag = [];
    for (const g of groepen.slice(0, 8)) {
      const voor = vangst.length;
      if (!(await klikOpTekst(page, g.naam))) { verslag.push(`${g.naam}: niet gevonden`); continue; }
      const kwam = await wachtTot(async () => vangst.slice(voor).some((v) => v.pad === "event" && v.query.includes("RAnnouncementEventPrimer")), 25000);
      await wacht(2000);
      verslag.push(`${g.naam}: ${kwam ? items(vangst.slice(voor).find((v) => v.pad === "event" && v.query.includes("RAnnouncementEventPrimer")).json).length + " berichten" : "geen berichten binnengekregen"}`);
      for (const v of vangst.slice(voor).filter((v) => v.pad === "event" && v.query.includes("RAnnouncementEventPrimer"))) {
        for (const b of items(v.json)) {
          if (b?.deleted || b?.draft || !vers(b?.createdAt)) continue;
          const ref = `parro:bericht:${idVan(b) ?? (b?.createdAt + ":" + b?.title)}`;
          if (gezien(ref)) continue;
          uit.push({
            app: "parro", id: ref, soort: "groepsbericht",
            title: `${g.naam}: ${schoon(b?.title) || "Bericht"}`.slice(0, 300),
            from: naamVan(b?.owner),
            text: `${tekstVan(b)}${(b?.attachments || []).length ? `\n\n(Met ${(b.attachments || []).length} bijlage(n), te zien in Parro.)` : ""}\n\nGeplaatst op ${new Date(b?.createdAt || Date.now()).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" })}.`,
          });
        }
      }
      await terug(page, vangst, () => thuisKlaar(page), () => naarHome(page, vangst, "na groep"));
    }

    // 2. Chats: het tabblad Chats openen en het overzicht lezen; alleen de chats die mogen (bijvoorbeeld de kindgesprekken met de juf)
    {
      const r = await naarChats(page, vangst);
      if (r !== "ok") verslag.push(r);
    }
    const toegestaan = (titel) => opties.parro_chats_toestaan.some((w) => String(titel || "").toLowerCase().includes(w));
    const chats = [];
    for (const v of vangst.filter((v) => v.pad === "chatroom" && !/archived=true/i.test(v.query))) {
      for (const c of items(v.json)) if (!c?.archived && !chats.some((x) => idVan(x) === idVan(c))) chats.push(c);
    }
    if (opties.parro_chats_openen) {
      // Volledig lezen: elke toegestane chat openen en alle nieuwe berichten doorgeven (markeert ze in Parro als gelezen).
      // In de lijst staan soms meerdere chats met dezelfde naam, dus we openen ze op volgorde en herkennen ze aan het nummer van de chat.
      const titelVan = Object.fromEntries(chats.map((c) => [String(idVan(c)), c.title]));
      const geopend = new Set();
      for (let i = 0; i < 8; i++) {
        const rijen = await chatRijen(page, toegestaan);
        if (i >= rijen.length) break;
        const voor = vangst.length;
        await page.mouse.click(rijen[i].x, rijen[i].y);
        const kwam = await wachtTot(async () => vangst.slice(voor).some((v) => /^chatroom\/[^/]+\/chatmessage$/.test(v.pad)), 20000);
        await wacht(2000);
        for (const v of vangst.slice(voor).filter((v) => /^chatroom\/[^/]+\/chatmessage$/.test(v.pad))) {
          const chatId = v.pad.split("/")[1];
          if (geopend.has(chatId)) continue;
          geopend.add(chatId);
          const titel = titelVan[chatId] || rijen[i].titel;
          if (!toegestaan(titel)) continue; // voor de zekerheid nog een keer
          for (const m of items(v.json)) {
            if (m?.deleted || !vers(m?.createdAt)) continue;
            if (isEigen(m?.identity)) continue; // ons eigen bericht
            const ref = `parro:chat:${idVan(m) ?? (chatId + ":" + m?.createdAt)}`;
            if (gezien(ref)) continue;
            const t = tekstVan(m) || (m?.attachment ? "(Stuurde een foto of bestand, te zien in Parro.)" : "");
            if (!t) continue;
            uit.push({ app: "parro", id: ref, soort: "chat", title: `Chat ${titel}`.slice(0, 300), from: naamVan(m?.identity),
              text: `${t}\n\nGestuurd op ${new Date(m?.createdAt || Date.now()).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" })}.` });
          }
        }
        if (!kwam) verslag.push(`Chat ${i + 1}: berichten kwamen niet binnen`);
        await terug(page, vangst, async () => (await chatRijen(page, toegestaan)).length > 0,
          async () => { await naarHome(page, vangst, "na chat"); await naarChats(page, vangst); });
      }
      verslag.push(`${geopend.size} chats geopend`);
    } else {
      for (const c of chats) {
        if (!toegestaan(c?.title)) continue;
        const lm = c?.lastMessage;
        if (!lm || lm.deleted || !vers(lm.createdAt)) continue;
        const wie = naamVan(lm.identity);
        if (isEigen(lm.identity)) continue; // ons eigen bericht
        const ref = `parro:chat:${idVan(c)}:${lm.createdAt}`;
        if (gezien(ref)) continue;
        const t = tekstVan(lm);
        const nieuw = Number(c?.unreadCount || 0);
        const tekst = [
          t ? `Laatste bericht van ${wie || "de school"}: ${t}` : `${wie || "De school"} stuurde een foto of bestand.`,
          nieuw > 1 ? `Er staan ${nieuw} ongelezen berichten in deze chat in Parro; lees ze daar.` : "",
        ].filter(Boolean).join("\n\n");
        uit.push({ app: "parro", id: ref, soort: "chat", title: `Chat ${c.title}`.slice(0, 300), from: wie, text: tekst });
      }
    }

    logVorm(vangst);
    log(`Parro-groepen: ${verslag.join("; ") || "geen groepen gevonden"}. Chats in het overzicht: ${chats.length}, waarvan toegestaan: ${chats.filter((c) => toegestaan(c?.title)).length}.`);
    return { berichten: uit, groepen: groepen.length, chats: chats.filter((c) => toegestaan(c?.title)).length };
  } finally {
    await page.close().catch(() => {});
  }
}
