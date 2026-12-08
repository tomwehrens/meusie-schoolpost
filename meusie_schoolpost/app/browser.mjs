// De browser die ingelogd blijft. Hij draait alleen tijdens een ronde of als je wilt inloggen,
// zodat hij op een Pi met weinig geheugen niet de hele dag ruimte inneemt. De inlog blijft bewaard in het profiel.
import fs from "node:fs";
import { chromium } from "playwright";
import { PROFIEL, KOEKJES } from "./opslag.mjs";

// sessiecookies terugzetten die bij de vorige keer sluiten zijn bewaard
async function zetSessieTerug(c) {
  try {
    const lijst = JSON.parse(fs.readFileSync(KOEKJES, "utf8"));
    if (Array.isArray(lijst) && lijst.length) await c.addCookies(lijst);
  } catch { /* nog niets bewaard */ }
}
// sessiecookies bewaren (alleen op de Pi, alleen leesbaar voor de add-on)
async function bewaarSessie(c) {
  try {
    const sessie = (await c.cookies()).filter((k) => k.expires === -1);
    fs.writeFileSync(KOEKJES, JSON.stringify(sessie), { mode: 0o600 });
  } catch { /* browser was al dicht */ }
}

let ctx = null;
let gebruiker = null; // "ronde" of "inloggen"
let sluitTimer = null;

export const bezigMet = () => gebruiker;

export async function open(wie) {
  if (gebruiker && gebruiker !== wie) throw new Error(`De browser is nu bezig (${gebruiker}). Probeer het zo opnieuw.`);
  gebruiker = wie;
  clearTimeout(sluitTimer);
  if (!ctx) {
    ctx = await chromium.launchPersistentContext(PROFIEL, {
      headless: true,
      channel: "chromium", // de volledige Chromium in plaats van de uitgeklede "headless shell"
      viewport: { width: 560, height: 900 },
      locale: "nl-NL",
      timezoneId: "Europe/Amsterdam",
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--no-first-run"],
    });
    ctx.on("close", () => { ctx = null; });
    await zetSessieTerug(ctx);
  }
  return ctx;
}

export async function sluit() {
  clearTimeout(sluitTimer);
  gebruiker = null;
  const c = ctx;
  ctx = null;
  if (c) { await bewaarSessie(c); await c.close().catch(() => {}); }
}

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
