// 원격 웹·휴대폰 전달 문서 바로 보기(lib/doc-viewer.js + 사전) 단위 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import { docKindOf, docExtOf, docBaseName, webFileUrl, openDocViewer, closeDocViewer, getDocViewer, subscribeDocViewer } from '../src/renderer/lib/doc-viewer.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

test('doc-viewer: 확장자별 보기 종류(markdown·text·image·tab·null)와 URL 생성', () => {
  assert.equal(docKindOf('C:\\repo\\report.md'), 'markdown');
  assert.equal(docKindOf('/a/b/README.MARKDOWN'), 'markdown');
  assert.equal(docKindOf('C:\\repo\\out.txt'), 'text');
  assert.equal(docKindOf('C:\\repo\\data.json'), 'text');
  assert.equal(docKindOf('C:\\repo\\fig.png'), 'image');
  assert.equal(docKindOf('C:\\repo\\diagram.svg'), 'image');
  assert.equal(docKindOf('C:\\repo\\paper.pdf'), 'tab');
  assert.equal(docKindOf('C:\\repo\\preview.html'), 'tab');
  assert.equal(docKindOf('C:\\repo\\run.exe'), null);
  assert.equal(docKindOf('C:\\repo\\index.js'), null);
  assert.equal(docExtOf('C:\\repo\\.env'), '');
  assert.equal(docBaseName('C:\\repo\\docs\\요약.md'), '요약.md');
  assert.equal(webFileUrl('C:/a b/요약.pdf'), '/web/file?path=C%3A%2Fa%20b%2F%EC%9A%94%EC%95%BD.pdf');
  assert.equal(webFileUrl('C:/a/b.md', { download: true }), '/web/file?path=C%3A%2Fa%2Fb.md&download=1');
});

test('doc-viewer: 열기·닫기·구독 상태 전이와 두 사전(ko·en) 문구', () => {
  closeDocViewer();
  let calls = 0;
  const off = subscribeDocViewer(() => { calls++; });
  assert.equal(getDocViewer(), null);
  openDocViewer('C:/repo/a.md');
  assert.equal(getDocViewer(), 'C:/repo/a.md');
  assert.equal(calls, 1);
  closeDocViewer();
  assert.equal(getDocViewer(), null);
  assert.equal(calls, 2);
  off();
  for (const dict of [ko, en]) {
    assert.ok(dict.docViewer && dict.docViewer.newTab && dict.docViewer.download && dict.docViewer.close && dict.docViewer.loading && dict.docViewer.failed);
  }
});
