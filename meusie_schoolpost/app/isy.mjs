// Isy (school van Suus): nieuws met bijlagen, chats en oudergesprekken.
// De browser doet wat jij ook zou doen: Isy openen, het nieuws aantikken, de chats openen.
// Bijlagen (pdf en plaatjes) haalt hij op met dezelfde ingelogde browser. Alleen nieuwe dingen gaan naar Meusie.
import crypto from "node:crypto";
import { wacht } from "./browser.mjs";
import { log } from "./opslag.mjs";
import { Uitgelogd, schoon } from "./parro.mjs";

const SOORTEN = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
const MAX_BESTAND = 8 * 1024 * 1024; // per bijlage
const MAX_SAMEN = 14 * 1024 * 1024; // per nieuwsbericht
const tijdNL = (d) => new Date(d).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

// "4-12-2026 - Door ..." -> Date
function datumUit(tekst) {
  const m = String(tekst || "").match(/(\d{1,2})-(\d{1,2})-(\d{4})/);
  return m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], 12)) : null;
}

async function openPagina(page, basis, pad) {
  await page.goto(basis + pad, { waitUntil: "domcontentloaded", timeout: 60000 });
  const url = page.url();
  const wachtwoord = await page.locator('input[type="password"]').count().catch(() => 0);
  if (/\/login\b/.test(url) || wachtwoord > 0) throw new Uitgelogd("Isy is uitgelogd. Log opnieuw in via Home Assistant > Schoolpost.");
}

/* ---------- nieuws ---------- */
async function nieuws(page, basis, gezien, vers, uit, verslag) {
  await openPagina(page, basis, "/nieuws");
  const lijst = await page.$$eval("a.newspreview-link", (as) => as.map((a) => ({
    id: (a.getAttribute("href") || "").match(/\/nieuws\/(\d+)/)?.[1] || "",
    meta: [...a.querySelectorAll("small")].map((s) => s.textContent.trim()).find((t) => /\d{1,2}-\d{1,2}-\d{4}/.test(t)) || "",
  })).filter((x) => x.id));
  let nieuw = 0;
  const overslaan = [];
  for (const item of lijst.slice(0, 20)) {
    const ref = `isy:nieuws:${item.id}`;
    if (gezien(ref)) continue;
    const datum = datumUit(item.meta);
    if (!vers(datum)) { overslaan.push(ref); continue; }
    await openPagina(page, basis, `/nieuws/${item.id}`);
    const d = await page.evaluate(() => {
      const blok = document.querySelector(".message .post-title")?.closest(".message") || document;
      const tekst = (el) => (el ? el.innerText || el.textContent || "" : "").trim();
      return {
        titel: tekst(blok.querySelector(".post-title")),
        meta: tekst(blok.querySelector("small.float-xs-right")),
        inhoud: tekst(blok.querySelector(".news-content")),
        groepen: [...blok.querySelectorAll("small")].map(tekst).find((t) => /^Groepen:/i.test(t)) || "",
        bijlagen: [...blok.querySelectorAll("a.news-attachment")].map((a) => {
          const m = (a.getAttribute("onclick") || "").match(/handleAttachment\('([^']+)',\s*'([^']*)'\)/);
          return m ? { pad: m[1], naam: m[2] } : null;
        }).filter(Boolean),
      };
    });
    // bijlagen ophalen met dezelfde ingelogde browser
    const bestanden = [], niet = [];
    let samen = 0;
    for (const b of d.bijlagen.slice(0, 8)) {
      const ext = (b.naam.split(".").pop() || "").toLowerCase();
      const type = SOORTEN[ext];
      if (!type || !b.pad.startsWith("/nieuws/attachment/")) { niet.push(`${b.naam} (dit soort bestand kan Meusie niet lezen)`); continue; }
      try {
        // in de pagina zelf, zoals de knop in Isy het bestand ook ophaalt
        const r = await page.evaluate(async ({ pad, max }) => {
          const x = await fetch(pad, { credentials: "include" });
          if (!x.ok) return { status: x.status };
          const b = new Uint8Array(await x.arrayBuffer());
          if (b.length > max) return { teGroot: true, grootte: b.length };
          let t = "";
          for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
          return { data: btoa(t), grootte: b.length };
        }, { pad: b.pad, max: MAX_BESTAND });
        if (r.status) { niet.push(`${b.naam} (ophalen lukte niet: ${r.status})`); continue; }
        if (r.teGroot || samen + r.grootte > MAX_SAMEN || bestanden.length >= 6) { niet.push(`${b.naam} (te groot om mee te sturen)`); continue; }
        samen += r.grootte;
        bestanden.push({ naam: b.naam.slice(0, 120), type, data: r.data });
      } catch (e) { niet.push(`${b.naam} (ophalen lukte niet)`); }
      await wacht(300);
    }
    const tekst = [
      d.inhoud,
      d.groepen,
      d.bijlagen.length ? `Bijlagen: ${d.bijlagen.map((b) => b.naam).join(", ")}.` : "",
      niet.length ? `Niet meegestuurd, alleen te zien in Isy: ${niet.join("; ")}.` : "",
      `Geplaatst: ${d.meta || item.meta}.`,
    ].filter(Boolean).join("\n\n");
    uit.push({ app: "isy", id: ref, soort: "nieuws", title: `Isy nieuws: ${d.titel || "Bericht"}`.slice(0, 300), from: (d.meta.split(/Door/i)[1] || "Isy").trim().slice(0, 120), text: tekst, bijlagen: bestanden });
    nieuw++;
    await wacht(500);
  }
  verslag.push(`nieuws: ${lijst.length} op de pagina, ${nieuw} nieuw`);
  return overslaan;
}

