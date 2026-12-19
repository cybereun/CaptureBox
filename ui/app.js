'use strict';
const $ = (id) => document.getElementById(id);
const MODE_LABEL = { region: '영역', window: '창', fullscreen: '전체 화면', scroll: '스크롤', edit: '편집' };

let assets = [];
let selectedId = null;
let toastTimer;
let selecting = false;
const checked = new Set();
let lastChecked = null;

function toast(msg, undo) {
  const t = $('toast');
  t.textContent = msg;
  if (undo) {
    const b = document.createElement('button');
    b.textContent = '삭제 취소';
    b.onclick = () => { t.hidden = true; undo(); };
    t.append(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), undo ? 7000 : 3500);
}

const current = () => assets.find((a) => a.id === selectedId);
const fmtDate = (ts) => new Date(ts).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

let library = [], rows = [], families = new Map(), groupHits = new Map();
let byId = new Map(), listRange = '', lastRemoved = [], removing = false;
const trash = () => $('scope').value === 'trash';
const normalize = s => String(s).normalize('NFKC').toLocaleLowerCase().replace(/\s/g,'');
function resetFilters() {
  $('query').value = ''; $('scope').value = 'all'; $('folderFilter').value = '';
}
async function refresh(select) {
  library = await snap.listAssets();
  const folders = $('folderFilter'), prev = folders.value;
  folders.replaceChildren(new Option('모든 폴더',''));
  for (const f of [...new Set(library.map(a=>a.folder).filter(Boolean))].sort()) folders.add(new Option(f,f));
  if ([...folders.options].some(o=>o.value===prev)) folders.value = prev;
  if (select) {
    resetFilters(); selectedId = select; selecting = false; checked.clear();
    $('list').scrollTop = 0;
  }
  filterList();
}
function filterList() {
  const scope = $('scope').value, query = normalize($('query').value), folder = $('folderFilter').value;
  byId = new Map(library.map(a=>[a.id,a]));
  families = new Map();
  assets = [];
  for (const a of library) {
    if (!!a.deletedAt !== trash()) continue;
    const root = a.sourceId || a.id;
    if (!families.has(root)) families.set(root,[]);
    families.get(root).push(a);
    if (scope==='star' && !a.favorite || scope==='draft' && !a.hasDraft || folder && a.folder!==folder) continue;
    if (query && !normalize([a.name,a.folder,...(a.tags||[]),a.ocr].join(' ')).includes(query)) continue;
    assets.push(a);
  }
  groupHits = new Map();
  if (!current()) selectedId = assets[0]?.id || null;
  for (const a of assets) {
    const key = a.sourceId || a.id;
    if (!groupHits.has(key)) groupHits.set(key,a);
    if (a.id===selectedId) groupHits.set(key,a);
  }
  const available = new Set(assets.map(a=>a.id));
  for (const id of checked) if (!available.has(id)) checked.delete(id);
  updateSelBar(); renderList(); renderViewer();
}
function renderList() {
  $('count').textContent = assets.length;
  const list = $('list');
  list.replaceChildren(); listRange = ''; rows = [];
  if (!assets.length) {
    const d = document.createElement('div'); d.className = 'list-empty';
    d.textContent = trash() ? '휴지통이 비었습니다' : library.length ? '조건에 맞는 캡처가 없습니다' : '아직 캡처가 없습니다';
    list.append(d); return;
  }
  let top = 0, last = '';
  const ordered = selecting || trash() ? assets : [...groupHits.values()];
  for (const a of ordered) {
    const d = new Date(a.createdAt);
    const date = d.getFullYear()+'년 '+(d.getMonth()+1)+'월 '+d.getDate()+'일';
    if (last !== date) { rows.push({top,date}); top += 29; last = date; }
    rows.push({top,a}); top += 81;
  }
  const spacer = document.createElement('div');
  spacer.style.height = top+'px'; list.append(spacer);
  drawRows();
}
function drawRows() {
  if (!rows.length) return;
  const list = $('list');
  let start=0, end=rows.length;
  while (start < end) {
    const mid = (start+end)>>1;
    if (rows[mid].top < list.scrollTop-245) start = mid+1; else end=mid;
  }
  end=start;
  while (end < rows.length && rows[end].top < list.scrollTop+list.clientHeight+245) end++;
  if (listRange===start+'-'+end) return;
  listRange = start+'-'+end;
  while (list.children.length>1) list.lastChild.remove();
  for (const {top,date,a} of rows.slice(start,end)) {
    const el = document.createElement('div');
    el.style.top=top+'px';
    if (date) { el.className='day'; el.textContent=date; list.append(el); continue; }
    el.className = 'item'; el.dataset.id=a.id;
    el.draggable = !selecting && !trash() && canShare(a);
    if (selecting) {
      const ck=document.createElement('input');ck.type='checkbox';ck.className='ck';ck.tabIndex=-1;el.append(ck);
    }
    const img = document.createElement('img');
    img.src=a.thumbUrl; img.alt=''; img.draggable=false;
    const t=document.createElement('div');t.className='t';
    const n=document.createElement('div');n.className='n';
    n.textContent=(a.favorite?'★ ':'') + a.name; n.title=a.name;
    const count=families.get(a.sourceId||a.id)?.length||1;
    const m=document.createElement('div');m.className='m';
    m.textContent=a.width+'×'+a.height+' · '+new Date(a.createdAt).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'});
    const extra=document.createElement('div');extra.className='m';
    extra.textContent=[a.partial?'부분 캡처':'',a.hasDraft?'임시 저장':'',a.reviewed?'검토됨':'',
      count>1 && !selecting ? count+'개 버전':'',a.folder,...(a.tags||[]).map(s=>'#'+s)].filter(Boolean).join(' · ');
    t.append(n,m,extra);el.append(img,t);
    el.addEventListener('click',e=>{
      if (selecting) { toggleCheck(a.id,e.shiftKey); return; }
      selectedId=a.id;syncRows();renderViewer();
    });
    el.addEventListener('dblclick',()=>{if(!selecting && !trash()) copyCurrent();});
    el.addEventListener('dragstart',e=>{e.preventDefault();if(el.draggable)snap.drag(a.id);});
    list.append(el);
  }
  syncRows();
}
function syncRows() {
  for (const el of $('list').querySelectorAll('.item')) {
    const id=el.dataset.id;
    el.classList.toggle('sel',id===selectedId && !selecting);
    el.classList.toggle('chk',checked.has(id));
    const ck=el.querySelector('.ck');if(ck)ck.checked=checked.has(id);
  }
}
$('list').addEventListener('scroll',drawRows);
new ResizeObserver(drawRows).observe($('list'));
function canShare(a) { return a && !a.deletedAt && (!$('privacy').checked || a.reviewed); }
function renderVersions(a) {
  const bar = $('versionBar');bar.replaceChildren();
  if (a.partial) {const b = document.createElement('strong');b.textContent='부분 캡처 · '+a.partial;bar.append(b);}
  const versions = families.get(a.sourceId||a.id) || [];
  if (versions.length>1) for (const v of [...versions].reverse()) {
    const b=document.createElement('button');b.className='mini'+(a.id===v.id?' on':'');
    b.textContent=v.sourceId===v.id?'원본':v.name;
    b.title=v.name;
    b.onclick=()=>{selectedId=v.id;resetFilters();if (v.deletedAt) $('scope').value='trash';filterList();};
    bar.append(b);
  }
  if (versions.length>1 && !trash() && a.id!==versions[0].id) {
    const b=document.createElement('button');b.className='mini primary';b.textContent='이 버전 복원';
    b.title='이 버전을 새 편집본으로 보관합니다';
    b.onclick=async()=>{await refresh(await snap.restoreVersion(a.id));toast('이 버전을 새 편집본으로 복원했습니다.');};
    bar.prepend(b);
  }
  if (a.hasDraft && !trash()) {
    const b=document.createElement('button');b.className='mini';b.textContent='임시 편집 열기';b.onclick=()=>$('edit').click();bar.append(b);
  }
  if (!trash() && !canShare(a)) bar.append('보호 모드 · 편집에서 가림을 확인한 뒤 공유하세요.');
  bar.hidden=!bar.childNodes.length;
}
for (const id of ['scope','folderFilter','query']) $(id).addEventListener('input',()=>{
  selecting=false;checked.clear();$('list').scrollTop=0;filterList();
});

