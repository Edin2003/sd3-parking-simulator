// ŠD3 parking simulator – skupna lestvica (Cloudflare Pages, D1 vezava "DB")
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const cleanName = (n) =>
  String(n || '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, 16);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/top' && request.method === 'GET') {
      if (!env.DB) return json({ error: 'no db' }, 503);
      const lv = await env.DB.prepare(
        `SELECT lvl, name, time, stars, g FROM (
           SELECT lvl, name, MIN(time) AS time, MAX(stars) AS stars, MAX(g) AS g,
                  ROW_NUMBER() OVER (PARTITION BY lvl ORDER BY MIN(time)) AS rn
           FROM scores WHERE lvl >= 0 AND time IS NOT NULL GROUP BY lvl, name
         ) WHERE rn <= 10 ORDER BY lvl, time`
      ).all();
      const dr = await env.DB.prepare(
        `SELECT name, MAX(pts) AS pts, MAX(g) AS g FROM scores WHERE lvl = -1
         GROUP BY name ORDER BY pts DESC LIMIT 10`
      ).all();
      const levels = {};
      for (const r of lv.results || []) (levels[r.lvl] ||= []).push(r);
      return json({ levels, drift: dr.results || [] });
    }

    if (url.pathname === '/api/score' && request.method === 'POST') {
      if (!env.DB) return json({ error: 'no db' }, 503);
      let b;
      try {
        b = await request.json();
      } catch {
        return json({ error: 'bad json' }, 400);
      }
      const name = cleanName(b.name);
      const lvl = Number.isInteger(b.lvl) ? b.lvl : NaN;
      const g = b.g === 'm' || b.g === 'f' ? b.g : null;
      if (!name || !(lvl >= -1 && lvl <= 40)) return json({ error: 'invalid' }, 400);
      if (lvl === -1) {
        const pts = Math.round(Number(b.pts));
        if (!(pts > 0 && pts < 5_000_000)) return json({ error: 'invalid pts' }, 400);
        await env.DB.prepare('INSERT INTO scores (lvl, name, pts, g, ts) VALUES (?, ?, ?, ?, ?)')
          .bind(-1, name, pts, g, Date.now()).run();
      } else {
        const time = Number(b.time);
        const stars = Math.round(Number(b.stars));
        if (!(time >= 1 && time <= 900) || !(stars >= 1 && stars <= 3)) return json({ error: 'invalid time' }, 400);
        await env.DB.prepare('INSERT INTO scores (lvl, name, time, stars, g, ts) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(lvl, name, Math.round(time * 100) / 100, stars, g, Date.now()).run();
      }
      return json({ ok: true });
    }

    if (url.pathname.startsWith('/api/')) return json({ error: 'not found' }, 404);
    return env.ASSETS.fetch(request);
  },
};
