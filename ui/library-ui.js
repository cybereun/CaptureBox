'use strict';

function applyPrivacy() {
  const on = $('privacy').checked;
  $('autoCopy').disabled = on || $('clipOnly').checked;
  $('clipOnly').disabled = on;
  $('captureOptions').classList.toggle('protected',on);
  $('captureOptions').querySelector('summary').textContent = on ? '보호 모드' : '캡처 옵션';
}
$('privacy').onchange=async()=>{
  const on=$('privacy').checked;
  try { await snap.setSettings({privacy:on}); }
  catch (e) { $('privacy').checked=!on; throw e; }
  applyPrivacy();renderViewer();renderList();
};
document.addEventListener('pointerdown',e=>{
  if (!$('captureOptions').contains(e.target)) $('captureOptions').open=false;
});
$('panelToggle').onclick=()=>{
  const hidden=$('panel').hidden=!$('panel').hidden;
  snap.setSettings({panelHidden:hidden});
};
for (const b of document.querySelectorAll('.actions button,.edbar button')) {
  b.title ||= b.textContent.trim();
  b.setAttribute('aria-label',b.title);
}
$('resizePanel').onpointerdown=e=>e.target.setPointerCapture(e.pointerId);
$('resizePanel').onpointermove=e=>{
  if (e.target.hasPointerCapture(e.pointerId)) $('panel').style.setProperty('--panel-width',(window.innerWidth-e.clientX)+'px');
};
$('resizePanel').onpointerup=()=>snap.setSettings({panelWidth:$('panel').offsetWidth});

function showWork(title, markup, button, action) {
  const dialog=$('work');
  $('workTitle').textContent=title;
  $('workBody').innerHTML=markup; // Static templates only. User and OCR text always use textContent/value.
  $('workMsg').textContent='';
  $('workApply').textContent=button;
  const busy = value => {
    $('workApply').disabled=$('workClose').disabled=value;
    $('workBody').inert=value;
  };
  busy(false);
  dialog.oncancel=e=>{if ($('workApply').disabled) e.preventDefault();};
  dialog.onclose=()=>{ $('workBody').replaceChildren();$('workForm').onsubmit=null; };
  $('workClose').onclick=()=>dialog.close();
  $('workForm').onsubmit=async e=>{
    e.preventDefault();
    if ($('workApply').disabled) return;
    busy(true);$('workMsg').textContent='처리 중…';
    try {
      const result=await action();
      dialog.close();
      if (result) toast(result);
    } catch(err) { $('workMsg').textContent=err.message; }
    finally { busy(false); }
  };
  dialog.showModal();
}
$('favorite').onclick=async()=>{
  await snap.change([selectedId],'organize',{favorite:!current().favorite});
  await refresh();
};
function organize(ids) {
  showWork('폴더와 태그', '<label>폴더<input id="folderName" maxlength="60" list="folders" placeholder="폴더 없음"></label><datalist id="folders"></datalist><label>태그<input id="tags" placeholder="쉼표로 구분"></label>',
    '적용',async()=>{
      await snap.change(ids,'organize',{folder:$('folderName').value,tags:$('tags').value.split(',')});
      await refresh();return '분류를 저장했습니다.';
    });
  for (const option of $('folderFilter').options) if(option.value) $('folders').append(new Option(option.value,option.value));
  const first=byId.get(ids[0]);$('folderName').value=first.folder||'';$('tags').value=(first.tags||[]).join(', ');
}
$('organize').onclick=()=>organize([selectedId]);
async function restoreItems(ids) {
  await snap.change(ids,'restore');
  lastRemoved=[];await refresh(ids[0]);toast(ids.length+'개를 복원했습니다.');
}
$('restoreOne').onclick=()=>restoreItems([selectedId]);
$('purgeOne').onclick=()=>removeItems([selectedId]);

let indexing=false;
$('startIndex').onclick=async()=>{
  if (indexing) {await snap.index(false);return;}
  const count=library.filter(a=>!a.deletedAt && typeof a.ocr!=='string').length;
  if (!count) return toast('모든 캡처의 본문 인식이 끝났습니다.');
  if(!confirm(count+'개 캡처의 글자를 이 PC에서 인식하고 검색용으로 암호화해 보관할까요?\n작업 중 언제든 중지할 수 있습니다.')) return;
  indexing=true;$('startIndex').textContent='중지';
  try {
    const result=await snap.index(true);
    if(result?.failed) toast(result.failed+'개 인식 실패 · 본문 인식으로 다시 시도하세요.');
    else toast('본문 인식 작업을 마쳤습니다.');
    await refresh();
  } finally { indexing=false;$('startIndex').textContent='본문 인식'; }
};

