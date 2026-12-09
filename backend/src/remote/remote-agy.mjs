// P455: 원격 기계 AGY 세션의 잠재우기·깨우기에 쓰는 원격 읽기. 모두 ssh 한 줄로 읽기만 한다(원격 파일을 쓰거나 지우지 않는다).
// - 대화 ID(P192와 같은 규칙): 원격 ~/.gemini/antigravity-cli/conversations/<ID>.db 가운데 since 뒤에 생긴(stat %W, 모르면 %Y) 것,
//   앞 4MB에 그 폴더의 작업 공간 주소(file:///<posix 경로>)가 든 것(바로 뒤가 /면 하위 폴더라 뺀다). 둘 이상이면 cache/last_conversations.json이 그 폴더의 마지막으로 적은 것, 없으면 since에 가장 가까운 것
// - 프로세스 표: ps 한 번(pid·ppid·지난 초·rss·이름). 판의 뒤 일 세기(sleep.mjs harnessWork)가 이 PC 표와 같은 꼴로 읽는다
const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`; // sh 작은따옴표
export const AGY_REMOTE_HOME = '.gemini/antigravity-cli'; // 홈 기준
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const AGY_ID_RE = ID_RE;
// k14: 원격 대화 기록의 마지막 모델을 읽을 줄. 스크립트(agy-model.mjs remoteAgyModelScript)는 stdin으로 넣는다. node: 원격 판 폴더의 node(절대 경로)
export function agyModelLine(node, id) {
  if (!ID_RE.test(String(id || ''))) throw new Error('bad conversation id');
  return `${q(node)} --no-warnings - "$HOME/${AGY_REMOTE_HOME}/conversations/${String(id).toLowerCase()}.db"`;
}
// grep -E 글자 하나하나를 글자로
export const ereEscape = (s) => String(s).replace(/[.[\]{}()*+?^$|\\]/g, '\\$&');
// 원격 폴더 → AGY가 대화 기록에 적는 작업 공간 주소(file:///home/u/x). 퍼센트 꼴(빈칸 등)도 함께 찾는다
export function agyRemoteUris(cwd) {
  const p = String(cwd || '').replace(/\/+$/, '') || '/';
  const u = `file://${p}`;
  return [...new Set([u, encodeURI(u)])];
}
// 원격에서 돌릴 줄. since는 ms. 출력: "C <ID> <birth초> <mtime초>" 줄들, "L", last_conversations.json 내용
export function agyLookupLine({ cwd, since = 0 }) {
  const pat = agyRemoteUris(cwd).map((u) => `${ereEscape(u)}([^/]|$)`).join('|');
  const s = Math.max(0, Math.floor((Number(since) || 0) / 1000) - 5);
  return [
    `H="$HOME/${AGY_REMOTE_HOME}"`, `P=${q(pat)}`, `S=${s}`,
    'if cd "$H/conversations" 2>/dev/null; then for f in *.db; do [ -f "$f" ] || continue; set -- $(stat -c "%W %Y" "$f" 2>/dev/null); b=${1:-0}; m=${2:-0}; t=$b; [ "$t" -gt 0 ] 2>/dev/null || t=$m; [ "$t" -ge "$S" ] 2>/dev/null || continue; head -c 4194304 "$f" | grep -a -q -i -E "$P" && echo "C ${f%.db} $b $m"; done; fi',
    'echo L', 'cat "$H/cache/last_conversations.json" 2>/dev/null', 'exit 0',
  ].join('\n');
}
// 출력 → { found: [{ id, at }], last: { 폴더: ID } }
export function parseAgyLookup(text) {
  const s = String(text || '');
  const i = s.search(/^L$/m);
  const head = i >= 0 ? s.slice(0, i) : s;
  const found = [];
  for (const l of head.split('\n')) {
    const m = /^C\s+(\S+)\s+(\d+)\s+(\d+)\s*$/.exec(l.trim());
    if (!m || !ID_RE.test(m[1])) continue;
    const b = Number(m[2]), mt = Number(m[3]);
    found.push({ id: m[1].toLowerCase(), at: (b > 0 ? b : mt) * 1000 });
  }
  let last = {};
  if (i >= 0) { try { const j = JSON.parse(s.slice(i + 1).trim() || '{}'); if (j && typeof j === 'object') last = j; } catch {} }
  return { found, last };
}
const normPosix = (p) => String(p || '').replace(/^file:\/\//, '').replace(/\/+$/, '') || '/';
// 고르기(순수 함수). exclude: 다른 판 세션이 가진 ID
export function pickAgyConversation({ found, last }, { cwd, since = 0, exclude = [] } = {}) {
  const ex = new Set(exclude.filter(Boolean).map((x) => String(x).toLowerCase()));
  const list = (found || []).filter((f) => !ex.has(f.id) && f.at >= since - 5000);
  if (!list.length) return null;
  let mine = null;
  for (const [k, v] of Object.entries(last || {})) if (normPosix(k) === normPosix(cwd) && typeof v === 'string') mine = v.toLowerCase();
  if (mine && list.some((f) => f.id === mine)) return mine;
  return [...list].sort((x, y) => Math.abs(x.at - since) - Math.abs(y.at - since))[0].id;
}

// 원격 프로세스 표. ps의 지난 초(etimes)로 생긴 때를 셈한다(원격 시계와 이 PC 시계가 달라도 지난 시간은 같다)
export const PS_LINE = 'LC_ALL=C ps -eo pid=,ppid=,etimes=,rss=,comm=';
// → Map(pid → { pid, ppid, name, created, ws }) | null(읽지 못함). ws는 바이트(이 PC 표와 같은 꼴)
export function parsePs(text, now = Date.now()) {
  const procs = new Map();
  for (const l of String(text || '').split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(l);
    if (!m) continue;
    const pid = Number(m[1]);
    procs.set(pid, { pid, ppid: Number(m[2]), name: m[5], created: now - Number(m[3]) * 1000, ws: Number(m[4]) * 1024 });
  }
  return procs.size ? procs : null;
}