/* ---------- chats ---------- */
async function chats(page, basis, gezien, vers, uit, verslag) {
  const vangst = [];
  const vang = async (r) => {
    if (!r.url().includes("/api/v1/chat/index") && !r.url().includes("/api/v1/chat/messages/")) return;
    try { vangst.push(await r.json()); } catch { /* geen JSON */ }
  };
  page.on("response", vang);
  try {
    await openPagina(page, basis, "/chat");
    const eerst = Date.now();
    while (!vangst.length && Date.now() - eerst < 20000) await wacht(500);
    await wacht(1500);
    const ikNaam = (await page.locator(".user-info .username").first().textContent().catch(() => "") || "").trim();
    // elke chat in de lijst één keer aantikken, zodat Isy de berichten laat zien (net als wanneer jij hem opent)
    const n = await page.locator("li.chatinfo").count().catch(() => 0);
    for (let i = 0; i < Math.min(n, 10); i++) {
      const voor = vangst.length;
      await page.locator("li.chatinfo").nth(i).click({ timeout: 10000 }).catch(() => {});
      const t0 = Date.now();
      while (vangst.length === voor && Date.now() - t0 < 10000) await wacht(400);
      await wacht(1200);
    }
    // alle berichten uit wat Isy terugstuurde, per chat
    const perChat = new Map();
    for (const j of vangst) {
      for (const c of Array.isArray(j?.message) ? j.message : []) {
        const leden = new Map((c.ChatMembers || []).map((m) => [m.ChatMemberID, m.User?.Name || ""]));
        const naar = perChat.get(c.ChatID) || { onderwerp: c.Subject || "Chat", berichten: new Map() };
        for (const m of [...(c.ChatMessages || []), ...(c.UnreadMessages || []), c.LastMessage].filter(Boolean)) {
          if (!m.ChatMessageID) continue;
          naar.berichten.set(m.ChatMessageID, { ...m, naam: m.Sender?.User?.Name || leden.get(m.SenderMemberID) || "" });
        }
        perChat.set(c.ChatID, naar);
      }
    }
    let nieuw = 0;
    for (const [chatId, c] of perChat) {
      const lijst = [...c.berichten.values()]
        .filter((m) => vers(m.SentTS) && !gezien(`isy:chat:${m.ChatMessageID}`) && !(ikNaam && m.naam === ikNaam))
        .sort((a, b) => new Date(a.SentTS) - new Date(b.SentTS));
      if (!lijst.length) continue;
      const regels = lijst.map((m) => {
        const t = schoon(m.Content) || ((m.Images || []).length ? "(stuurde een foto, te zien in Isy)" : "(stuurde een bestand of spraakbericht, te zien in Isy)");
        return `${m.naam || "Iemand"} (${tijdNL(m.SentTS)}): ${t}`;
      });
      uit.push({ app: "isy", id: `isy:chat:${lijst[lijst.length - 1].ChatMessageID}`, extraGezien: lijst.map((m) => `isy:chat:${m.ChatMessageID}`), soort: "chat",
        title: `Isy chat: ${c.onderwerp}`.slice(0, 300), from: lijst[lijst.length - 1].naam || "Isy", text: regels.join("\n\n").slice(0, 5800) });
      nieuw += lijst.length;
      void chatId;
    }
    verslag.push(`chats: ${perChat.size} bekeken, ${nieuw} nieuwe berichten`);
  } finally {
    page.off("response", vang);
  }
}