/* 여러 개 선택 / 삭제 */
function updateSelBar() {
  $('selBar').hidden = !selecting;
  $('selMode').hidden = selecting;
  $('selCount').textContent = `${checked.size}개 선택`;
  $('selDel').disabled = $('selMore').disabled = !checked.size;
  $('selDel').textContent = trash() ? '영구 삭제' : '삭제';
  $('selMore').textContent = trash() ? '복원' : '작업';
  $('itemActions').hidden = selecting || !assets.length;
  $('selAll').checked = assets.length > 0 && checked.size === assets.length;
}
function setSelecting(on) {
  selecting = on;
  checked.clear();
  lastChecked = null;
  updateSelBar();
  renderList();
}
function toggleCheck(id, range) {
  if (range && lastChecked && lastChecked !== id) {
    const a = assets.findIndex((x) => x.id === lastChecked), b = assets.findIndex((x) => x.id === id);
    if (a >= 0 && b >= 0) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) checked.add(assets[i].id);
  } else if (checked.has(id)) checked.delete(id);
  else checked.add(id);
  lastChecked = id;
  updateSelBar();syncRows();
}
$('selMode').addEventListener('click', () => setSelecting(true));
$('selCancel').addEventListener('click', () => setSelecting(false));
$('selAll').addEventListener('change', (e) => {
  checked.clear();
  if (e.target.checked) for (const a of assets) checked.add(a.id);
  updateSelBar();syncRows();
});
$('selDel').addEventListener('click',()=>removeItems([...checked]));
async function undoRemoval() {
  if (!lastRemoved.length) return;
  const ids=lastRemoved;
  await snap.change(ids,'restore');
  lastRemoved=[]; await refresh(ids[0]);toast('복원했습니다.');
}
async function removeItems(ids) {
  if (!ids.length) return;
  const purge=trash();
  if (purge && !confirm(ids.length+'개를 영구 삭제할까요? 이 작업은 되돌릴 수 없습니다.')) return;
  if (!purge && ids.length>1 && !confirm(ids.length+'개를 휴지통으로 옮길까요?')) return;
  const index=assets.findIndex(a=>a.id===selectedId);
  if (removing) return;
  removing=true;
  try {
    const n=await snap.change(ids,purge?'purge':'trash');
    const removed=new Set(ids);
    selecting=false;checked.clear();
    selectedId=assets.find((a,i)=>i>=index && !removed.has(a.id))?.id;
    await refresh();
    if (!purge) {lastRemoved=ids;toast(n+'개를 휴지통으로 옮겼습니다.',undoRemoval);}
    else {lastRemoved=[];toast(n+'개를 영구 삭제했습니다.');}
  } finally { removing=false; }
}

