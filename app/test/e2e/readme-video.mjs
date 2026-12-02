// P437 README 데모 영상: p273-readme-shots.mjs video가 부른다. 개발용 데모 판에서 20~30초 장면을 프레임 단위로 찍고
// ffmpeg로 움직이는 WebP(소리 없음, 반복)로 만든다. 사용자의 실제 판·대화·경로는 열지도 찍지도 않는다.
// 계정 글 막기(P431 규칙 readme-mask.mjs를 그대로 쓴다): 프레임마다 찍기 직전에 창 안 xterm의 계정 글을 덮고 다시 읽어 확인하고,
//   찍은 뒤에도 한 번 더 읽어 그사이 새로 뜬 계정 글(새 세션의 시작 배너 등)이 있으면 그 프레임을 버린다. 덮을 수 없는 글이 이어지면 녹화를 멈춘다.
//   창 글(DOM)에서도 요금제 이름·메일·사용자 홈 경로를 본다. 마지막에 완성 영상에서 프레임을 골고루 뽑아 다시 본다(check.json).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PLAN, MAIL, RATE, WELCOME, LIMIT, TZ, accountSpans, readTerms, eraseSpans } from './readme-mask.mjs';

// 창 글(DOM)에 있으면 안 되는 것: 요금제 이름, 메일(지어낸 example.com 빼고), 사용자 홈 경로
export const DOM_RULES = [
  [/\bClaude (?:Pro|Max|Ultra|Team|Enterprise)\b|\bAPI Usage Billing\b/g, 'plan'],
  [/[\w.+-]+@(?!example\.com\b)[\w-]+(?:\.[\w-]+)+/g, 'mail'],
  [/\b[A-Za-z]:[\\/]Users[\\/]/g, 'home'],
];
export function domLeaks(text, rules = DOM_RULES) {
  const out = [];
  for (const [re, why] of rules) { re.lastIndex = 0; for (let m; (m = re.exec(text)); ) out.push({ why, text: m[0].slice(0, 40) }); }
  return out;
}

// 페이지에 심는 막기 도구(window.__readmeGuard): mask()는 덮고 다시 읽어 남은 것, check()는 지금 남은 것을 돌려준다
export function guardSource() {
  return '(() => {\n' +
    'const PLAN = ' + PLAN + '; const MAIL = ' + MAIL + '; const RATE = ' + RATE + '; const WELCOME = ' + WELCOME + '; const LIMIT = ' + LIMIT + '; const TZ = ' + TZ + ';\n' +
    'const DOM_RULES = [' + DOM_RULES.map(([re, why]) => '[' + re + ', ' + JSON.stringify(why) + ']').join(', ') + '];\n' +
    'const accountSpans = ' + accountSpans.toString() + ';\n' +
    'const readTerms = ' + readTerms.toString() + ';\n' +
    'const eraseSpans = ' + eraseSpans.toString() + ';\n' +
    'const domLeaks = ' + domLeaks.toString() + ';\n' +
    'const left = () => readTerms().flatMap((t) => accountSpans(t.lines).map((s) => ({ id: t.id, row: s.row, why: s.why })));\n' +
    'const dom = () => domLeaks(document.body ? document.body.innerText : "", DOM_RULES);\n' +
    'window.__readmeGuard = {\n' +
    '  async mask() {\n' +
    '    const plan = readTerms().map((t) => ({ id: t.id, canMask: t.canMask, spans: accountSpans(t.lines) })).filter((t) => t.spans.length);\n' +
    '    const blocked = plan.filter((t) => !t.canMask).map((t) => t.id);\n' +
    '    const n = await eraseSpans(plan.filter((t) => t.canMask).map(({ id, spans }) => ({ id, spans })));\n' +
    '    return { masked: n, why: plan.flatMap((t) => t.spans.map((s) => s.why)), blocked, left: left(), dom: dom() };\n' +
    '  },\n' +
    '  check() { return { left: left(), dom: dom() }; },\n' +
    '};\n' +
    '})()';
}

