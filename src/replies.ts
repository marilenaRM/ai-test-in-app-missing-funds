/**
 * Client replies are templates, not model output: a reviewer approves them as is and cannot edit them,
 * so they must never contain advice, opinions or promises the decision does not make.
 */

export type ReplyInput =
  | { kind: "add"; name: string; isin: string }
  | { kind: "map"; name: string; isin: string }
  | { kind: "reject_not_found"; isin: string }
  | { kind: "reject_liquidated"; name: string; date: string | null }
  | { kind: "reject_unsupported"; name: string; assetType: string }
  | { kind: "ask"; reason: string; path: string; detail: Record<string, unknown> }
  | { kind: "ask_which_fund" };

type Lang = "fr" | "en";

const MANUAL = {
  fr: "Vous pouvez le suivre en l'ajoutant comme actif manuel.",
  en: "You can track it by adding it as a manual asset.",
};

const ASSET = {
  fr: { structured_product: "un produit structuré", private_equity: "un fonds de capital-investissement" } as Record<string, string>,
  en: { structured_product: "a structured product", private_equity: "a private equity fund" } as Record<string, string>,
};

function formatDate(date: string, lang: Lang): string {
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? date
    : d.toLocaleDateString(lang === "fr" ? "fr-FR" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function body(r: ReplyInput, lang: Lang): string {
  const fr = lang === "fr";
  switch (r.kind) {
    case "add":
      return fr
        ? `${r.name} (ISIN ${r.isin}) est maintenant disponible dans Acme. Vous le trouverez en recherchant son nom ou son ISIN.`
        : `${r.name} (ISIN ${r.isin}) is now available in Acme. You can find it by searching for its name or ISIN.`;
    case "map":
      return fr
        ? `${r.name} est déjà disponible dans Acme. Vous le trouverez en recherchant son ISIN, ${r.isin}.`
        : `${r.name} is already available in Acme. You can find it by searching for its ISIN, ${r.isin}.`;
    case "reject_not_found":
      return fr
        ? `Nous ne trouvons pas l'ISIN ${r.isin} dans nos données de marché, nous ne pouvons donc pas l'ajouter. ${MANUAL.fr}`
        : `We cannot find the ISIN ${r.isin} in our market data, so we cannot add it. ${MANUAL.en}`;
    case "reject_liquidated":
      return fr
        ? `${r.name} a été liquidé${r.date ? ` le ${formatDate(r.date, lang)}` : ""}, nous ne pouvons donc pas l'ajouter. ${MANUAL.fr}`
        : `${r.name} was liquidated${r.date ? ` on ${formatDate(r.date, lang)}` : ""}, so we cannot add it. ${MANUAL.en}`;
    case "reject_unsupported": {
      const what = ASSET[lang][r.assetType] ?? (fr ? "un type d'actif" : "an asset type");
      return fr
        ? `${r.name} est ${what}, un type d'actif que Acme ne référence pas. ${MANUAL.fr}`
        : `${r.name} is ${what}, a type of asset Acme does not list. ${MANUAL.en}`;
    }
    case "ask_which_fund":
      return fr
        ? "Pouvez-vous nous redonner le nom du fonds concerné et son ISIN, tel qu'il figure sur votre relevé ?"
        : "Could you send us the name of the fund and its ISIN, as written on your statement?";
    case "ask":
      return askBody(r, lang);
  }
}

function askBody(r: Extract<ReplyInput, { kind: "ask" }>, lang: Lang): string {
  const fr = lang === "fr";
  const d = r.detail;
  if (r.path === "several_funds") {
    return fr
      ? "Votre message concerne plusieurs fonds. Pouvez-vous nous envoyer une demande par fonds, avec son ISIN si possible ?"
      : "Your message is about several funds. Could you send us one request per fund, with its ISIN if possible?";
  }
  if (r.reason === "invalid_isin") {
    return fr
      ? `L'ISIN « ${d.isin} » ne semble pas valide. Pouvez-vous vérifier l'ISIN inscrit sur votre relevé et nous le renvoyer ?`
      : `The ISIN "${d.isin}" does not seem valid. Could you check the ISIN on your statement and send it to us again?`;
  }
  if (r.reason === "conflicting_information") return conflictBody(d, lang);
  if (r.path === "name_ambiguous") {
    const funds = (d.funds as string[]).join(", ");
    return fr
      ? `Plusieurs fonds correspondent à « ${d.name} » : ${funds}. Lequel détenez-vous ? L'ISIN inscrit sur votre relevé nous permettra de l'identifier.`
      : `Several funds match "${d.name}": ${funds}. Which one do you hold? The ISIN on your statement will tell us.`;
  }
  if (r.path === "share_class_ambiguous") {
    const classes = (d.classes as string[]).join(", ");
    return fr
      ? `Nous connaissons ${d.name} dans ces parts : ${classes}. Laquelle détenez-vous ? L'ISIN inscrit sur votre relevé nous permettra de l'identifier.`
      : `We know ${d.name} in these share classes: ${classes}. Which one do you hold? The ISIN on your statement will tell us.`;
  }
  return fr
    ? `Nous ne retrouvons pas ${d.name ? `« ${d.name} »` : "ce fonds"} dans nos données. Pouvez-vous nous envoyer son ISIN, tel qu'il figure sur votre relevé ?`
    : `We cannot find ${d.name ? `"${d.name}"` : "this fund"} in our data. Could you send us its ISIN, as written on your statement?`;
}

/** Three different conflicts, three different sentences: telling the client what we actually found is the question. */
function conflictBody(d: Record<string, unknown>, lang: Lang): string {
  const fr = lang === "fr";
  const confirm = fr ? "Pouvez-vous nous confirmer l'ISIN inscrit sur votre relevé ?" : "Could you confirm the ISIN written on your statement?";
  if (d.isinUnknown)
    return fr
      ? `Nous ne trouvons pas l'ISIN ${d.isin} dans nos données de marché, alors que le nom indiqué dans votre message correspond à ${d.name}. ${confirm}`
      : `We cannot find the ISIN ${d.isin} in our market data, while the name in your message matches ${d.name}. ${confirm}`;
  if (d.statedClass)
    return fr
      ? `L'ISIN ${d.isin} correspond à ${d.isinName}, qui n'est pas la part indiquée dans votre message. ${confirm}`
      : `The ISIN ${d.isin} is ${d.isinName}, which is not the share class stated in your message. ${confirm}`;
  return fr
    ? `L'ISIN ${d.isin} correspond à ${d.isinName}, alors que le nom indiqué dans votre message désigne un autre fonds (${d.name}). ${confirm}`
    : `The ISIN ${d.isin} is ${d.isinName}, while the name in your message points to another fund (${d.name}). ${confirm}`;
}

export function clientReply(r: ReplyInput, lang: Lang, firstName: string): string {
  return lang === "fr" ? `Bonjour ${firstName},\n\n${body(r, lang)}\n\nL'équipe Acme` : `Hello ${firstName},\n\n${body(r, lang)}\n\nThe Acme team`;
}
