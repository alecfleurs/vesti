// "Ukratko": the most covered news stories of the last 24 h, with a short summary each.
// Computed at build time so the app and the (future) voice briefing use exactly the same list and text.

// First sentence or two of a lead, about `max` characters at most.
export function summarize(text, max = 220) {
  if (!text) return '';
  const t = String(text).replace(/\s+/g, ' ').trim();
  const parts = t.split(/(?<=[.!?…])\s+(?=[„"«A-ZČĆŠŽĐА-ЯЂЈЉЊЋЏ0-9])/);
  let out = '';
  for (const p of parts) {
    if (out && (out + ' ' + p).length > max) break;
    out = out ? out + ' ' + p : p;
    if (out.length > max * 0.6) break;
  }
  if (out.length > max + 40) out = out.slice(0, max).replace(/\s+\S*$/, '') + '…';
  return out;
}

/** Majority category of a cluster, ignoring 'Ostalo' (same rule as the app). */
export function clusterCategory(c, items) {
  const votes = {};
  for (const id of c.items) {
    const k = items.get(id)?.cat || 'Ostalo';
    if (k !== 'Ostalo') votes[k] = (votes[k] || 0) + (id === c.rep ? 1.5 : 1);
  }
  return Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Ostalo';
}

/**
 * @param clusters  [{ id, rep, items, sources, last }]
 * @param items     Map id -> item (title, lead, source, cat)
 * @param threadOf  Map clusterId -> threadId
 * @param hiddenCats Set of categories never included (entertainment, health, promo)
 */
export function buildBrief(clusters, items, threadOf, hiddenCats, opts = {}) {
  const size = opts.size ?? 20;
  const hours = opts.hours ?? 24;
  const now = opts.now ?? Date.now();

  // A developing story counts once (its newest step), scored over all its steps. Heat: each outlet counts by how
  // recently it last wrote about the story (time constant `tau` hours), extra same-outlet articles add a quarter.
  // Old coverage fades, so a big story from three days ago with one new article no longer outranks today's news.
  const tau = opts.heatTauHours ?? 16;
  const byThread = new Map();
  for (const c of clusters) {
    const th = threadOf.get(c.id);
    if (th) byThread.set(th, [...(byThread.get(th) || []), c]);
  }
  const hidden = new Set();
  const allItems = new Map();
  const firstOf = new Map();
  for (const steps of byThread.values()) {
    steps.sort((a, b) => a.last - b.last);
    allItems.set(steps.at(-1).id, steps.flatMap((s) => s.items));
    firstOf.set(steps.at(-1).id, Math.min(...steps.map((s) => s.first || s.last)));
    for (const s of steps.slice(0, -1)) hidden.add(s.id);
  }
  const heat = (ids) => {
    const best = new Map();
    let extra = 0;
    for (const id of ids) {
      const it = items.get(id);
      if (!it) continue;
      const w = Math.exp(-Math.max(0, now - Math.min(it.time || 0, now)) / 3600e3 / tau);
      const prev = best.get(it.source);
      if (prev === undefined) best.set(it.source, w);
      else {
        extra += 0.25 * Math.min(prev, w);
        best.set(it.source, Math.max(prev, w));
      }
    }
    return [...best.values()].reduce((a, b) => a + b, extra);
  };

  return clusters
    .filter((c) => !hidden.has(c.id) && now - c.last < hours * 3600e3)
    .filter((c) => !hiddenCats.has(clusterCategory(c, items)))
    .map((c) => {
      // Older stories give way to new ones: after a day the score halves roughly every 33 h.
      const first = firstOf.get(c.id) || c.first || c.last;
      const novelty = Math.exp(-Math.max(0, (now - first) / 3600e3 - 24) / 48);
      return { c, score: heat(allItems.get(c.id) || c.items) * novelty };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, size)
    .map(({ c }) => {
      let rep = items.get(c.rep);
      // Summarize today's article when the cluster's representative is much older than its latest report.
      if ((rep?.time || 0) < c.last - 12 * 3600e3) rep = c.items.map((id) => items.get(id)).filter(Boolean).sort((x, y) => (y.time || 0) - (x.time || 0))[0] || rep;
      const leads = c.items.map((id) => items.get(id)?.lead || '').filter(Boolean);
      const lead = rep?.lead && rep.lead.length > 60 ? rep.lead : leads.sort((a, b) => b.length - a.length)[0] || '';
      return { c: c.id, s: summarize(lead) };
    });
}
