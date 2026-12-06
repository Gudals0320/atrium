// P450: 저장소 대응 칸 도우미(링크 줄 읽기, 목록 바꾸기), 노드 칩의 원격 워크트리 브랜치, 두 사전의 같은 열쇠
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLinks, linksText, localRootOk, remotePathOk, nextRepos, machineBadge } from '../src/renderer/lib/machines.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

test('P450 링크 줄: "경로 -> 원격 경로"만, 워크트리 밖·Windows 경로·같은 경로는 못 읽은 줄로', () => {
  const r = parseLinks('data -> /mnt/desk/r/data\n\n models → ~/models \n../x -> /a\ny -> C:\\x\ndata -> /dup\nnoarrow');
  assert.deepEqual(r.links, [{ path: 'data', target: '/mnt/desk/r/data' }, { path: 'models', target: '~/models' }]);
  assert.deepEqual(r.bad, ['../x -> /a', 'y -> C:\\x', 'data -> /dup', 'noarrow']);
  assert.equal(linksText(r.links), 'data -> /mnt/desk/r/data\nmodels -> ~/models');
  assert.equal(localRootOk('C:/w/r'), true); assert.equal(localRootOk('w/r'), false); assert.equal(localRootOk('C:/w/../r'), false);
  assert.equal(remotePathOk('~/a'), true); assert.equal(remotePathOk("~/a'b"), false); assert.equal(remotePathOk('a/b'), false);
});

test('P450 목록 바꾸기: 같은 저장소(대소문자·슬래시 무시)는 갈음, drop은 뺀다', () => {
  const list = [{ local: 'C:/w/a', clone: '', links: [] }, { local: 'C:/w/b', clone: '', links: [] }];
  assert.deepEqual(nextRepos(list, { local: 'c:\\w\\a\\', clone: '~/x.git', links: [] }).map((r) => [r.local, r.clone]), [['C:/w/b', ''], ['c:\\w\\a\\', '~/x.git']]);
  assert.deepEqual(nextRepos(list, { local: 'C:/W/B' }, { drop: true }).map((r) => r.local), ['C:/w/a']);
});

test('P450 노드 칩: 원격 워크트리 하위면 브랜치를, 아니면 P447 그대로', () => {
  assert.deepEqual(machineBadge({ machine: { name: 'box-1', state: 'connected', cwd: 'box-1:~/r-wt/w', branch: 'worktree-w' } }), { name: 'box-1', cwd: 'box-1:~/r-wt/w', down: false, state: 'connected', branch: 'worktree-w' });
  assert.equal('branch' in machineBadge({ machine: { name: 'box-1', state: 'connected', cwd: 'box-1:~/p' } }), false);
});

test('P450 두 사전에 같은 열쇠', () => {
  assert.deepEqual(Object.keys(en.p450).sort(), Object.keys(ko.p450).sort());
  for (const k of Object.keys(en.p450)) assert.ok(String(ko.p450[k]).trim(), k);
});