// 프레임 기록 → 나갈 영상의 시간(초). 각 프레임은 찍은 때의 o(나갈 시간, ms)를 갖는다. 마지막 프레임은 hold초 머문다
export function frameDurations(frames, hold = 0.1) {
  return frames.map((f, i) => (i + 1 < frames.length ? Math.max(0.001, (frames[i + 1].o - f.o) / 1000) : hold));
}
// ffmpeg concat 목록(마지막 파일은 한 번 더 적어야 마지막 길이가 먹는다)
export function concatList(frames, hold = 0.1) {
  const d = frameDurations(frames, hold);
  const lines = ['ffconcat version 1.0'];
  frames.forEach((f, i) => { lines.push("file '" + f.file + "'", 'duration ' + d[i].toFixed(4)); });
  if (frames.length) lines.push("file '" + frames[frames.length - 1].file + "'");
  return lines.join('\n') + '\n';
}
// 움직이는 WebP로 바꾸는 ffmpeg 인자(소리 없음, 무한 반복)
export function encodeArgs({ list, out, width = 1280, fps = 12, quality = 70, level = 6 }) {
  return ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
    '-vf', 'fps=' + fps + ',scale=' + width + ':-2:flags=lanczos',
    '-an', '-c:v', 'libwebp_anim', '-lossless', '0', '-quality', String(quality), '-compression_level', String(level), '-loop', '0', out];
}
// 영상 길이 안에서 n장을 골고루(처음과 끝 포함)
export function sampleTimes(duration, n) {
  if (n <= 1) return [0];
  const end = Math.max(0, duration - 0.3); // 끝 프레임은 fps로 다시 짤 때 잘릴 수 있어 조금 앞에서
  return Array.from({ length: n }, (_, i) => +((end * i) / (n - 1)).toFixed(3));
}

// 녹화 고리: ctl.stop까지 프레임을 찍는다. ctl.rate는 실제 1초가 나갈 영상의 몇 초인지(빨리 감기는 1보다 작다).
// ctl.pause 동안은 찍지 않고 시간도 세지 않는다(세션을 띄우고 자리를 옮기는 사이처럼 보이지 않을 구간)
export async function captureLoop(page, dir, ctl, { log = () => {}, quality = 90 } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const frames = [];
  const stat = { checked: 0, masked: 0, discarded: 0, skipped: 0, why: {} };
  let i = 0, out = 0, last = Date.now(), stuck = 0;
  const t0 = last;
  while (!ctl.stop) {
    if (ctl.pause) { await new Promise((r) => setTimeout(r, 20)); last = Date.now(); continue; }
    const g = await page.evaluate(() => window.__readmeGuard.mask());
    stat.masked += g.masked;
    for (const w of g.why) stat.why[w] = (stat.why[w] || 0) + 1;
    if (g.blocked.length || g.left.length || g.dom.length) {
      stat.skipped++;
      if (++stuck > 40) throw new Error('계정 글을 덮지 못한다: ' + JSON.stringify({ blocked: g.blocked, left: g.left, dom: g.dom }).slice(0, 400));
      await new Promise((r) => setTimeout(r, 25));
      continue;
    }
    stuck = 0;
    const now = Date.now();
    out += (now - last) * (ctl.rate || 1);
    last = now;
    const file = 'f' + String(i).padStart(5, '0') + '.jpg';
    await page.screenshot({ path: path.join(dir, file), type: 'jpeg', quality });
    const c = await page.evaluate(() => window.__readmeGuard.check());
    stat.checked++;
    if (c.left.length || c.dom.length) { fs.rmSync(path.join(dir, file), { force: true }); stat.discarded++; continue; }
    frames.push({ file, t: now - t0, o: out, scene: ctl.scene || '' });
    i++;
  }
  log('프레임', frames.length, '점검', stat.checked, '덮음', stat.masked, '버림', stat.discarded, '건너뜀', stat.skipped);
  return { frames, stat };
}

