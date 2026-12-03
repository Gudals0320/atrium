// P444: 설정 › 키. 판의 키 보관함(값은 이 PC에서 DPAPI로 암호화해 둔다).
//   목록은 이름·상태(보관함에 있음 | 판 환경 변수에서 읽음 | 없음)·쓰는 곳(판 기능·런처)·바꾼 날만 보인다. 값은 창으로 다시 오지 않는다.
//   넣기는 비밀번호 칸으로 keys.set에 한 번 보내고 곧바로 칸을 비운다. 넣기·지우기는 이 PC의 창만(휴대폰·웹은 읽기만).
import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { toast } from './store.js';
import { useT, errText, fmtDateTime } from './lib/i18n.js';
import { isWeb } from './web.js';
import { keyState, validKeyName } from './lib/vault-keys.js';

export function KeysTab() {
  const t = useT();
  const [view, setView] = useState(null);
  const [name, setName] = useState('');
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(null); // 지우기 두 번 누름(이름)
  const valRef = useRef(null);
  const load = () => api.call('keys.list', {}).then(setView).catch((e) => toast(t('p444.failed', { error: errText(e) }), 'error'));
  useEffect(() => {
    load();
    const off = api.on('keys.changed', () => load());
    return () => { if (typeof off === 'function') off(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const nm = name.trim();
  const nameBad = !!nm && !validKeyName(nm);
  const save = async () => {
    const v = val; setVal(''); // 보내는 즉시 칸을 비운다(창 상태에 남기지 않는다)
    if (!nm || nameBad || !v.trim()) return;
    setBusy(true);
    try { await api.call('keys.set', { name: nm, value: v }); toast(t('p444.saved', { name: nm })); setName(''); load(); }
    catch (e) { toast(t('p444.failed', { error: errText(e) }), 'error'); }
    finally { setBusy(false); }
  };
  const remove = async (n) => {
    if (sure !== n) { setSure(n); return; }
    setSure(null); setBusy(true);
    try { await api.call('keys.remove', { name: n }); toast(t('p444.removed', { name: n })); load(); }
    catch (e) { toast(t('p444.failed', { error: errText(e) }), 'error'); }
    finally { setBusy(false); }
  };
  const putFor = (n) => { setName(n); setSure(null); requestAnimationFrame(() => valRef.current && valRef.current.focus()); };
  if (!view) return <div className="dim">{t('settings.loading')}</div>;
  return (
    <div className="mt-keys" data-role="keys-tab">
      <table className="mt-keys-table" data-role="keys-list">
        <thead><tr><th>{t('p444.colName')}</th><th>{t('p444.colState')}</th><th>{t('p444.colUse')}</th><th>{t('p444.colChanged')}</th><th /></tr></thead>
        <tbody>
          {view.keys.map((k) => {
            const st = keyState(k);
            const uses = [...(k.uses || []).map((u) => t(`p444.use_${u}`)), ...(k.launchers || []).map((l) => t('p444.useLauncher', { name: l.name }))];
            return (
              <tr key={k.name} data-key={k.name} data-state={st}>
                <td className="mono">{k.name}</td>
                <td><span className={`mt-keys-state ${st}`}>{t(`p444.st_${st}`)}</span></td>
                <td className="mt-keys-uses">{uses.length ? uses.join(', ') : <span className="dim">{t('p444.noUse')}</span>}</td>
                <td className="dim">{k.changedAt ? fmtDateTime(k.changedAt, { dateStyle: 'medium' }) : ''}</td>
                <td className="mt-keys-act">{!isWeb && <>
                  <button type="button" className="mt-btn small" data-action="key-put" disabled={busy} onClick={() => putFor(k.name)}>{k.present ? t('p444.replace') : t('p444.put')}</button>
                  {k.present && <button type="button" className={`mt-btn small danger${sure === k.name ? ' armed' : ''}`} data-action="key-remove" disabled={busy} onClick={() => remove(k.name)}>{sure === k.name ? t('p444.removeSure') : t('p444.remove')}</button>}
                </>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {isWeb ? <div className="mt-keys-note dim" data-role="keys-pc-only">{t('p444.pcOnly')}</div> : (
        <div className="mt-keys-add" data-role="keys-add">
          <div className="mt-set-sub">{t('p444.addTitle')}</div>
          <div className="mt-keys-add-row">
            <input type="text" className="mt-set-text mono" data-field="key-name" value={name} placeholder={t('p444.namePh')} spellCheck={false} autoComplete="off" maxLength={64}
              onChange={(e) => setName(e.target.value.toUpperCase())} />
            <input ref={valRef} type="password" className="mt-set-text" data-field="key-value" value={val} placeholder={t('p444.valuePh')} spellCheck={false} autoComplete="off"
              onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} />
            <button type="button" className="mt-btn small primary" data-action="key-save" disabled={busy || !nm || nameBad || !val.trim()} onClick={save}>{t('p444.save')}</button>
          </div>
          {nameBad && <div className="mt-ln-secret warn" data-role="key-name-bad">{t('p444.badNameHint')}</div>}
        </div>
      )}
      <div className="mt-keys-note dim" data-role="keys-note">{t('p444.note')}</div>
      <div className="mt-keys-note dim">{t('p444.envNote')}</div>
    </div>
  );
}
