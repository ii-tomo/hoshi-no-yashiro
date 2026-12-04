// 映像（video/*.mp4）を、途中から取る要求（Range）にも応えて返す（2026-12-04）
// なぜ: Cloudflare Pages は Range に応えず、いつもまるごと（200）返す。
// iPhone の Safari は「最初の2バイトだけ」（206）が返らないと映像を再生しない。
// そのため iPhone では卵の映像が読めず、描いた卵で進んでいた（お友達「卵から誕生するシーン見れなかった」）。
export async function onRequest({ request, env }) {
  const head = request.method === 'HEAD';
  if (request.method !== 'GET' && !head) return env.ASSETS.fetch(request);
  const res = await env.ASSETS.fetch(head ? new Request(request, { method: 'GET' }) : request);   // HEAD も大きさを知るために中身を取る
  if (res.status !== 200) return res;   // 304・404 などはそのまま
  const range = request.headers.get('Range');
  const h = new Headers(res.headers);
  h.set('Accept-Ranges', 'bytes');
  if (!range && !head) return new Response(res.body, { status: 200, headers: h });

  const buf = await res.arrayBuffer();
  const size = buf.byteLength;
  const m = /^bytes=(\d*)-(\d*)$/.exec((range || '').trim());
  let start, end;
  if (m && m[1] !== '') {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  } else if (m && m[2] !== '') {           // bytes=-500（おしまいの500）
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {                                 // Range なしの HEAD と、読めない書き方（bytes=0-* など）は、まるごと返す
    h.set('Content-Length', String(size));
    return new Response(head ? null : buf, { status: 200, headers: h });
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  h.set('Content-Range', `bytes ${start}-${end}/${size}`);
  h.set('Content-Length', String(end - start + 1));
  return new Response(head ? null : buf.slice(start, end + 1), { status: 206, headers: h });
}
