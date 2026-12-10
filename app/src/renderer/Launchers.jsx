// P33 설정의 "호출자" 탭: 호출자 목록(이름, 하네스 아이콘, 명령 미리보기, 즐겨찾기, 순서, 고치기, 지우기)과 만들기·고치기 틀.
// 만들기는 두 길이다. (a) 하네스를 고르고 드롭다운(모델은 알려진 목록 + 직접 입력, 노력 수준, 권한 모드)을 조합한다. (b) 하네스 "직접 명령"을 골라 명령 한 줄을 쓴다.
// 고르는 대로 백엔드 launcher.preview가 확인하고 실제 명령줄을 미리 보인다. 고급 칸은 추가 인자, 환경 변수(이름=값), 게이트웨이 확인 주소다.
// 환경 변수 값은 판 기록에 평문으로 남으므로 API 키 같은 비밀값을 넣지 말라는 풀이를 늘 보이고, 비밀값처럼 보이는 이름이면 경고한다.
// P97: 틀 맨 위에 명령줄 붙여 넣기 칸(PasteLine). 실행 명령 칸(예: 래퍼 명령)이 있고, 추가 인자는 고급 밖에 둔다. "레일에 고정"은 만들기 단추 옆(기본 켜짐).
// P115: 실행 명령은 모든 에이전트 하네스. env에 평문 인증 값이 든 런처는 목록 위에 알린다(판은 옮기지 않는다). P255: 연결 칸은 걷어 냈다.
// P28 원칙: 최소 창(900×600)에서도 스크롤 없이 들어간다. 목록이 길면 목록 칸만 넘긴다.
// P373: 새 런처 단추는 설명 바로 아래(목록 위). 목록은 일반 하네스 런처, 그 아래 "부가 연결" 절(SDK 런처·SDK 키 칸·쓸 수 없는 옛 API 런처).
import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useStore, toast, loadLaunchers, getState } from './store.js';
import { KindIcon } from './SessionNode.jsx';
import { Icon } from './lib/icons.jsx';
import { useT, errText } from './lib/i18n.js';
import { ICONS, orderedLaunchers, moveFavorite, launcherIcon, launcherMark, previewLine, envToText, secretNames, harnessFields, harnessModels, harnessModelLabels, modelChoices, blankLauncher, harnessName, harnessOptions, iconName, recognizedChips, fillFromParse, agySandboxNote, defaultPermission, withHarness, PERMISSION_MODES, harnessEfforts, COMMAND_FAMILIES, autoFamily, commandFamily, contractView, checkRows } from './lib/launchers.js'; // P299: harnessEfforts. P309: 하네스 계열. P330: 계약 안내·점검
import { orchApplies, launcherOrchestrates, orchBody, launcherFallback, fallbackValue, orchHarness } from './lib/orch.js'; // P296: 자체 오케스트레이션. P309: orchHarness
import { UsageLeft } from './Usage.jsx'; // P211: 하네스 이름 옆 그 구독의 남은 양
import { ApiKeyPanel, SdkTag } from './AuthRelay.jsx'; // P359: 키 칸(P366: SDK 키, SDK 런처 바로 아래). P363: SDK 표시
import { isSdkLauncher, isUnusableLauncher, splitLaunchers } from './lib/auth-relay.js'; // P373: 부가 연결 절
import { keyChoices, toggleKey, injectFold } from './lib/vault-keys.js'; // P444: 넣을 키. keys-ux: 고급 아래 접힘

const MODES = PERMISSION_MODES;

export function LauncherIcon({ l }) {
  const k = launcherIcon(l);
  if (k === 'shell') return <span className="mt-ln-ico"><Icon name="terminal" /></span>;
  if (k) return <span className="mt-ln-ico"><KindIcon kind={k} badge /></span>;
  return <span className="mt-ln-ico mark">{launcherMark(l)}</span>;
}

const call = async (m, p, t, ok) => { try { const r = await api.call(m, p); if (ok) toast(ok); return r; } catch (e) { toast(t('launchers.saveFailed', { error: errText(e) }), 'error'); return null; } };