function renderViewer() {
  const a = current();
  $('empty').hidden = !!a;
  $('viewer').hidden = !a;
  $('ftAsset').hidden = !a;   // 이름·크기 정보는 아래쪽 푸터에 표시
  $('empty').querySelector('.big').textContent=library.length?'표시할 캡처가 없습니다':'캡처를 시작해 보세요';
  if (!a) return;
  for (const id of ['restoreOne','purgeOne']) $(id).hidden=!trash();
  for (const id of ['favorite','organize','del','edit','ocr']) $(id).hidden=trash();
  $('favorite').textContent=a.favorite?'★':'☆';
  $('name').disabled=trash();
  for (const id of ['copy','save','reveal','pinBtn','print']) $(id).disabled=!canShare(a);
  renderVersions(a);
  if ($('preview').getAttribute('src') !== a.url) { setZoom(0); cvFull(false); }
  if ($('preview').getAttribute('src') !== a.url) $('preview').src = a.url;
  if (document.activeElement !== $('name')) $('name').value = a.name;
  $('meta').textContent = `${a.width} × ${a.height} px · ${MODE_LABEL[a.mode] || ''}`;
}

/* 캡처 시작 */
for (const btn of document.querySelectorAll('.modes button')) {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode;
    if (mode === 'window') return openPicker();
    snap.capture(mode, $('delay').value);
  });
}