// 완성 영상 점검: 영상에서 n장을 골고루 뽑아(ffmpeg) 2배로 키워 Windows 글자 인식(OCR)으로 읽고, 계정 글로 읽히는 것이 있으면 실패.
// 작은 터미널 글은 인식이 흐려(1→l, 0→o 등) 낱말을 느슨하게 맞춘다. 사람이 볼 접사 그림(sheet.png)도 만든다
export const OCR_RULES = [
  [/claude\s*(?:pro|max|ultra|team|enterprise)\b|usage\s*billing/, 'plan'],
  [/(?:weekly|session|daily|5-hour)\s*limit|of\s*your\s*(?:weekly|session|daily)|usage-credits|you.ve\s*used\s*\d/, 'limit'],
  [/\((?:asia|europe|america|africa|australia|pacific)\/[a-z_]+\)/, 'tz'],
  [/[a-z0-9._+-]+@(?!example\.com)[a-z0-9-]+\.(?:com|net|org|io|dev|kr|ai)\b/, 'mail'],
  [/\b[a-z]:\\\\?users\\\\?/, 'home'],
];
export const ocrNorm = (s) => String(s).toLowerCase().replace(/[|1!]/g, 'l').replace(/0/g, 'o').replace(/\s+/g, ' ');
export function ocrLeaks(text) {
  const n = ocrNorm(text);
  return OCR_RULES.filter(([re]) => re.test(n)).map(([, why]) => why);
}
const OCR_PS = [
  "$ErrorActionPreference = 'Stop'",
  'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
  '$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]',
  '$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]',
  '$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]',
  '$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]',
  "$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]",
  'function Await($op, [Type]$t) { $m = $asTask.MakeGenericMethod($t); $task = $m.Invoke($null, @($op)); $task.Wait(); $task.Result }',
  "$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('en-US'))",
  'if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }',
  'foreach ($f in $args) {',
  '  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($f)) ([Windows.Storage.StorageFile])',
  '  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])',
  '  $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])',
  '  $bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])',
  '  $res = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])',
  '  Write-Output ("=== " + $f)',
  '  foreach ($l in $res.Lines) { Write-Output $l.Text }',
  '  $stream.Dispose()',
  '}',
  '',
].join('\r\n');

// video: 영상 파일, duration: 초, dir: 점검 폴더 → { samples, ocr: 'windows'|'none', leaks: [{ file, why }] }
export function checkSamples(video, duration, dir, { n = 24, log = () => {} } = {}) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const files = [];
  for (const [i, t] of sampleTimes(duration, n).entries()) {
    const f = path.join(dir, 's' + String(i).padStart(2, '0') + '.png');
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', video, '-vf', "select='gte(t\\," + t + ")',scale=iw*2:-1:flags=lanczos", '-frames:v', '1', f], { stdio: 'ignore' });
    if (fs.existsSync(f)) files.push({ file: f, t });
  }
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', video, '-vf', 'fps=' + (12 / duration).toFixed(5) + ',scale=640:-1,tile=3x4', '-frames:v', '1', path.join(dir, 'sheet.png')], { stdio: 'ignore' });
  const res = { samples: files.length, times: files.map((x) => x.t), ocr: 'none', leaks: [] };
  if (files.length < n) throw new Error('점검 프레임을 다 뽑지 못했다 ' + files.length + '/' + n);
  if (process.platform !== 'win32') return res;
  const ps = path.join(dir, 'ocr.ps1');
  fs.writeFileSync(ps, OCR_PS);
  const out = execFileSync('powershell.exe', ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps, ...files.map((x) => x.file)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 300000 });
  res.ocr = 'windows';
  const parts = out.split(/^=== /m).filter((p) => p.trim());
  res.read = parts.length;
  for (const p of parts) {
    const nl = p.indexOf('\n');
    const f = path.basename(p.slice(0, nl).trim());
    for (const why of ocrLeaks(p.slice(nl + 1))) res.leaks.push({ file: f, why });
  }
  if (res.read !== files.length) throw new Error('글자 인식이 모든 점검 프레임을 읽지 못했다 ' + res.read + '/' + files.length);
  log('완성 영상 점검', res.samples + '장', 'OCR', res.ocr, '걸림', res.leaks.length);
  return res;
}

export function ffmpegPath() {
  try { execFileSync('ffmpeg', ['-hide_banner', '-version'], { stdio: 'ignore' }); return 'ffmpeg'; } catch { return null; }
}
