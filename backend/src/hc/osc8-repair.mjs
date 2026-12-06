// k13: AGY(1.5.25 확인) 렌더러가 OSC 8 하이퍼링크 주소를 바이트 0x9C(8비트 C1 ST)에서 끊는 버그를 프레임에서 되잇는다.
// - 겪은 일: "프로젝트/…" 주소의 "로"(UTF-8 EB A1 9C)에서 9C가 주소 끝으로 읽혀, AGY가 "file:///…/프<EB A1>" + BEL로 링크를 열고
//   주소의 나머지("젝트/…/사용법.txt")를 그냥 글로 찍은 뒤 진짜 이름표("프로젝트/…")를 찍는다. 화면에는 앞 두 글자 빠진 경로와 경로가 붙어 두 번 보이고,
//   링크 주소는 깨져 열리지 않는다. 바이트가 이미 깨져 나오므로 어느 터미널에서나 같다(ConPTY·hc는 한글 OSC 8을 그대로 넘긴다).
// - 되잇기(좁게): ESC ] 8 ; 인자 ; 주소 BEL에서 주소가 끝이 모자란 UTF-8 글자(머리 바이트 + 이음 바이트 부족)로 끝나고,
//   BEL 뒤 다음 ESC까지의 글(샌 나머지)을 9C와 함께 주소에 붙였을 때 온전한 UTF-8이면, 주소 = 앞 + 9C + 샌 글로 고치고 BEL로 닫는다.
//   샌 글 뒤 ESC가 링크 닫기(ESC ] 8 ;)면 이름표까지 삼키게 되므로 고치지 않는다. 샌 글에 제어 글자가 있어도 고치지 않는다.
// - 그 밖의 바이트(다른 OSC 8, 일반 출력)는 그대로다(고칠 것이 없으면 받은 Buffer를 그대로 돌려준다).
// - 판이 띄운 AGY에는 FORCE_HYPERLINK=0을 줘서(harness.mjs) 이 꼴이 아예 나오지 않는다. 이것은 셸 노드에서 친 agy, 그 전에 뜬 세션 몫이다.
//   hc가 다시 그린 첫 화면·기록은 OSC 8을 빼고 글만 주므로 여기서 고칠 수 없다.
const OPEN = Buffer.from('\x1b]8;');
const ESC = 0x1b, BEL = 0x07, ST8 = 0x9c;
const utf8 = new TextDecoder('utf-8', { fatal: true });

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
    if (buf[e] === BEL && e > sep + 1 && endsTruncated(buf, sep + 1, e)) {
      const n = buf.indexOf(ESC, e + 1);
      const isClose = n >= 0 && buf.subarray(n, n + OPEN.length).equals(OPEN);
      if (n > e + 1 && !isClose) {
        const leak = buf.subarray(e + 1, n);
        if (!hasControl(leak) && isValid(Buffer.concat([buf.subarray(sep + 1, e), Buffer.from([ST8]), leak]))) {
          (out ||= []).push(buf.subarray(from, e), Buffer.from([ST8]), leak, Buffer.from([BEL]));
          from = n;
          i = buf.indexOf(OPEN, n);
          continue;
        }
      }
    }
    i = buf.indexOf(OPEN, e);
  }
  if (!out) return buf;
  out.push(buf.subarray(from));
  return Buffer.concat(out);
}