function LauncherList({ data, onEdit }) {
  const t = useT();
  const rows = orderedLaunchers(data);
  const { main, extra } = splitLaunchers(rows); // P373: 일반 하네스 런처 | 부가 연결(SDK 런처, 쓸 수 없는 옛 API 런처)
  const favs = data.favorites || [];
  const [sure, setSure] = useState(null); // 지우기는 두 번 누른다(한 번 누르면 '지울까요?'로 바뀐다)
  const move = (id, d) => { const ids = moveFavorite(favs, id, d); if (ids) call('launcher.order', { ids }, t); };
  const sdkId = (extra.find((l) => isSdkLauncher(l)) || {}).id || null; // P366: SDK 키 칸은 첫 SDK 런처 줄 바로 아래(없으면 부가 연결 절 위)
  const del = async (l) => { if (sure !== l.id) { setSure(l.id); return; } setSure(null); await call('launcher.delete', { id: l.id }, t, t('launchers.deleted', { name: l.name })); };
  const row = (l) => {
    const fi = favs.indexOf(l.id);
    return (<Fragment key={l.id}>
            <div className={`mt-ln-row${l.favorite ? ' fav' : ''}`} data-role="launcher-row" data-launcher={l.id} data-name={l.name}>
              <button type="button" className={`mt-ln-star${l.favorite ? ' on' : ''}`} data-action="launcher-favorite" title={l.favorite ? t('launchers.unfavorite') : t('launchers.favorite')} aria-pressed={l.favorite} onClick={() => call('launcher.favorite', { id: l.id, favorite: !l.favorite }, t)}>{l.favorite ? '★' : '☆'}</button>
              <LauncherIcon l={l} />
              <span className="mt-ln-name" title={l.name}>{l.name}{launcherOrchestrates(data.harnesses, l) && <span className="mt-orch-tag" data-role="launcher-orch-tag" title={t('orch.fieldNote')}>{t('orch.tag')}</span>}{contractView(l.preview && l.preview.contract).flag && <span className="mt-ln-cflag" data-role="launcher-contract-flag" title={t('launcherContract.rowFlag')}>!</span>}{isSdkLauncher(l) ? <SdkTag /> : isUnusableLauncher(l) ? <span className="mt-ln-unusable" data-role="launcher-unusable" title={t('sdkSession.launcherUnusableTitle')}>{t('sdkSession.launcherUnusable')}</span> : <UsageLeft l={l} />}</span>
              <span className="mt-ln-line mono" title={previewLine(l.preview, t('launchers.shellPreview'))}>{previewLine(l.preview, t('launchers.shellPreview'))}{l.preview && l.preview.env && l.preview.env.length ? <span className="dim"> · {t('launchers.envShort')}: {l.preview.env.join(', ')}</span> : null}</span>
              <span className="mt-ln-acts">
                <button type="button" className="mt-btn small ghost" data-action="launcher-up" disabled={fi <= 0} title={t('launchers.up')} onClick={() => move(l.id, -1)}>↑</button>
                <button type="button" className="mt-btn small ghost" data-action="launcher-down" disabled={fi < 0 || fi >= favs.length - 1} title={t('launchers.down')} onClick={() => move(l.id, 1)}>↓</button>
                <button type="button" className="mt-btn small" data-action="launcher-edit" onClick={() => onEdit(l)}>{t('launchers.edit')}</button>
                <button type="button" className={`mt-btn small ${sure === l.id ? 'danger' : 'ghost'}`} data-action="launcher-delete" title={t('launchers.delete')} onBlur={() => sure === l.id && setSure(null)} onClick={() => del(l)}>{sure === l.id ? t('launchers.deleteSure') : <Icon name="x" />}</button>
              </span>
            </div>
            {l.id === sdkId ? <ApiKeyPanel under /> : null}
          </Fragment>
    );
  };
  return (
    <div className="mt-ln" data-role="launchers-list">
      <p className="mt-set-note">{t('launchers.note')}</p>
      {/* P373: 새 런처 단추는 목록 위(스크롤하지 않아도 보인다) */}
      <div className="mt-ln-foot mt-ln-top" data-role="launchers-new">
        <button type="button" className="mt-btn small primary" data-action="launcher-new" onClick={() => onEdit(blankLauncher('claude'))}>{t('launchers.new')}</button>
        <button type="button" className="mt-btn small" data-action="launcher-new-command" onClick={() => onEdit(blankLauncher('command'))}>{t('launchers.newCommand')}</button>
        <span className="mt-set-hint">{t('launchers.railHint')}</span>
      </div>
      <div className="mt-ln-rows">
        {(data.notices || []).map((n) => <div key={n.id} className="mt-ln-secret warn" data-role="launcher-plain-auth" data-launcher={n.id}>{t('p255.plainAuthNotice', { name: n.name, names: n.env.join(', ') })}</div>)}
        <div className="mt-ln-group" data-role="launchers-main">{main.map(row)}</div>
        {/* P373: 부가 연결(일반 하네스 밖): SDK 런처와 SDK 키 칸, 쓸 수 없음으로 남은 옛 API 런처 */}
        <section className="mt-ln-group mt-ln-extra" data-role="launchers-extra" aria-labelledby="mt-ln-extra-title">
          <div className="mt-ln-extra-head"><span className="mt-set-sub" id="mt-ln-extra-title">{t('p373.extraTitle')}</span><span className="mt-set-hint">{t('p373.extraNote')}</span></div>
          {sdkId ? null : <ApiKeyPanel />}
          {extra.map(row)}
        </section>
      </div>
    </div>
  );
}

