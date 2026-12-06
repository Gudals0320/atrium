// k13: AGY(1.5.25 확인) 렌더러가 OSC 8 하이퍼링크 주소를 바이트 0x9C(8비트 C1 ST)에서 끊는 버그를 프레임에서 되잇는다.
// - 겪은 일: "프로젝트/…" 주소의 "로"(UTF-8 EB A1 9C)에서 9C가 주소 끝으로 읽혀, AGY가 "file:///…/프<EB A1>" + BEL로 링크를 열고
//   주소의 나머지("젝트/…/사용법.txt")를 그냥 글로 찍은 뒤 진짜 이름표("프로젝트/…")를 찍는다. 화면에는 앞 두 글자 빠진 경로와 경로가 붙어 두 번 보이고,
//   링크 주소는 깨져 열리지 않는다. 바이트가 이미 깨져 나오므로 어느 터미널에서나 같다(ConPTY·hc는 한글 OSC 8을 그대로 넘긴다).
// - 실제 바이트(개발용 판의 시험 AGY): 끊긴 글자의 남은 바이트(EB A1)는 AGY가 콘솔에 쓸 때 바이트마다 U+FFFD(EF BF BD)로 바뀌어
//   "file:///…/프" EF BF BD EF BF BD BEL "젝트/…/사용법.txt" ESC[34;4m "프로젝트/…/사용법.txt" … 로 온다. 잃은 글자("로")는 이름표에서 되찾는다.
// - 되잇기(좁게, 두 꼴):
//   (가) 주소가 U+FFFD k개로 끝나고 BEL 뒤 샌 글(다음 ESC까지) 다음에 SGR(ESC[…m)만 지나 이름표가 오며, 이름표가 샌 글로 끝나고
//        그 앞 글자 하나(m)의 UTF-8이 k+1(+샌 글 머리 U+FFFD 수)바이트이고 k번째 바이트가 9C일 때만, 주소 = 앞 + m + 샌 글로 고친다.
//   (나) 주소가 끝이 모자란 UTF-8(머리 바이트 + 이음 바이트 부족)로 끝나면 주소 = 앞 + 9C + 샌 글(온전한 UTF-8일 때만).
//   둘 다 샌 글이 비었거나 제어 글자가 있거나, 샌 글 바로 뒤가 링크 닫기(ESC ] 8 ;)면 고치지 않는다(이름표를 삼키지 않게).
// - 그 밖의 바이트(다른 OSC 8, 일반 출력)는 그대로다(고칠 것이 없으면 받은 Buffer를 그대로 돌려준다).
// - 판이 띄운 AGY에는 FORCE_HYPERLINK=0을 줘서(harness.mjs) 이 꼴이 아예 나오지 않는다. 이것은 셸 노드에서 친 agy, 그 전에 뜬 세션 몫이다.
//   hc가 다시 그린 첫 화면·기록은 OSC 8을 빼고 글만 주므로 여기서 고칠 수 없다.
const OPEN = Buffer.from('\x1b]8;');
const ESC = 0x1b, BEL = 0x07, ST8 = 0x9c;
const utf8 = new TextDecoder('utf-8', { fatal: true });
const FFFD = Buffer.from([0xef, 0xbf, 0xbd]);
const SGR = /^\x1b\[[0-9;:]*m/;

// buf[start, end) 끝이 모자란 UTF-8 글자면 true
export function endsTruncated(buf, start, end) {
  let i = end - 1, cont = 0;
  while (i >= start && cont < 3 && (buf[i] & 0xc0) === 0x80) { i--; cont++; }
  if (i < start) return false;
  const lead = buf[i];
  const need = lead >= 0xf0 && lead <= 0xf4 ? 3 : lead >= 0xe0 && lead <= 0xef ? 2 : lead >= 0xc2 && lead <= 0xdf ? 1 : 0;
  return need > 0 && cont < need;
}
const isValid = (b) => { try { utf8.decode(b); return true; } catch { return false; } };
const hasControl = (b) => { for (const x of b) if (x < 0x20 || x === 0x7f) return true; return false; };

// 고친 주소(Buffer) 또는 null. buf[s, e) = 주소, leak = BEL 뒤 샌 글, n = 샌 글 뒤 ESC 자리
function fixedUri(buf, s, e, leak, n) {
  if (hasControl(leak)) return null;
  let q = e, k = 0;
  while (q - 3 >= s && buf.subarray(q - 3, q).equals(FFFD)) { q -= 3; k++; }
  if (k > 0) { // (가) U+FFFD 꼴: 이름표에서 잃은 글자를 찾는다
    if (k > 3 || !isValid(leak)) return null;
    let j = n;
    for (let m; (m = SGR.exec(buf.subarray(j, j + 32).toString('latin1'))); ) j += m[0].length;
    if (j === n) return null; // 이름표 앞 SGR이 없으면 이름표 자리를 모른다
    const le = buf.indexOf(ESC, j);
    const label = Array.from(buf.subarray(j, le < 0 ? buf.length : le).toString('utf8'));
    let core = leak.toString('utf8'), r = 0;
    while (core.startsWith('\uFFFD')) { core = core.slice(1); r++; }
    const tail = Array.from(core);
    if (!tail.length || label.length <= tail.length || label.slice(-tail.length).join('') !== core) return null;
    const mb = Buffer.from(label[label.length - tail.length - 1], 'utf8');
    if (mb.length !== k + 1 + r || mb[k] !== ST8) return null;
    return Buffer.concat([buf.subarray(s, q), mb, Buffer.from(core, 'utf8')]);
  }
  if (!endsTruncated(buf, s, e)) return null; // (나) 끊긴 바이트가 그대로 온 꼴
  const uri = Buffer.concat([buf.subarray(s, e), Buffer.from([ST8]), leak]);
  return isValid(uri) ? uri : null;
}

// Buffer → Buffer(고칠 것이 없으면 같은 객체)
export function repairOsc8(buf) {
  if (!buf || !buf.length) return buf;
  let i = buf.indexOf(OPEN);
  if (i < 0) return buf;
  let out = null, from = 0;
  while (i >= 0) {
    const sep = buf.indexOf(0x3b, i + OPEN.length); // 인자 ; 주소
    if (sep < 0) break;
    let e = sep + 1;
    while (e < buf.length && buf[e] !== BEL && buf[e] !== ESC) e++;
    if (e >= buf.length) break;
    const n = buf[e] === BEL && e > sep + 1 ? buf.indexOf(ESC, e + 1) : -1;
    if (n > e + 1 && !buf.subarray(n, n + OPEN.length).equals(OPEN)) {
      const leak = buf.subarray(e + 1, n);
      const uri = fixedUri(buf, sep + 1, e, leak, n);
      if (uri) {
        (out ||= []).push(buf.subarray(from, sep + 1), uri, Buffer.from([BEL]));
        from = n;
        i = buf.indexOf(OPEN, n);
        continue;
      }
    }
    i = buf.indexOf(OPEN, e);
  }
  if (!out) return buf;
  out.push(buf.subarray(from));
  return Buffer.concat(out);
}