async function openPicker() {
  const grid = $('winGrid');
  grid.replaceChildren();
  $('picker').hidden = false;
  const wins = await snap.listWindows();
  if (!wins.length) { grid.textContent = '캡처할 수 있는 창이 없습니다'; return; }
  for (const w of wins) {
    const b = document.createElement('button');
    b.className = 'win';
    const img = document.createElement('img');
    img.src = w.thumb;
    img.alt = '';
    const s = document.createElement('span');
    s.textContent = w.name;
    s.title = w.name;
    b.append(img, s);
    b.addEventListener('click', async () => {
      $('picker').hidden = true;
      const r = await snap.captureWindow(w.id);
      if (r.ok) { await refresh(r.select); toast(r.toast); } else toast(r.message);
    });
    grid.append(b);
  }
}
$('pickClose').addEventListener('click', () => ($('picker').hidden = true));
$('picker').addEventListener('click', (e) => { if (e.target === $('picker')) $('picker').hidden = true; });

/* 뷰어 동작 */
$('fit').addEventListener('click', toggleFit);
$('preview').addEventListener('click', toggleFit);
let zoom = 0; // 0 = 맞춤/100% 토글 모드, 그 외 = Ctrl+휠 배율
function setZoom(z) {
  zoom = z;
  const img = $('preview'), cv = $('canvas');
  cv.classList.toggle('zoomed', !!z);
  cv.classList.toggle('full', !!z);
  img.style.width = z ? `${Math.round(img.naturalWidth * z)}px` : '';
  img.style.height = z ? 'auto' : '';
  $('zoomLabel').textContent = z ? `${Math.round(z * 100)}%` : '';
  $('fit').textContent = z || cv.classList.contains('full') ? '맞춤' : '100%';
}
function toggleFit() {
  if (zoom) { setZoom(0); cvFull(false); return; }
  cvFull(!$('canvas').classList.contains('full'));
}
function cvFull(on) {
  $('canvas').classList.toggle('full', on);
  $('fit').textContent = on ? '맞춤' : '100%';
}
$('canvas').addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  const img = $('preview'), cv = $('canvas');
  if (!img.naturalWidth) return;
  const cur = zoom || (cv.classList.contains('full') ? 1 : Math.min(1, img.clientWidth / img.naturalWidth));
  const next = Math.min(8, Math.max(0.05, cur * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
  const r = cv.getBoundingClientRect(), px = e.clientX - r.left + cv.scrollLeft, py = e.clientY - r.top + cv.scrollTop;
  setZoom(next);
  cv.scrollLeft = px * (next / cur) - (e.clientX - r.left);
  cv.scrollTop = py * (next / cur) - (e.clientY - r.top);
}, { passive: false });
async function copyCurrent() {
  if (!canShare(current())) return toast('검토한 편집본만 복사할 수 있습니다.');
  toast(await snap.copy(selectedId) ? '클립보드에 복사했습니다' : '클립보드에 복사하지 못했습니다');
}
$('copy').addEventListener('click',copyCurrent);
$('save').addEventListener('click', async () => { if (selectedId && (await snap.save(selectedId))) toast('저장했습니다'); });
$('reveal').addEventListener('click', () => selectedId && snap.reveal(selectedId));
$('print').addEventListener('click', printCurrent);
async function printCurrent() {
  if (!selectedId) return;
  const r = await snap.print(selectedId);
  if (!r || !r.ok) toast('인쇄 미리보기를 열지 못했습니다');
}
$('del').addEventListener('click', deleteCurrent);
async function deleteCurrent() {
  if (selectedId && !selecting && !trash()) await removeItems([selectedId]);
}
$('name').addEventListener('change', async () => {
  if (!selectedId) return;
  await snap.rename(selectedId, $('name').value);
  await refresh();
});
$('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

window.addEventListener('keydown', async (e) => {
  if (e.defaultPrevented || e.isComposing || $('work').open || document.querySelector('.modal:not([hidden])') ||
      !$('storeLock').hidden || $('captureOptions').open || e.target.closest?.('input,select,textarea,[contenteditable]')) return;
  if (e.repeat && e.key === 'Delete') return;
  if (selecting) { if (e.key === 'Escape') setSelecting(false); else if (e.key === 'Delete' && checked.size) $('selDel').click(); return; }
  if (e.key === 'Delete') deleteCurrent();
  if (e.ctrlKey && e.key.toLowerCase()==='z') { e.preventDefault();undoRemoval(); }
  if (e.ctrlKey && e.key.toLowerCase()==='p') { e.preventDefault(); if(canShare(current())) printCurrent(); }
  if (e.ctrlKey && e.key.toLowerCase()==='c' && selectedId) copyCurrent();
});
$('picker').addEventListener('keydown',e=>{ if(e.key==='Escape') $('picker').hidden=true; });
window.addEventListener('keydown',e=>{ if (e.key==='Escape' && !$('work').open) $('picker').hidden=true; });
window.addEventListener('unhandledrejection', e=>toast(e.reason?.message || '작업을 완료하지 못했습니다.'));

/* 설정 / 이벤트 */
$('autoCopy').addEventListener('change', (e) => snap.setSettings({ autoCopy: e.target.checked }));
$('clipOnly').addEventListener('change', (e) => {
  snap.setSettings({ clipOnly: e.target.checked });
  applyPrivacy();
});
snap.onChanged(async (p) => {
  if (p.select || p.reload) await refresh(p.select);
  if (p.progress) $('workMsg').textContent=p.progress.done+' / '+p.progress.total;
  if (p.indexProgress) $('startIndex').textContent='중지 '+p.indexProgress.join('/');
  if (p.indexed) {
    for(const [id,text] of p.indexed) if(byId.has(id)) byId.get(id).ocr=text;
    if ($('query').value) filterList();
  }
  if (p.toast) toast(p.toast);
});

let storeUiInitialized = false;
let storeUiLoading = false;
let storeRetrying = false;
function applyStoreStatus(status) {
  const locked = !status || !status.ready;
  $('storeLock').hidden = !locked;
  $('storeLockError').textContent = status && status.error ? status.error : '';
  $('storeRetry').disabled = storeUiLoading || storeRetrying;
}
async function initializeStoreUi() {
  if (storeUiInitialized || storeUiLoading) return;
  storeUiLoading = true;
  $('storeRetry').disabled = true;
  try {
    const s = await snap.getSettings();
    $('autoCopy').checked = !!s.autoCopy;
    $('clipOnly').checked = !!s.clipOnly;
    $('privacy').checked=!!s.privacy;
    applyPrivacy();
    if (s.panelWidth) $('panel').style.setProperty('--panel-width',s.panelWidth+'px');
    $('panel').hidden=!!s.panelHidden;
    await refresh();
    storeUiInitialized = true;
  } finally {
    storeUiLoading = false;
    $('storeRetry').disabled = false;
  }
}
$('storeRetry').addEventListener('click', async () => {
  storeRetrying = true;
  $('storeRetry').disabled = true;
  try {
    const status = await snap.retryStore();
    applyStoreStatus(status);
    if (status.ready) await initializeStoreUi();
  } catch (error) {
    applyStoreStatus({ ready: false, error: error.message });
  } finally {
    storeRetrying = false;
    $('storeRetry').disabled = false;
  }
});
$('storeQuit').addEventListener('click', () => snap.quitStore());
snap.onStoreStatus((status) => {
  applyStoreStatus(status);
  if (status.ready) initializeStoreUi().catch((error) => applyStoreStatus({ ready: false, error: error.message }));
});
window.addEventListener('DOMContentLoaded',async () => {
  try {
    const status = await snap.getStore();
    applyStoreStatus(status);
    if (status.ready) await initializeStoreUi();
  } catch (error) { applyStoreStatus({ ready: false, error: error.message }); }
});