// P72: 모델 입력칸. 누르면 아래에 하네스가 아는 모델(Codex는 Codex의 목록)이 뜨고, 고르거나 직접 친다.
// 브라우저의 datalist는 친 글자로 목록을 줄여 다른 모델이 안 보이므로 창 안 목록으로 그린다. Esc는 목록만 닫는다
function ModelInput({ value, onChange, models, labels, placeholder }) {
  const [open, setOpen] = useState(false);
  const shown = modelChoices(models, labels, value);
  const pick = (m) => { onChange(m); setOpen(false); };
  return (
    <span className="mt-ln-model">
      <input className="mt-set-text" data-field="launcher-model" value={value} autoComplete="off" spellCheck={false} role="combobox" aria-expanded={open && shown.length > 0} onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); } }} placeholder={placeholder} />
      {open && shown.length > 0 && (
        <span className="mt-ln-models" role="listbox" data-role="launcher-models">
          {shown.map((m) => <button type="button" key={m} role="option" tabIndex={-1} aria-selected={m === value} className={m === value ? 'on' : ''} data-model={m} onMouseDown={(e) => { e.preventDefault(); pick(m); }}><span className="mono">{m}</span>{labels[m] ? <span className="dim">{labels[m]}</span> : null}</button>)}
        </span>
      )}
    </span>
  );
}

