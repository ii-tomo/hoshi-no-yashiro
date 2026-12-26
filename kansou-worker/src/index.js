// 星の社 感想帳 — 送信を受けてKVにしまうだけの、ちいさな社務所
// 読み出しAPIは持たない（感想を見るのは wrangler kv 経由と、届いたときの Discord の知らせだけ。漏れる口を作らない）
const ALLOWED = [
  'https://hoshi-no-yashiro.pages.dev',
  'https://hounou-omamori.hoshi-no-yashiro.pages.dev',   // 試し用（奉納の御守・2026-12-26）。試しで届いた感想は消す
  'http://localhost:8936',
  'http://127.0.0.1:8936',
];

// 来たサイトの種類（アプリの MOTO とそろえる）。空は、じかに開いた人
const MOTO = ['line', 'x', 'threads', 'instagram', 'facebook', 'note', 'substack', 'youtube', 'kensaku', 'hoka'];

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') {
      return new Response('hoshi-no-yashiro kansou api', { status: 200, headers: cors });
    }
    let data;
    try { data = await request.json(); } catch {
      return new Response('bad json', { status: 400, headers: cors });
    }
    if (data.hp) {
      // honeypot: botには静かに「ok」を返して何もしない
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
    }
    const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
    const num = (v, max) => Math.max(0, Math.min(Math.floor(Number(v) || 0), max));

    // 龍神様に会った記録。数を知るためだけのもので、名前も本文も受け取らない
    if (data.kind === 'ryujin') {
      const r = {
        at: new Date().toISOString(),
        how: data.how === 'certain' ? 'certain' : 'omikuji',  // 歩みが満ちて / おみくじで
        steps: num(data.steps, 9999),    // 八柱そろってから何度目のお参りだったか
        born: num(data.born, 99999),     // その人がこれまでに生んだ星の数
        streak: num(data.streak, 9999),  // 連続で通った日数
      };
      await env.KANSOU.put('ryujin:' + r.at + ':' + Math.random().toString(36).slice(2, 8), JSON.stringify(r));
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
    }

    // 来てくれた人の数。アプリを開いた日に、一台から一度だけ届く。名前も中身も、端末を見分ける番号も受け取らない。
    // 中身は metadata にも入れておく（key list だけで日ごとに数えられる。数えかたは count-visits.mjs）
    if (data.kind === 'visit') {
      const r = {
        day: /^\d{4}-\d{2}-\d{2}$/.test(data.day) ? data.day : new Date().toISOString().slice(0, 10),  // 端末の日付
        first: data.first === true,                                        // この端末ではじめて開いた
        via: ['shugoshin', 'hatsumoude'].includes(data.via) ? data.via : '', // どの入口から来たか
        moto: MOTO.includes(data.moto) ? data.moto : '',                   // どのサイトから来たか（種類の名だけ。アドレスは受け取らない）
      };
      await env.KANSOU.put('visit:' + r.day + ':' + Math.random().toString(36).slice(2, 10), '1', { metadata: r });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
    }

    const rec = {
      name: clip(data.name, 40),          // ペンネーム（任意）
      device: clip(data.device, 20),      // iPhone / Android / その他・PC
      moved: clip(data.moved, 20),        // うごいた / ときどき変 / うごかなかった
      favorite: clip(data.favorite, 20),  // 好きだった遊び
      trouble: clip(data.trouble, 1000),  // わかりにくかったところ（任意）
      comment: clip(data.comment, 1000),  // ひとこと感想（任意）
      negai: clip(data.negai, 1000),      // ねがい・こうなったらいいな（任意・2026-12-26〜）
      emaId: /^[a-z0-9]{6,16}$/.test(String(data.emaId || '')) ? data.emaId : '',  // 絵馬の目印（名前ではない・採用したら kanai.json に書く）
      consent: clip(data.consent, 30),    // 紹介の同意
      at: new Date().toISOString(),
      ua: clip(request.headers.get('User-Agent'), 200),
    };
    const key = 'kansou:' + rec.at + ':' + Math.random().toString(36).slice(2, 8);
    await env.KANSOU.put(key, JSON.stringify(rec));
    // 届いたら Discord（#さとるん-レポート）へ知らせる（2026-12-26 本人「Discordに届くようにして」）。
    // 送るのは、さとるん秘書の /alert から（同じ workers.dev どうしなのでサービスバインディング）。失敗しても感想はしまってある
    if (env.SATORUN && env.SATORUN_TOKEN) ctx.waitUntil(shirase(env, rec).catch(() => {}));
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
  },
};

// Discord への知らせの文。書いてある欄だけ、大きく読みやすい順に並べる（端末のくわしい名前は送らない）
async function shirase(env, r) {
  const gyo = [];
  const kaku = (mi, v) => { if (v) gyo.push(mi + '：' + v); };
  kaku('お名前', (r.name || '（なし）') + (r.consent ? '（紹介：' + r.consent + '）' : ''));
  kaku('ねがい', r.negai);
  kaku('ひとこと', r.comment);
  kaku('わかりにくかったところ', r.trouble);
  kaku('好きだった遊び', r.favorite);
  kaku('ちゃんと動きましたか', r.moved);
  kaku('つかった端末', r.device);
  if (r.emaId) gyo.push('（絵馬の目印 ' + r.emaId + '）');
  const res = await env.SATORUN.fetch('https://satorun-secretary.banb358.workers.dev/alert', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + env.SATORUN_TOKEN,
      'content-type': 'application/json',
      'user-agent': 'hoshi-kansou/1.0',
    },
    body: JSON.stringify({ title: '星の社・感想が届きました', text: gyo.join('\n') }),
  });
  if (!res.ok) console.log('shirase', res.status);
}
