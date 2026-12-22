// De browser die ingelogd blijft. Zonder "open houden" draait hij alleen tijdens een ronde of als je wilt inloggen,
// zodat hij op een Pi met weinig geheugen niet de hele dag ruimte inneemt. De inlog blijft bewaard in het profiel.
// Met "open houden" blijft er tussen de rondes één pagina openstaan (Parro), zoals de app op je telefoon,
// zodat die zijn inlog zelf kan vernieuwen.
import fs from "node:fs";
import { chromium } from "playwright";
import { PROFIEL, KOEKJES, log } from "./opslag.mjs";

// sessiecookies terugzetten die bij de vorige keer sluiten zijn bewaard
async function zetSessieTerug(c) {
  try {
    const nu = Date.now() / 1000;
    const lijst = (JSON.parse(fs.readFileSync(KOEKJES, "utf8")) || []).filter((k) => k && (k.expires === -1 || k.expires > nu));
    if (Array.isArray(lijst) && lijst.length) await c.addCookies(lijst);
    // voor het logboek: hoeveel sessiecookies per site (geen inhoud)
    const per = {};
    for (const k of Array.isArray(lijst) ? lijst : []) { const d = String(k.domain || "").replace(/^\./, "").split(".").slice(-2).join("."); per[d] = (per[d] || 0) + 1; }
    log(`Browser gestart, sessie teruggezet: ${Object.entries(per).map(([d, n]) => `${d} ${n}`).join(", ") || "niets"}.`);
  } catch { log("Browser gestart, geen bewaarde sessie gevonden."); }
}
// cookies van de scholen bewaren (alleen op de Pi, alleen leesbaar voor de add-on).
// Alle cookies, ook die met een einddatum: de browser schrijft die zelf niet altijd op tijd weg
// voordat de add-on herstart (bij een update), en dan was je bij Isy uitgelogd.
const SCHOLEN = /(^|\.)(parro\.com|parnassys\.net|isy-school\.nl)$/i;
async function bewaarSessie(c) {
  try {
    const sessie = (await c.cookies()).filter((k) => SCHOLEN.test(String(k.domain || "").replace(/^\./, "")));
    fs.writeFileSync(KOEKJES, JSON.stringify(sessie), { mode: 0o600 });
  } catch { /* browser was al dicht */ }
}

let ctx = null;
let gebruiker = null; // "ronde" of "inloggen"
let sluitTimer = null;
let wachtUrl = null;  // pagina die tussen de rondes open blijft (of null)
let wachtPage = null;

export const bezigMet = () => gebruiker;
export const openGehouden = () => !!(wachtPage && !wachtPage.isClosed());

async function start() {
  if (!ctx) {
    ctx = await chromium.launchPersistentContext(PROFIEL, {
      headless: true,
      channel: "chromium", // de volledige Chromium in plaats van de uitgeklede "headless shell"
      viewport: { width: 560, height: 900 },
      locale: "nl-NL",
      timezoneId: "Europe/Amsterdam",
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--no-first-run"],
    });
    ctx.on("close", () => { ctx = null; wachtPage = null; });
    await zetSessieTerug(ctx);
  }
  return ctx;
}

export async function open(wie) {
  if (gebruiker && gebruiker !== wie) throw new Error(`De browser is nu bezig (${gebruiker}). Probeer het zo opnieuw.`);
  gebruiker = wie;
  clearTimeout(sluitTimer);
  return start();
}

// de pagina die open blijft: (opnieuw) openen als hij er niet (meer) is
async function zorgWachtpost() {
  if (!wachtUrl || gebruiker) return;
  try {
    const c = await start();
    if (!wachtPage || wachtPage.isClosed()) {
      wachtPage = await c.newPage();
      await wachtPage.goto(wachtUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
    }
  } catch { /* lukt het niet, dan bij de volgende controle opnieuw */ }
}

// url: welke pagina open blijft; null zet het uit
export async function houdOpen(url) {
  wachtUrl = url || null;
  if (wachtUrl) return zorgWachtpost();
  if (wachtPage) { await wachtPage.close().catch(() => {}); wachtPage = null; }
  if (!gebruiker && ctx) await afsluiten();
}

// klaar met een ronde of het inlogscherm
export async function sluit() {
  clearTimeout(sluitTimer);
  gebruiker = null;
  if (wachtUrl && ctx) {
    // alleen de pagina's van de ronde dicht; de open pagina blijft staan
    await bewaarSessie(ctx);
    for (const p of ctx.pages()) if (p !== wachtPage) await p.close().catch(() => {});
    await zorgWachtpost();
    return;
  }
  await afsluiten();
}

// helemaal dicht (bij stoppen van de add-on, of als open houden uit staat)
export async function afsluiten() {
  clearTimeout(sluitTimer);
  gebruiker = null;
  const c = ctx;
  ctx = null;
  wachtPage = null;
  if (c) { await bewaarSessie(c); await c.close().catch(() => {}); }
}

// elk half uur: sessie bewaren (voor als de add-on herstart) en de open pagina terugzetten als hij weg is
setInterval(async () => {
  if (!wachtUrl || gebruiker) return;
  if (ctx) await bewaarSessie(ctx);
  await zorgWachtpost();
}, 30 * 60000);

// inlogscherm: na 15 minuten zonder activiteit vanzelf dicht
export function nogEven() {
  clearTimeout(sluitTimer);
  sluitTimer = setTimeout(() => { if (gebruiker === "inloggen") sluit(); }, 15 * 60000);
}

export const wacht = (ms) => new Promise((r) => setTimeout(r, ms));

// Flutter-apps (zoals Parro) tekenen op een canvas. Met de toegankelijkheidslaag aan
// zijn knoppen en teksten wel te vinden, net als voor een schermlezer.
export async function semantiekAan(page) {
  for (let i = 0; i < 3; i++) {
    const n = await page.evaluate(() => {
      const p = document.querySelector("flt-semantics-placeholder");
      if (p) p.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return document.querySelectorAll("flt-semantics").length;
    }).catch(() => 0);
    if (n > 5) return true;
    await wacht(1500);
  }
  return false;
}

// alle knoppen die Parro op het scherm zet, met hun zichtbare tekst
export async function knoppen(page) {
  return page.evaluate(() => [...document.querySelectorAll("flt-semantics[role=button]")].map((e) => {
    const r = e.getBoundingClientRect();
    return { tekst: (e.textContent || e.getAttribute("aria-label") || "").trim(), x: r.left + Math.min(r.width / 2, 160), y: r.top + r.height / 2, top: r.top };
  }).filter((k) => k.tekst)).catch(() => []);
}

// klik op de knop waarvan de tekst begint met `tekst` (een knop gaat voor een ander element)
export async function klikOpTekst(page, tekst) {
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();
  const doel = norm(tekst);
  let k = (await knoppen(page)).find((k) => norm(k.tekst).startsWith(doel));
  if (!k) {
    k = await page.evaluate((d) => {
      const n = (s) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();
      const e = [...document.querySelectorAll("flt-semantics")].filter((e) => n(e.getAttribute("aria-label") || e.textContent).startsWith(d))
        .sort((a, b) => (a.textContent || "").length - (b.textContent || "").length)[0];
      if (!e) return null;
      const r = e.getBoundingClientRect();
      return { x: r.left + Math.min(r.width / 2, 160), y: r.top + r.height / 2 };
    }, doel).catch(() => null);
  }
  if (!k) return false;
  await page.mouse.click(k.x, k.y);
  return true;
}
