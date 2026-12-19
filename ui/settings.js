'use strict';
/* 푸터(버전/업데이트), 설정 창, 업데이트 알림 카드 */
(() => {
  const $ = (id) => document.getElementById(id);
  let u = { state: 'idle', version: '' };
  let dismissed = '';

  function label(s) {
    switch (s.state) {
      case 'checking': return '업데이트 확인 중…';
      case 'downloading': return `새 버전 ${s.latest || ''} 다운로드 중 ${s.percent || 0}%`;
      case 'ready': return `새 버전 ${s.latest} 준비됨`;
      case 'latest': return '최신 버전입니다';
      case 'store': return 'Microsoft Store 버전은 Store에서 자동으로 업데이트돼요';
      case 'dev': return '개발 모드 – 자동 업데이트는 설치본에서만 동작합니다';
      case 'error': return `업데이트 확인 실패: ${s.message || ''}`;
      default: return '';
    }
  }

  function render() {
    $('ftVersion').textContent = u.version ? `v${u.version}` : '';
    $('brandVer').textContent = u.version ? `v${u.version}` : '';
    $('setVer').textContent = u.version ? `v${u.version}` : '';
    const ready = u.state === 'ready', busy = u.state === 'checking' || u.state === 'downloading';
    const ft = $('ftUpdate');
    ft.hidden = !(ready || u.state === 'downloading');
    ft.classList.toggle('ready', ready);
    ft.textContent = ready ? `⟳ v${u.latest} 업데이트` : `v${u.latest || ''} 다운로드 ${u.percent || 0}%`;
    ft.disabled = !ready;
    $('ftStatus').textContent = ['error', 'checking', 'latest'].includes(u.state) ? label(u) : '';
    $('setUpd').textContent = label(u);
    $('setCheck').disabled = busy;
    $('setCheck').hidden = u.state === 'store';   // Store 버전은 업데이트 확인 버튼이 필요 없다
    $('setInstall').hidden = !ready;
    const showCard = ready && dismissed !== u.latest;
    $('updCard').hidden = !showCard;
    if (showCard) {
      $('updTitle').textContent = `새 버전 v${u.latest} 이(가) 있습니다`;
      $('updNote').textContent = u.notes ? u.notes.replace(/<[^>]+>/g, '').trim() : '지금 업데이트하면 앱이 재설치되고 자동으로 다시 실행됩니다.';
    }
  }

  const install = () => snap.installUpdate();
  $('ftUpdate').addEventListener('click', install);
  $('updNow').addEventListener('click', install);
  $('setInstall').addEventListener('click', install);
  $('updLater').addEventListener('click', () => { dismissed = u.latest; render(); });
  $('setCheck').addEventListener('click', () => snap.checkUpdate());
  $('openSettings').addEventListener('click', () => { $('settings').hidden = false; });
  $('openNotices').addEventListener('click', async () => {
    const r = await snap.openNotices();
    toast(r.ok ? '오픈소스 및 라이선스 고지를 열었습니다' : `고지 파일을 열지 못했습니다${r.message ? `: ${r.message}` : ''}`);
  });
  $('openPrivacyPolicy').addEventListener('click', async () => {
    try {
      const r = await snap.openPrivacyPolicy();
      if (!r.ok) toast(`개인정보처리방침을 열지 못했습니다${r.message ? `: ${r.message}` : ''}`);
    }
    catch { toast('개인정보처리방침을 열지 못했습니다'); }
  });
  $('setClose').addEventListener('click', () => ($('settings').hidden = true));
  $('settings').addEventListener('click', (e) => { if (e.target === $('settings')) $('settings').hidden = true; });
  window.addEventListener('keydown', (e) => { if (!$('work').open && e.key === 'Escape' && !$('settings').hidden) $('settings').hidden = true; });

  async function loadStore(r) {
    const i = r || (await snap.getStore());
    $('storeDir').textContent = i.dir;
    $('storeReset').disabled = i.isDefault;
    const msg = i.message || i.error || '';
    $('storeMsg').textContent = msg;
    $('storeMsg').classList.toggle('err', !!msg);
  }
  $('storeChoose').addEventListener('click', async () => {
    const r = await snap.chooseStore();
    if (r.canceled) return;
    await loadStore(r);
    if (r.ok) toast('저장 폴더를 변경했습니다');
  });
  $('storeReset').addEventListener('click', async () => {
    const r = await snap.resetStore();
    await loadStore(r);
    if (r.ok) toast('기본 위치로 되돌렸습니다');
  });
  $('storeOpen').addEventListener('click', () => snap.openStore());
  $('openSettings').addEventListener('click', () => loadStore());

  /* 탭 / 도움말 아코디언 */
  $('setNav').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    for (const n of $('setNav').children) n.classList.toggle('on', n === b);
    for (const s of document.querySelectorAll('.spane')) s.hidden = s.id !== b.dataset.pane;
  });
  for (const h of document.querySelectorAll('.acc-h')) {
    h.addEventListener('click', () => {
      const open = h.getAttribute('aria-expanded') !== 'true';
      for (const o of document.querySelectorAll('.acc-h')) {
        o.setAttribute('aria-expanded', String(o === h && open));
        o.nextElementSibling.hidden = !(o === h && open);
      }
    });
  }

  /* 단축키 */
  const KEYNAME = { ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Space: 'Space', Tab: 'Tab', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Delete: 'Delete' };
  function comboFrom(e) {
    const mods = [];
    if (e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (e.metaKey) mods.push('Super');
    const c = e.code;
    let k = null;
    if (/^Key[A-Z]$/.test(c)) k = c.slice(3);
    else if (/^Digit[0-9]$/.test(c)) k = c.slice(5);
    else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(c)) k = c;
    else if (KEYNAME[c]) k = KEYNAME[c];
    return k && mods.length ? [...mods, k].join('+') : null;
  }
  function showKeys(st, msg) {
    for (const b of document.querySelectorAll('.keybox')) { b.textContent = st.keys[b.dataset.mode]; b.classList.remove('listen'); }
    $('hkRegion').textContent = st.keys.region; $('hkFull').textContent = st.keys.fullscreen; $('hkScroll').textContent = st.keys.scroll;
    const err = msg || Object.entries(st.errors || {}).map(([m, t]) => `${{ region: '영역', fullscreen: '전체 화면', scroll: '스크롤' }[m]}: ${t}`).join(' / ');
    $('keyMsg').textContent = err || '';
  }
  let listening = null;
  for (const b of document.querySelectorAll('.keybox')) {
    b.addEventListener('click', () => { listening = b; b.classList.add('listen'); b.textContent = '키를 누르세요…'; b.focus(); });
    b.addEventListener('blur', () => { if (listening === b) { listening = null; snap.getHotkeys().then((s) => showKeys(s)); } });
    b.addEventListener('keydown', async (e) => {
      if (listening !== b) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { listening = null; showKeys(await snap.getHotkeys()); b.blur(); return; }
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
      const combo = comboFrom(e);
      listening = null;
      if (!combo) { showKeys(await snap.getHotkeys(), 'Ctrl, Alt, Shift 중 하나 이상과 일반 키를 함께 눌러 주세요'); return; }
      const r = await snap.setHotkey(b.dataset.mode, combo);
      showKeys(r, r.ok ? '' : r.message);
      if (r.ok) toast('단축키를 변경했습니다');
    });
  }
  $('keyReset').addEventListener('click', async () => { const r = await snap.resetHotkeys(); showKeys(r, r.message); toast('기본 단축키로 되돌렸습니다'); });
  snap.getHotkeys().then((s) => showKeys(s));

  /* 윈도우 시작 시 자동 실행 */
  async function loadLogin() {
    const s = await snap.getLogin();
    $('optLogin').checked = !!s.enabled;
    $('optLogin').disabled = !s.supported;
    $('loginMsg').textContent = s.supported ? '' : (s.store ? 'Microsoft Store 버전에서는 지원하지 않아요. 직접 설치 버전(GitHub)에서 사용할 수 있어요.' : '설치본에서만 사용할 수 있습니다 (개발 모드에서는 비활성)');
  }
  $('optLogin').addEventListener('change', async () => {
    const s = await snap.setLogin($('optLogin').checked);
    $('optLogin').checked = !!s.enabled;
    toast(s.enabled ? '윈도우 시작 시 자동 실행을 켰습니다' : '윈도우 시작 시 자동 실행을 껐습니다');
  });
  loadLogin();

  /* 글자 인식 방식 */
  async function loadOcrMode() {
    const s = await snap.getOcrMode();
    for (const r of document.querySelectorAll('input[name=ocrMode]')) r.checked = r.value === s.mode;
    $('ocrModeMsg').textContent = s.preciseAvailable ? '' : '정밀 모드 모델 파일을 찾지 못했습니다. 지금은 Windows 내장 방식으로 동작합니다.';
  }
  for (const r of document.querySelectorAll('input[name=ocrMode]')) {
    r.addEventListener('change', async () => { await snap.setOcrMode(r.value); await loadOcrMode(); toast(r.value === 'precise' ? '정밀 모드로 바꿨습니다' : 'Windows 내장 방식으로 바꿨습니다'); });
  }
  loadOcrMode();

  snap.onUpdate((s) => { u = s; render(); });
  snap.getUpdate().then((s) => { u = s; render(); });
})();
