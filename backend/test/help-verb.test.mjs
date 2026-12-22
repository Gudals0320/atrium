// atrium help: 목록은 짧게, 동사 하나는 그 동사만, 전문은 --all(전에는 한 동사를 물어도 모든 동사의 사용법 약 25KB가 나왔다).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { VERB_NAMES, contractJson, helpList, shortHelp, verbHelp, verbsOf } from '../src/cli-contract.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atrium-child.mjs');
const run = (args, lang = 'ko') => { const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ATRIUM|MTASK)_/.test(k))), ATRIUM_LANG: lang }; const r = spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const listed = (text) => text.split('\n').map((l) => /^ {2}atrium (\S+) /.exec(l)).filter(Boolean).map((m) => m[1]);

test('목록: 두 언어 모두 동사마다 한 줄, 하나와 전부를 보는 법, 전문보다 훨씬 짧다', () => {
  for (const lang of ['ko', 'en']) {
    const h = helpList(null, lang);
    assert.deepEqual(listed(h), VERB_NAMES, lang);
    assert.ok(!/undefined|verb\./.test(h), lang + ': 모든 동사에 한 줄 설명이 있다');
    assert.match(h, /atrium help <(명령|command)>/); assert.match(h, /atrium help --all/); assert.match(h, /atrium help --json/);
    assert.ok(Buffer.byteLength(h) * 4 < Buffer.byteLength(shortHelp(null, lang)), lang);
  }
});

test('동사 하나: help <동사>와 <동사> --help가 같은 글이고 그 동사만. 모든 동사가 된다', () => {
  for (const lang of ['ko', 'en']) for (const v of verbsOf(lang)) assert.equal(verbHelp(v.name, null, lang), `  atrium ${[v.name, ...v.args].join(' ')}\n      ${v.does}`);
  for (const v of ['prompt', 'land', 'heavy', 'child']) {
    const a = run(['help', v], 'en'), b = run([v, '--help'], 'en');
    assert.equal(a.code, 0, a.err); assert.equal(a.out, b.out, v); assert.equal(a.out, verbHelp(v, null, 'en') + '\n');
  }
});

test('전문(--all)·계약(--json)·plan 사용법은 그대로. 모르는 동사는 목록(종료 코드 2)', () => {
  assert.equal(run(['help', '--all']).out, shortHelp() + '\n');
  assert.deepEqual(JSON.parse(run(['help', '--json']).out), JSON.parse(JSON.stringify(contractJson(null, 'ko'))));
  assert.equal(run(['help', 'plan']).out, run(['plan', '--help']).out); assert.match(run(['help', 'plan']).out, /atrium plan new/);
  for (const args of [['help', 'nope'], ['nope', '--help']]) { const r = run(args); assert.equal(r.code, 2); assert.match(r.out, /없는 명령이다: nope/); assert.deepEqual(listed(r.out), VERB_NAMES); }
  assert.equal(run([]).out, helpList() + '\n'); assert.equal(run(['help']).out, helpList() + '\n');
});

test('자체 오케스트레이션 세션: 목록과 한 동사 모두 허용 동사만', () => {
  const perm = { orchestrates: true, scope: 'sub', allowed: ['help', 'prompt', 'done'] };
  assert.deepEqual(listed(helpList(perm)), ['prompt', 'done']);
  assert.equal(verbHelp('child', perm), null); assert.ok(verbHelp('done', perm));
});