/* ---------- oudergesprekken ---------- */
async function oudergesprekken(page, basis, gezien, uit, verslag) {
  await openPagina(page, basis, "/oudergesprekken");
  const d = await page.evaluate(() => {
    const posts = [...document.querySelectorAll(".site-main .post")];
    const alleenMelding = posts.every((p) => !(p.innerText || "").trim() || (p.querySelector(".alert") && (p.innerText || "").trim() === (p.querySelector(".alert").innerText || "").trim()));
    return { tekst: posts.map((p) => (p.innerText || "").replace(/×/g, "").trim()).filter(Boolean).join("\n\n"), alleenMelding };
  });
  // niets gepland (alleen de melding van Isy): niets doorsturen
  if (!d.tekst || d.alleenMelding) { verslag.push("oudergesprekken: niets gepland"); return; }
  const hash = crypto.createHash("sha256").update(d.tekst).digest("hex").slice(0, 16);
  const ref = `isy:oudergesprekken:${hash}`;
  if (gezien(ref)) { verslag.push("oudergesprekken: niets veranderd"); return; }
  uit.push({ app: "isy", id: ref, soort: "oudergesprek", title: "Isy oudergesprekken", from: "Isy", text: `Dit staat nu bij Oudergesprekken in Isy:\n\n${d.tekst}`.slice(0, 5800) });
  verslag.push("oudergesprekken: iets nieuws of veranderd");
}

/**
 * Haalt nieuwe dingen uit Isy. `gezien(ref)` zegt of iets al eerder is doorgestuurd.
 * Geeft { berichten, overslaan } terug: berichten gaan naar de brievenbus, overslaan wordt alleen als gezien bewaard.
 */
// Nachtcontrole: alleen een pagina openen, zodat Isy ziet dat we er nog zijn. Er wordt niets aangetikt of gelezen.
export async function wakkerIsy(ctx, opties) {
  const basis = opties.isy_adres;
  if (!/^https:\/\/[a-z0-9-]+\.isy-school\.nl$/i.test(basis)) return;
  const page = await ctx.newPage();
  try { await openPagina(page, basis, "/nieuws"); } finally { await page.close().catch(() => {}); }
}

export async function rondeIsy(ctx, opties, gezien, eersteKeer) {
  const basis = opties.isy_adres;
  if (!/^https:\/\/[a-z0-9-]+\.isy-school\.nl$/i.test(basis)) throw new Error("Vul bij de instellingen het adres van Isy in, bijvoorbeeld https://bsdeschatgraver.isy-school.nl");
  const page = await ctx.newPage();
  const uit = [], verslag = [];
  const vers = (d) => !d || Date.now() - new Date(d).getTime() < (eersteKeer ? 7 : 30) * 864e5;
  try {
    const overslaan = await nieuws(page, basis, gezien, vers, uit, verslag);
    try { await chats(page, basis, gezien, vers, uit, verslag); } catch (e) { if (e instanceof Uitgelogd) throw e; verslag.push(`chats: ${e.message}`); }
    try { await oudergesprekken(page, basis, gezien, uit, verslag); } catch (e) { if (e instanceof Uitgelogd) throw e; verslag.push(`oudergesprekken: ${e.message}`); }
    log(`Isy: ${verslag.join("; ")}.`);
    return { berichten: uit, overslaan, verslag };
  } finally {
    await page.close().catch(() => {});
  }
}
