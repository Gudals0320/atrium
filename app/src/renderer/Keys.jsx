// P444: 설정 › 키. 판의 키 보관함(값은 이 PC에서 DPAPI로 암호화해 둔다).
//   목록은 이름·상태(보관함에 있음 | 판 환경 변수에서 읽음 | 없음)·쓰는 곳(판 기능·런처)·바꾼 날만 보인다. 값은 창으로 다시 오지 않는다.
//   넣기는 비밀번호 칸으로 keys.set에 한 번 보내고 곧바로 칸을 비운다. 넣기·지우기는 이 PC의 창만(휴대폰·웹은 읽기만).
//   keys-ux: 보관함이 비면 표 대신 안내와 넣는 칸만. 있는 줄의 "새 값으로 바꾸기"는 옛 값을 열지 않고 그 줄에 비밀번호 칸을 열어 덮어쓴다(이름은 못 바꾼다).
import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { toast } from './store.js';
import { useT, errText, fmtDateTime } from './lib/i18n.js';
import { isWeb } from './web.js';
import { keyState, validKeyName, vaultEmpty } from './lib/vault-keys.js';

export function KeysTab() {
  const t = useT();
  const [view, setView] = useState(null);
  const [name, setName] = useState('');
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(null); // 지우기 두 번 누름(이름)
  const [edit, setEdit] = useState(null); // 그 줄에서 값을 넣는(덮어쓰는) 이름
  const [ev, setEv] = useState(''); // 그 줄 비밀번호 칸
  const editRef = useRef(null);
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
  const putFor = (n) => { setEdit(n); setEv(''); setSure(null); requestAnimationFrame(() => editRef.current && editRef.current.focus()); };
  const closeEdit = () => { setEdit(null); setEv(''); };
  const saveEdit = async () => {
    const n = edit, v = ev; setEv(''); // 보내는 즉시 칸을 비운다
    if (!n || !v.trim()) return;
    setBusy(true);
    try { await api.call('keys.set', { name: n, value: v }); toast(t('p444.saved', { name: n })); setEdit(null); load(); }
    catch (e) { toast(t('p444.failed', { error: errText(e) }), 'error'); }
    finally { setBusy(false); }
  };
  if (!view) return <div className="dim">{t('settings.loading')}</div>;
  const empty = vaultEmpty(view.keys);
  return (
    <div className="mt-keys" data-role="keys-tab">
      {empty ? <div className="mt-keys-empty" data-role="keys-empty">{t(isWeb ? 'p444.emptyWeb' : 'p444.empty')}</div> : <>
      <table className="mt-keys-table" data-role="keys-list">
        <thead><tr><th>{t('p444.colName')}</th><th>{t('p444.colState')}</th><th>{t('p444.colUse')}</th><th>{t('p444.colChanged')}</th><th /></tr></thead>
        <tbody>
          {view.keys.map((k) => {
            const st = keyState(k);
            const uses = [...(k.uses || []).map((u) => t(`p444.use_${u}`)), ...(k.launchers || []).map((l) => t('p444.useLauncher', { name: l.name }))];
            const editing = edit === k.name;
            return (<Fragment key={k.name}>
              <tr data-key={k.name} data-state={st} className={editing ? 'editing' : ''}>
                <td className="mono">{k.name}</td>
                <td><span className={`mt-keys-state ${st}`}>{t(`p444.st_${st}`)}</span></td>
                <td className="mt-keys-uses">{uses.length ? uses.join(', ') : <span className="dim">{t('p444.noUse')}</span>}</td>
                <td className="dim">{k.changedAt ? fmtDateTime(k.changedAt, { dateStyle: 'medium' }) : ''}</td>
                <td className="mt-keys-act">{!isWeb && <>
                  <button type="button" className={`mt-btn small${editing ? ' on' : ''}`} data-action="key-put" disabled={busy} title={k.present ? t('p444.replaceTip') : ''} onClick={() => (editing ? closeEdit() : putFor(k.name))}>{k.present ? t('p444.replace') : t('p444.put')}</button>
                  {k.present && <button type="button" className={`mt-btn small danger${sure === k.name ? ' armed' : ''}`} data-action="key-remove" disabled={busy} onClick={() => remove(k.name)}>{sure === k.name ? t('p444.removeSure') : t('p444.remove')}</button>}
                </>}</td>
              </tr>
              {editing && !isWeb && <tr className="mt-keys-edit" data-role="key-edit" data-key={k.name}><td colSpan={5}>
                <div className="mt-keys-add-row">
                  <input ref={editRef} type="password" className="mt-set-text" data-field="key-edit-value" value={ev} placeholder={k.present ? t('p444.replacePh') : t('p444.valuePh')} spellCheck={false} autoComplete="off"
                    onChange={(e) => setEv(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveEdit(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEdit(); } }} />
                  <button type="button" className="mt-btn small primary" data-action="key-edit-save" disabled={busy || !ev.trim()} onClick={saveEdit}>{k.present ? t('p444.replaceSave') : t('p444.save')}</button>
                  <button type="button" className="mt-btn small ghost" data-action="key-edit-cancel" disabled={busy} onClick={closeEdit}>{t('common.cancel')}</button>
                </div>
                {k.present && <div className="mt-keys-note dim">{t('p444.replaceNote')}</div>}
              </td></tr>}
            </Fragment>);
          })}
        </tbody>
      </table>
      {!isWeb && <div className="mt-keys-note dim" data-role="keys-rename-note">{t('p444.renameNote')}</div>}
      </>}
      {isWeb ? <div className="mt-keys-note dim" data-role="keys-pc-only">{t('p444.pcOnly')}</div> : (
        <div className="mt-keys-add" data-role="keys-add">
          <div className="mt-set-sub">{t('p444.addTitle')}</div>
          <div className="mt-keys-add-row">
            <input type="text" className="mt-set-text mono" data-field="key-name" value={name} placeholder={t('p444.namePh')} spellCheck={false} autoComplete="off" maxLength={64}
              onChange={(e) => setName(e.target.value.toUpperCase())} />
            <input type="password" className="mt-set-text" data-field="key-value" value={val} placeholder={t('p444.valuePh')} spellCheck={false} autoComplete="off"
              onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} />
            <button type="button" className="mt-btn small primary" data-action="key-save" disabled={busy || !nm || nameBad || !val.trim()} onClick={save}>{t('p444.save')}</button>
          </div>
          {nameBad && <div className="mt-ln-secret warn" data-role="key-name-bad">{t('p444.badNameHint')}</div>}
        </div>
      )}
      <div className="mt-keys-note dim" data-role="keys-note">{t('p444.note')}</div>
      {!empty && <div className="mt-keys-note dim">{t('p444.envNote')}</div>}
    </div>
  );
}
