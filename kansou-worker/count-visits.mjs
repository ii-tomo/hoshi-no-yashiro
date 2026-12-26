// 来てくれた人の数を、日ごとに数える（アプリを開いた日に、一台から一度だけ届く記録）
// 使い方: このフォルダ（kansou-worker）で  node count-visits.mjs
//         直近の日数だけ見るなら          node count-visits.mjs 14
// 中身は KV の key list（metadata つき）だけで数える。一件ずつ読みには行かない
import { execSync } from 'node:child_process';

const NAMESPACE = 'd850e18e4a3545078b4a0d1120f58cb8';
const days = Number(process.argv[2]) || 0;

// 環境変数の CLOUDFLARE_API_TOKEN は Pages を読むだけのトークンで、KV は読めない（2026-10-20 実測・権限エラー）。
// wrangler 自身のログインなら読めるので、呼ぶときだけ外す
const env = { ...process.env };
delete env.CLOUDFLARE_API_TOKEN;
const out = execSync(
  `npx wrangler kv key list --namespace-id ${NAMESPACE} --remote --prefix visit:`,
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'], env },
);
const keys = JSON.parse(out.slice(out.indexOf('[')));

const MOTO = { line: 'LINE', x: 'X', threads: 'Threads', instagram: 'インスタ', facebook: 'Facebook', note: 'note', substack: 'Substack', youtube: 'YouTube', kensaku: '検索', hoka: 'ほかのサイト' };
const byDay = new Map();
for (const k of keys) {
  const m = k.metadata || {};
  const day = m.day || k.name.split(':')[1];
  const d = byDay.get(day) || { all: 0, first: 0, shugoshin: 0, hatsumoude: 0, moto: {} };
  d.all++;
  if (m.first) d.first++;
  if (m.via === 'shugoshin') d.shugoshin++;
  if (m.via === 'hatsumoude') d.hatsumoude++;
  if (MOTO[m.moto]) { const c = d.moto[m.moto] ||= { all: 0, first: 0 }; c.all++; if (m.first) c.first++; }
  byDay.set(day, d);
}

let rows = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]));
if (days) rows = rows.slice(-days);
console.log('日付         来た人  うち新しく  また来た  守護神の入口  初詣の入口');
for (const [day, d] of rows) {
  const cols = [d.all, d.first, d.all - d.first, d.shugoshin, d.hatsumoude];
  console.log(day + '  ' + cols.map((n, i) => String(n).padStart([6, 10, 8, 12, 10][i])).join(''));
}
const total = rows.reduce((s, [, d]) => s + d.first, 0);
console.log('\n新しく来た人の合計（この表の範囲）: ' + total);

// どこから来たか（LINE・X など、サイトの種類だけ。2026-12-26 より前の分と、じかに開いた人は入らない）
const kara = {};
for (const [, d] of rows) for (const [k, c] of Object.entries(d.moto)) { const s = kara[k] ||= { all: 0, first: 0 }; s.all += c.all; s.first += c.first; }
const jun = Object.entries(kara).sort((a, b) => b[1].all - a[1].all);
console.log('\nどこから来たか: ' + (jun.length ? jun.map(([k, c]) => MOTO[k] + ' ' + c.all + '人（うち新しく ' + c.first + '）').join('　') : 'まだ記録がありません'));
for (const [day, d] of rows) if (Object.keys(d.moto).length) console.log('  ' + day + '  ' + Object.entries(d.moto).sort((a, b) => b[1].all - a[1].all).map(([k, c]) => MOTO[k] + ' ' + c.all).join('　'));
