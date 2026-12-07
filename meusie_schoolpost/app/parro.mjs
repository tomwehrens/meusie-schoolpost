// Parro: lees de groepsberichten en het chatoverzicht, zoals de Parro-website ze zelf ophaalt.
// De browser doet wat jij ook zou doen: Parro openen, een groep aantikken, terug. Meusie kijkt mee
// naar wat de website binnenkrijgt en geeft alleen nieuwe berichten door.
import { semantiekAan, klikOpTekst, wacht } from "./browser.mjs";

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

function vanger(page) {
  const vangst = [];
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

async function wachtTot(fn, ms) {
  const eind = Date.now() + ms;
  while (Date.now() < eind) {
    const v = await fn();
    if (v) return v;
    await wacht(500);
  }
  return null;
}

async function naarHome(page, vangst) {
  const voor = vangst.length;
  await page.goto("https://talk.parro.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
  const uitkomst = await wachtTot(async () => {
    if (page.url().includes("inloggen.parnassys.net")) return "uit";
    if (vangst.slice(voor).some((v) => v.pad === "account/me")) return "ok";
    const tekst = await page.evaluate(() => document.body?.innerText || "").catch(() => "");
    if (/Welkom bij Parro/i.test(tekst) && /Inloggen/i.test(tekst)) return "uit";
    return null;
  }, 60000);
  if (uitkomst !== "ok") throw new Uitgelogd("Parro is uitgelogd. Log opnieuw in via Home Assistant > Schoolpost.");
  await wacht(3000);
  await semantiekAan(page);
  await wacht(1000);
}

/**
 * Haalt nieuwe berichten op. `gezien(ref)` zegt of iets al eerder is doorgestuurd.
 * Geeft een lijst berichten terug in de vorm die de brievenbus van Meusie verwacht.
 */
export async function rondeParro(ctx, opties, gezien, eersteKeer) {
  const page = await ctx.newPage();
  const vangst = vanger(page);
  const uit = [];
  const vers = (iso) => !iso || Date.now() - new Date(iso).getTime() < (eersteKeer ? 7 : 21) * 864e5;
  try {
    await naarHome(page, vangst);
    const ik = vangst.find((v) => v.pad === "account/me")?.json || {};
    const mijnNaam = naamVan(ik) || naamVan(ik?.identity) || "";
    const isEigen = (p) => /guardian|ouder|parent|verzorger/i.test(String(p?.role || "")) || (mijnNaam && naamVan(p) === mijnNaam);

    // 1. Groepen: elke groep even openen (net als in de app) en de berichten lezen
    const groepen = [];
    for (const v of vangst.filter((v) => v.pad === "group")) for (const g of items(v.json)) {
      const naam = g?.name ?? g?.title ?? g?.displayName;
      if (naam && !groepen.some((x) => x.naam === naam)) groepen.push({ naam, id: idVan(g) });
    }
    for (const g of groepen.slice(0, 8)) {
      const voor = vangst.length;
      if (!(await klikOpTekst(page, g.naam))) continue;
      await wachtTot(async () => vangst.slice(voor).some((v) => v.pad === "event" && v.query.includes("RAnnouncementEventPrimer")), 20000);
      await wacht(1500);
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
      await naarHome(page, vangst);
    }

    // 2. Chats: alleen het overzicht, en alleen de chats die mogen (bijvoorbeeld de kindgesprekken met de juf)
    const toegestaan = (titel) => opties.parro_chats_toestaan.some((w) => String(titel || "").toLowerCase().includes(w));
    const chats = [];
    for (const v of vangst.filter((v) => v.pad === "chatroom" && !v.query.includes("archived"))) {
      for (const c of items(v.json)) if (!chats.some((x) => idVan(x) === idVan(c))) chats.push(c);
    }
    for (const c of chats) {
      if (!toegestaan(c?.title)) continue;
      const lm = c?.lastMessage;
      if (!lm || lm.deleted || !vers(lm.createdAt)) continue;
      const wie = naamVan(lm.identity);
      if (isEigen(lm.identity)) continue; // ons eigen bericht
      if (opties.parro_chats_openen) {
        // volledig lezen: chat openen en alle nieuwe berichten doorgeven (markeert ze in Parro als gelezen)
        const voor = vangst.length;
        if (await klikOpTekst(page, c.title)) {
          await wachtTot(async () => vangst.slice(voor).some((v) => /^chatroom\/[^/]+\/chatmessage$/.test(v.pad)), 20000);
          await wacht(1500);
          for (const v of vangst.slice(voor).filter((v) => /^chatroom\/[^/]+\/chatmessage$/.test(v.pad))) {
            for (const m of items(v.json)) {
              if (m?.deleted || !vers(m?.createdAt)) continue;
              if (isEigen(m?.identity)) continue;
              const ref = `parro:chat:${idVan(m) ?? (idVan(c) + ":" + m?.createdAt)}`;
              if (gezien(ref)) continue;
              const t = tekstVan(m) || (m?.attachment ? "(Stuurde een foto of bestand, te zien in Parro.)" : "");
              if (!t) continue;
              uit.push({ app: "parro", id: ref, soort: "chat", title: `Chat ${c.title}`.slice(0, 300), from: naamVan(m?.identity), text: t });
            }
          }
          await naarHome(page, vangst);
        }
        continue;
      }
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

    return { berichten: uit, groepen: groepen.length, chats: chats.filter((c) => toegestaan(c?.title)).length };
  } finally {
    await page.close().catch(() => {});
  }
}