// P97: 명령줄 붙여 넣기 칸. 붙여 넣거나 Enter·채우기를 누르면 백엔드 launcher.parse가 하네스·실행 명령·모델·옵션·추가 인자·환경 변수로 나누고,
// 아래 칸을 채운 뒤 무엇으로 알아봤는지 칩으로 보인다. 여러 줄(PowerShell `·bash \ 이어 쓰기)을 받으려고 textarea다(input은 붙여 넣은 줄바꿈을 지운다)
function PasteLine({ onParsed, autoFocus, except }) {
  const t = useT();
  const [text, setText] = useState('');
  const [rec, setRec] = useState(null);
  const [busy, setBusy] = useState(false);
  const last = useRef('');
  const ref = useRef(null);
  useEffect(() => { if (autoFocus && ref.current) ref.current.focus(); }, [autoFocus]);
  const parse = async (v = text) => {
    if (!v.trim() || busy) return;
    last.current = v; setBusy(true);
    try { const r = await api.call('launcher.parse', { text: v, ...(except ? { except } : {}) }); setRec(r.recognized); onParsed(r); }
    catch (e) { setRec(null); toast(t('launcherPaste.failed', { error: errText(e) }), 'error'); }
    setBusy(false);
  };
  const onPaste = (e) => {
    const v = e.clipboardData.getData('text');
    if (!v) return;
    e.preventDefault();
    const el = e.currentTarget;
    const next = text.slice(0, el.selectionStart) + v + text.slice(el.selectionEnd);
    setText(next); parse(next);
  };
  const lines = Math.min(4, Math.max(1, text.split(/\r?\n/).length));
  const chipText = (c) => t(c.key, { ...c.vars, ...(c.vars.field ? { field: t(`launcherPaste.field.${c.vars.field}`) } : {}), ...(c.vars.harness ? { harness: harnessLabel(c.vars.harness, t) } : {}) });
  return (
    <div className="mt-ln-paste wide" data-role="launcher-paste">
      <label className="mt-ln-f wide"><span>{t('launcherPaste.label')}</span>
        <span className="mt-ln-paste-row">
          <textarea ref={ref} className="mt-set-text mono" rows={lines} data-field="launcher-paste" value={text} spellCheck={false} autoComplete="off" placeholder={t('launcherPaste.ph')} aria-describedby="mt-ln-paste-note"
            onChange={(e) => setText(e.target.value)} onPaste={onPaste}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); parse(); } }}
            onBlur={() => { if (text.trim() && text !== last.current) parse(); }} />
          <button type="button" className="mt-btn small" data-action="launcher-parse" disabled={busy || !text.trim()} onClick={() => parse()}>{t('launcherPaste.fill')}</button>
        </span>
      </label>
      <div className="mt-ln-chips" id="mt-ln-paste-note" data-role="launcher-recognized" data-as={rec ? rec.as : ''} data-board={rec && rec.board ? '1' : '0'} aria-live="polite">
        {rec ? recognizedChips(rec).map((c, i) => <span key={i} className={`mt-ln-chip ${c.tone}`}>{chipText(c)}</span>) : <span className="mt-set-hint">{t('launcherPaste.hint')}</span>}
      </div>
    </div>
  );
}
const harnessLabel = (h, t) => harnessName(getState().launchers && getState().launchers.harnesses, h, t); // P196: 하네스 표·종류 이름표(Antigravity)
function LauncherForm({ init, harnesses, onDone, focusPaste = false }) {
  const t = useT();
  const [d, setD] = useState(() => ({ ...init, startCommand: init.startCommand || '', envText: envToText(init.env) }));
  const [kinds, setKinds] = useState([]);
  const [pv, setPv] = useState(null); // { line, env } 또는 { error }
  const [busy, setBusy] = useState(false);
  const [fav, setFav] = useState(!init.id);
  const [ck, setCk] = useState(null); // P330: 점검 결과(launcher.check)
  const [ckBusy, setCkBusy] = useState(false);
  const [kv, setKv] = useState(null); // P444: keys.list(이름·있음·막을/경고할 이름 표). 값은 오지 않는다
  const [kh, setKh] = useState(null); // P444: 넣을 키 표를 볼 하네스(launcher.preview keyHarness)
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const fields = harnessFields(harnesses, d.harness);
  const has = (f) => fields.includes(f);
  const body = () => ({ id: d.id || undefined, name: d.name || '…', harness: d.harness, icon: d.icon, model: d.model, effort: d.effort, permissionMode: d.permissionMode || defaultPermission(harnesses, d.harness), args: d.args, env: d.envText, command: d.command, startCommand: d.startCommand, ...(d.harness === 'command' ? { family: d.family || '' } : {}), keys: d.keys || [], ...orchBody(harnesses, d) }); // P296. P309: family(하네스 계열)
  const opts = harnessOptions(harnesses, kinds, d.harness); // P115: 백엔드 하네스 표. P196: 표가 빠뜨린 기본 종류(agy 등)와 지금 값도 빠짐없이
  useEffect(() => { api.call('agent.kinds', { fresh: true }).then((ks) => setKinds(ks.map((k) => k.kind))).catch(() => {}); loadLaunchers(); api.call('keys.list', {}).then(setKv).catch(() => {}); }, []); // P72: 틀을 열 때 하네스 모델 목록(Codex 캐시)을 새로 받는다
  // 고르는 대로 미리보기(백엔드가 확인한다). 이름이 비었으면 이름 검사만 건너뛴다
  useEffect(() => {
    const tm = setTimeout(() => {
      if (d.harness === 'command' && !d.command.trim()) { setPv({ line: '', env: [] }); return; }
      api.call('launcher.preview', { launcher: body() }).then((r) => { setPv(r.preview); if (r.keyHarness != null) setKh(r.keyHarness); }).catch((e) => setPv({ error: errText(e) }));
    }, 180);
    return () => clearTimeout(tm);
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  // P97: 붙여 넣은 명령줄로 칸을 채운다(이름은 비었을 때만 제안 이름)
  const onParsed = (r) => setD((x) => { const n = fillFromParse(x, r.launcher); return { ...n, permissionMode: n.permissionMode || defaultPermission(harnesses, n.harness), envText: envToText(n.env) }; });
  const save = async () => {
    if (!d.name.trim()) { setPv({ error: t('launchers.err.name', { max: 40 }) }); return; }
    setBusy(true);
    const b = { ...body(), name: d.name };
    const r = d.id ? await call('launcher.update', { id: d.id, patch: b }, t, t('launchers.saved', { name: d.name })) : await call('launcher.create', { launcher: b, favorite: fav }, t, t(fav ? 'launcherPin.created' : 'launchers.created', { name: d.name }));
    setBusy(false);
    if (r) onDone();
  };
  // P330: 겹치는 인자를 칸으로 옮기기·하네스 런처로 바꾸기(백엔드 launcher.fix, 저장하지 않는다). 점검(launcher.check: --version·--help만)
  const fix = async (action) => {
    try {
      const r = await api.call('launcher.fix', { launcher: { ...body(), name: d.name || '…' }, action });
      const n = r.launcher;
      setD((x) => ({ ...x, harness: n.harness, model: n.model || '', effort: n.effort || '', permissionMode: n.permissionMode || '', args: n.args || '', command: n.command || '', startCommand: n.startCommand || '', family: n.family || '', envText: envToText(n.env) }));
      setCk(null);
      toast(t(action === 'harness' ? 'launcherContract.converted' : 'launcherContract.moved', { n: (r.moved || []).length }));
    } catch (e) { toast(t('launchers.saveFailed', { error: errText(e) }), 'error'); }
  };
  const check = async () => {
    setCkBusy(true);
    try { setCk(await api.call('launcher.check', { launcher: { ...body(), name: d.name || '…' } })); } catch (e) { setCk({ error: 'failed', command: errText(e) }); }
    setCkBusy(false);
  };
  const cv = contractView(pv && !pv.error ? pv.contract : null);
  // P330: 승인 인자가 없는 하네스(실행 명령 omh 등, 계약 hint approvalVia none)는 승인 칸을 숨긴다(dsh처럼)
  const noApproval = !!(pv && !pv.error && pv.contract && pv.contract.hint && pv.contract.hint.approvalVia === 'none');
  const secrets = secretNames(d.envText);
  const models = harnessModels(harnesses, d.harness);
  const labels = harnessModelLabels(harnesses, d.harness);
  const shellText = t('launchers.shellPreview');
  const warns = pv && !pv.error ? pv.warns || (pv.warn ? [pv.warn] : []) : [];
  return (
    <div className="mt-ln-form" data-role="launcher-form" data-harness={d.harness}>
      <div className="mt-ln-grid">
        <PasteLine onParsed={onParsed} autoFocus={focusPaste || !init.id} except={d.id || undefined} />
        <label className="mt-ln-f"><span>{t('launchers.name')}</span><input className="mt-set-text" data-field="launcher-name" value={d.name} maxLength={40} onChange={(e) => set('name', e.target.value)} placeholder={t('launchers.namePh')} /></label>
        <label className="mt-ln-f"><span>{t('launchers.harnessLabel')}</span>
          <select data-field="launcher-harness" value={d.harness} onChange={(e) => setD((x) => withHarness(x, e.target.value, harnesses))}>
            {opts.map((h) => <option key={h} value={h}>{harnessName(harnesses, h, t)}</option>)}
            <option value="shell">{t('launchers.harness.shell')}</option>
            <option value="command">{t('launchers.harness.command')}</option>
          </select>
        </label>
        {has('startCommand') && <label className="mt-ln-f"><span>{t('launcherStart.label')}</span><input className="mt-set-text mono" data-field="launcher-startCommand" value={d.startCommand} spellCheck={false} autoComplete="off" onChange={(e) => set('startCommand', e.target.value)} placeholder={t('launcherStart.ph')} title={t('launcherStart.title')} /></label>}
        {has('command') ? (
          <>
            <label className="mt-ln-f wide"><span>{t('launchers.command')}</span><input className="mt-set-text mono" data-field="launcher-command" value={d.command} onChange={(e) => set('command', e.target.value)} placeholder={t('launchers.commandPh')} /></label>
            {/* P309: 하네스 계열(자동: omh → Hermes). Hermes 계열·그 밖의 에이전트면 셸에 치지 않고 그 에이전트로 띄운다 */}
            <label className="mt-ln-f" data-role="launcher-family"><span>{t('launcherFamily.label')}</span>
              <select data-field="launcher-family" value={d.family || ''} onChange={(e) => set('family', e.target.value)}>
                <option value="">{t('launcherFamily.auto', { family: t(`launcherFamily.${autoFamily(d.command)}`) })}</option>
                {COMMAND_FAMILIES.map((f) => <option key={f} value={f}>{t(`launcherFamily.${f}`)}</option>)}
              </select>
            </label>
            <div className="mt-ln-orch-note mt-ln-family-note" data-role="launcher-family-note" data-family={commandFamily(d)}>{t(`launcherFamily.note_${commandFamily(d)}`)}</div>
          </>
        ) : has('model') ? (
          <label className="mt-ln-f"><span>{t('launchers.model')}</span>
            <ModelInput value={d.model} onChange={(v) => set('model', v)} models={models} labels={labels} placeholder={t('launchers.modelPh')} />
          </label>
        ) : <span />}
        {has('effort') && <label className="mt-ln-f"><span>{t('settings.effort')}</span>
          <select data-field="launcher-effort" value={d.effort} onChange={(e) => set('effort', e.target.value)}>{harnessEfforts(harnesses, d.harness).map((o) => <option key={o} value={o}>{o === '' ? t('launcherEffort.harnessDefault', { harness: harnessName(harnesses, d.harness, t) }) : o}</option>)}</select>
        </label>}
        {has('permissionMode') && !noApproval && <label className="mt-ln-f"><span>{t('settings.permissionMode')}</span>
          <select data-field="launcher-permissionMode" value={d.permissionMode || defaultPermission(harnesses, d.harness)} onChange={(e) => set('permissionMode', e.target.value)}>{MODES.map((o) => <option key={o}>{o}</option>)}</select>
        </label>}
        {/* P203: AGY는 권한 생략이 아니면 샌드박스가 atrium을 막는다(승인 칸 아래 한 줄) */}
        {has('permissionMode') && agySandboxNote(harnesses, d.harness, d.permissionMode) && <div className="mt-ln-agynote wide" data-role="launcher-agy-sandbox">{t('agySandbox.note')}</div>}
        {/* P97: 추가 인자는 고급 밖(드롭다운으로 시작해도 같은 화면에서 실행 명령과 함께 고친다) */}
        {has('args') && <label className="mt-ln-f"><span>{t('launchers.args')}</span><input className="mt-set-text mono" data-field="launcher-args" value={d.args} onChange={(e) => set('args', e.target.value)} placeholder={t('launchers.argsPh')} /></label>}
        {has('args') ? <span /> : null}
        {/* P296: 자체 오케스트레이션(켜면 하위 세션 만들기·관계 바꾸기가 없고, 하위면 부모하고만 말한다) */}
        {orchApplies(d.harness, d) && <label className="mt-ln-f wide mt-ln-orch" data-role="launcher-orch"><span>{t('orch.field')}</span><span className="mt-ln-orch-row"><input type="checkbox" data-field="launcher-orchestrates" checked={launcherOrchestrates(harnesses, d)} onChange={(e) => set('orchestrates', e.target.checked)} /><span className="mt-ln-orch-note">{t('orch.fieldNote')}</span></span></label>}
        {orchApplies(d.harness, d) && launcherOrchestrates(harnesses, d) && <label className="mt-ln-f wide mt-ln-orch" data-role="launcher-orch-fallback"><span /><span className="mt-ln-orch-row"><input type="checkbox" data-field="launcher-reportFallback" checked={launcherFallback(harnesses, d)} onChange={(e) => set('reportFallback', fallbackValue(harnesses, orchHarness(d), e.target.checked))} /><span className="mt-ln-orch-note">{t('orch.fallback')}</span></span></label>}
        <div className="mt-set-sub wide">{t('launchers.advanced')}</div>
        <label className="mt-ln-f"><span>{t('launchers.icon')}</span>
          <select data-field="launcher-icon" value={d.icon} onChange={(e) => set('icon', e.target.value)}>
            <option value="">{t('launchers.iconAuto')}</option>
            {ICONS.map((k) => <option key={k} value={k}>{iconName(k, t)}</option>)}
          </select>
        </label>
        <span />
        {has('env') && <label className="mt-ln-f wide"><span>{t('launchers.env')}</span><textarea className="mono" rows={2} data-field="launcher-env" value={d.envText} onChange={(e) => set('envText', e.target.value)} placeholder="NAME=value" /></label>}
        {kv && <InjectKeys view={kv} chosen={d.keys || []} harness={kh ?? d.harness} onChange={(v) => set('keys', v)} />}
      </div>
      {has('env') && <div className={`mt-ln-secret${secrets.length ? ' warn' : ''}`} data-role="launcher-secret">{secrets.length ? t('launchers.secretWarn', { names: secrets.join(', ') }) : t('launchers.secretNote')}</div>}
      <div className={`mt-ln-preview mono${pv && pv.error ? ' bad' : ''}`} data-role="launcher-form-preview">
        {pv && pv.error ? pv.error : pv ? <>
          <span className="dim">{pv.typed ? t('launchers.previewTyped') : pv.board ? t('launchers.previewBoard') : '$ '}</span>{previewLine(pv, shellText)}{pv.env && pv.env.length ? <span className="dim"> · {t('launchers.envShort')}: {pv.env.join(', ')}</span> : null}
        </> : '…'}
      </div>
      {warns.map((w, i) => <div key={i} className="mt-ln-secret warn" data-role={w.key === 'launcherStart.notFound' ? 'launcher-start-warn' : 'launcher-model-warn'}>{t(w.key, w.vars)}</div>)}
      {/* P330: 하네스 계약 안내(모델 이름을 얻는 곳, 노력 값과 넘기는 길, 승인 칸이 바뀌는 인자), 겹치는 추가 인자, 하네스 런처로 바꾸기 권함 */}
      {cv.convert && <div className="mt-ln-contract conv" data-role="launcher-convert-note" data-harness={cv.convert.harness}>
        <span>{t('launcherContract.convert', { harness: harnessName(harnesses, cv.convert.harness, t), start: cv.convert.startCommand ? t('launcherContract.convertStart', { cmd: cv.convert.startCommand }) : '' })}</span>
        <button type="button" className="mt-btn small" data-action="launcher-convert" onClick={() => fix('harness')}>{t('launcherContract.convertBtn')}</button>
      </div>}
      {cv.hint.length > 0 && <ul className="mt-ln-contract" data-role="launcher-contract">{cv.hint.map((h, i) => <li key={i} className="mono-ish">{t(h.key, { ...h.vars, where: h.vars.sourceKey ? t(h.vars.sourceKey) : '' })}</li>)}</ul>}
      {cv.overlaps.length > 0 && <div className="mt-ln-contract ov" data-role="launcher-overlap">
        <ul>{cv.overlaps.map((o, i) => <li key={i} className={o.tone} data-tone={o.tone}>{t(o.key, { ...o.vars, field: o.vars.field ? t(`launcherPaste.field.${o.vars.field}`) : '' })}</li>)}</ul>
        {cv.movable && <button type="button" className="mt-btn small" data-action="launcher-move-args" onClick={() => fix('fields')}>{t('launcherContract.moveBtn')}</button>}
      </div>}
      {d.harness !== 'shell' && <div className="mt-ln-check" data-role="launcher-check">
        <button type="button" className="mt-btn small" data-action="launcher-check" disabled={ckBusy || (d.harness === 'command' && !d.command.trim())} onClick={check}>{ckBusy ? t('launcherCheck.running') : t('launcherCheck.btn')}</button>
        <span className="mt-set-hint">{t('launcherCheck.note')}</span>
        {ck && <ul className="mt-ln-check-rows" data-role="launcher-check-result" data-ok={ck.ok ? '1' : '0'}>{checkRows(ck).map((r, i) => <li key={i} className={r.tone} data-tone={r.tone}>{t(r.key, r.vars)}</li>)}</ul>}
      </div>}
      <div className="mt-ln-foot">
        <button type="button" className="mt-btn small primary" data-action="launcher-save" disabled={busy} onClick={save}>{d.id ? t('launchers.save') : t('launchers.create')}</button>
        {/* P97: 만들면서 레일에 고정(기본 켜짐). 만들기 단추 바로 옆 */}
        {!d.id && <label className="mt-ln-f check mt-ln-pin"><input type="checkbox" data-field="launcher-favorite" checked={fav} onChange={(e) => setFav(e.target.checked)} /><span>{t('launcherPin.label')}</span></label>}
        <button type="button" className="mt-btn small ghost" data-action="launcher-cancel" onClick={onDone}>{t('common.cancel')}</button>
      </div>
    </div>
  );
}

// P444: 넣을 키(보관함에 있는 이름만 고른다). 막힌 이름은 고를 수 없고(이미 골랐으면 풀 수만 있다), 경고 이름은 고를 수 있고 까닭을 한 줄로 보인다
// keys-ux: 보관함에 키가 없고 고른 키도 없으면 칸을 숨긴다. 있으면 고급 아래 접힘(이미 고른 키가 있으면 펼친 채)
function InjectKeys({ view, chosen, harness, onChange }) {
  const t = useT();
  const fold = injectFold(view.keys, chosen);
  const [open, setOpen] = useState(fold === 'open');
  if (fold === 'hidden') return null;
  const rows = keyChoices(view.keys, chosen, view.hints, harness);
  const notes = rows.filter((r) => r.why && r.chosen); // #1070: 막지 않고, 고른 이름에만 한 줄 안내
  const picked = rows.filter((r) => r.chosen).length;
  return (
    <details className="mt-ln-keys-fold wide" data-role="launcher-keys-fold" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary data-action="launcher-keys-toggle">{t('p444.launcherKeys')}<span className="dim">{picked ? t('p444.launcherKeysPicked', { n: picked }) : t('p444.launcherKeysNoPick')}</span></summary>
      <div className="mt-ln-f wide mt-ln-keys" data-role="launcher-keys"><span />
        <div className="mt-ln-keys-body">
          <span className="mt-ln-orch-note" data-role="launcher-keys-note">{t('p444.launcherKeysNote')}</span>
          <div className="mt-ln-keys-list">{rows.map((r) => (
            <label key={r.name} className={`mt-ln-key${r.why ? ' hint' : ''}${r.present ? '' : ' missing'}`} data-key={r.name} data-hint={r.why || ''} title={r.why ? t(`p444.why_${r.why}`) : r.present ? '' : t('p444.missingKey')}>
              <input type="checkbox" data-field="launcher-key" checked={r.chosen} onChange={(e) => onChange(toggleKey(chosen, r.name, e.target.checked))} />
              <span className="mono">{r.name}</span>{!r.present && <span className="dim"> · {t('p444.missingKey')}</span>}
            </label>))}</div>
          {notes.map((r) => <div key={r.name} className="mt-ln-secret warn" data-role="launcher-key-hint" data-key={r.name}>{t('p444.warn', { name: r.name, why: t(`p444.why_${r.why}`) })}</div>)}
          <span className="mt-ln-orch-note">{t('p444.launcherKeysSafe')}</span>
        </div>
      </div>
    </details>
  );
}

// startNew: P97 레일 +로 열면 새 런처 틀(명령줄 붙여 넣기 칸에 초점)부터
export function LaunchersTab({ startNew = false }) {
  const t = useT();
  const data = useStore((st) => st.launchers);
  const [editing, setEditing] = useState(() => (startNew ? blankLauncher('claude') : null));
  if (!data) return <div className="dim">{t('settings.loading')}</div>;
  return editing ? <LauncherForm key={editing.id || 'new'} init={editing} harnesses={data.harnesses} focusPaste={startNew} onDone={() => setEditing(null)} /> : <LauncherList data={data} onEdit={setEditing} />;
}