async function mergeImages(ids, horizontal) {
  if (ids.length < 2) throw new Error('두 장 이상 선택하세요.');
  const list=ids.map(id=>byId.get(id));
  if (!list.every(canShare)) throw new Error('보호 모드에서는 검토한 편집본만 합칠 수 있습니다.');
  const width=list.reduce((n,a)=>horizontal?n+a.width:Math.max(n,a.width),0);
  const height=list.reduce((n,a)=>horizontal?Math.max(n,a.height):n+a.height,0);
  if (width>30000 || height>30000 || width*height>50000000) throw new Error('합칠 이미지가 너무 큽니다. 더 적은 수를 선택하세요.');
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
  let x=0,y=0;
  for(const a of list) {
    const image=new Image();image.src=a.url;await image.decode();
    ctx.drawImage(image,x,y);
    if(horizontal)x+=a.width;else y+=a.height;
  }
  const id=await snap.merge(ids,canvas.toDataURL());
  await refresh(id);
  return '합친 이미지를 보관함에 추가했습니다.';
}
$('selMore').onclick=()=>{
  const ids=[...checked];
  if(!ids.length)return;
  if(trash())return restoreItems(ids);
  showWork('선택한 캡처 '+ids.length+'개',
    '<label>작업<select id="batch"><option value="png">PNG 일괄 저장</option><option value="jpg">JPG 일괄 저장</option><option value="pdf">PDF 한 파일로 저장</option><option value="vertical">세로로 이어 붙이기</option><option value="horizontal">가로로 이어 붙이기</option><option value="folder">폴더 이동</option></select></label><input id="batchFolder" placeholder="폴더 이름" maxlength="60" hidden><p>선택한 순서대로 처리합니다. 화살표로 순서를 바꿀 수 있습니다.</p><div id="order"></div>',
    '실행',async()=>{
      const op=$('batch').value;
      if (op==='folder') {
        await snap.change(ids,'organize',{folder:$('batchFolder').value});
        setSelecting(false);await refresh();return '폴더를 변경했습니다.';
      }
      if (['vertical','horizontal'].includes(op)) return mergeImages(ids,op==='horizontal');
      const r=await snap.exchange(op,ids);
      if (r) setSelecting(false);
      return r?.message;
    });
  $('batch').onchange=()=>{$('batchFolder').hidden=$('batch').value!=='folder';};
  function order(){
    $('order').replaceChildren();
    ids.forEach((id,i)=>{
      const row=document.createElement('div');row.className='order';
      const name=document.createElement('span');name.textContent=(i+1)+'. '+byId.get(id).name;row.append(name);
      for (const dir of [-1,1]) {
        const b=document.createElement('button');b.type='button';b.textContent=dir<0?'↑':'↓';b.disabled=!ids[i+dir];b.className='mini';
        b.onclick=()=>{[ids[i+dir],ids[i]]=[ids[i],ids[i+dir]];const top=$('workBody').scrollTop;order();$('workBody').scrollTop=top;};row.append(b);
      }
      $('order').append(row);
    });
  }
  order();
};

for (const [id,op] of [['backup','backup'],['restoreBackup','restore']]) $(id).onclick=()=>{
  const saving=op==='backup';
  showWork(saving?'암호화 백업':'백업 복원',
    (saving?'<p>원본, 편집본, 휴지통, 임시 편집 내용과 검색 정보까지 포함합니다. 암호를 잊으면 복원할 수 없습니다.</p>':'<p>백업의 모든 항목을 추가합니다. 기존 파일은 유지하며 중복 항목도 새로 추가됩니다.</p>')+
    '<label>백업 암호<input id="pass" type="password" autocomplete="off" required minlength="10" maxlength="512" placeholder="10자 이상"></label>'+
    (saving?'<label>암호 확인<input id="again" type="password" autocomplete="off" required></label>':''),
    saving?'백업 저장':'파일 선택',async()=>{
      if(saving && $('pass').value!==$('again').value)throw new Error('암호가 일치하지 않습니다.');
      const r=await snap.exchange(op,[],$('pass').value);
      if(r?.reload){resetFilters();await refresh();$('settings').hidden=true;}
      return r?.message;
    });
};

// Hidden layers must not receive keyboard activation from a dialog or editor.
const layers = [...document.querySelectorAll('#storeLock,.modal')];
function focusLayer() {
  const visible = layers.findLast(el=>!el.hidden);
  for (const el of document.querySelectorAll('body > header,body > main,body > footer,#updCard,.modal')) {
    if (el.id==='editor') continue;
    el.inert=!!visible && el!==visible;
  }
  if (visible) $('captureOptions').open=false;
}
const layerWatch=new MutationObserver(focusLayer);
for(const layer of layers) layerWatch.observe(layer,{attributes:true,attributeFilter:['hidden']});
focusLayer();
