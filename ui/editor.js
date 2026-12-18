'use strict';
/* 편집기: 사각/원/선/화살표/문자/자르기 + 실행 취소. 저장 시 새 에셋으로 추가. */
(() => {
  const $ = (id) => document.getElementById(id);
  const cv = $('edCanvas'), ctx = cv.getContext('2d');
  let base = null;          // 현재 바탕(자르기 후 갱신) – canvas
  let shapes = [];
  let undo = [], redo = [];
  let tool = 'rect', draft = null, cropRect = null, baseId = null, textInput = null;
  let sel = -1, drag = null;   // 선택된 주석 / 이동 중 정보
  let editing = -1;            // 다시 수정 중인 글자의 번호 (-1 = 새 글자)
  const style = { bold: true, italic: false, underline: false, strike: false, outline: false };
  const fontSelect = $('edFont');
  let fontsReady;

  function loadEditorFonts() {
    if (fontsReady) return fontsReady;
    fontsReady = Promise.all(Array.from(fontSelect.options, async (option) => {
      if (!option.value) return;
      try {
        for (const weight of [400, 700]) {
          const faces = await document.fonts.load(`${weight} 28px "${option.value}"`);
          if (!faces.length) throw new Error('Font face missing');
        }
      } catch (error) {
        option.disabled = true;
        console.warn(`Cannot load editor font ${option.value}`, error);
      }
    }));
    return fontsReady;
  }

  const snap0 = () => ({ base, shapes: JSON.parse(JSON.stringify(shapes)) });
  function pushUndo() { undo.push(snap0()); redo = []; sync(); }
  function restore(st) { sel = -1; base = st.base; shapes = st.shapes; cv.width = base.width; cv.height = base.height; fit(); draw(); sync(); }
  // 캔버스 표시 크기: 원본 크기, 단 스테이지 너비를 넘으면 맞춤(비율 유지)
  function fit() {
    const avail = Math.max(100, $('edStage').clientWidth - 32);
    cv.style.width = `${Math.min(cv.width, avail)}px`;
    cv.style.height = 'auto';
  }
  window.addEventListener('resize', () => { if (!$('editor').hidden) fit(); });
  function sync() { $('edUndo').disabled = !undo.length; $('edRedo').disabled = !redo.length; }

  /* 모자이크/블러: 바탕 이미지의 해당 영역을 가린다 (바탕 위에서 매번 다시 계산) */
  function drawObscure(c, s) {
    const x = Math.min(s.x1, s.x2), y = Math.min(s.y1, s.y2), w = Math.abs(s.x2 - s.x1), h = Math.abs(s.y2 - s.y1);
    if (w < 2 || h < 2) return;
    c.save();
    c.beginPath(); c.rect(x, y, w, h); c.clip();
    if (s.t === 'mosaic') {
      const bs = 6 + s.w * 2, sw = Math.max(1, Math.ceil(w / bs)), sh = Math.max(1, Math.ceil(h / bs));
      const t = document.createElement('canvas'); t.width = sw; t.height = sh;
      t.getContext('2d').drawImage(base, x, y, w, h, 0, 0, sw, sh);
      c.imageSmoothingEnabled = false;
      c.drawImage(t, 0, 0, sw, sh, x, y, sw * bs, sh * bs);
    } else {
      c.filter = `blur(${4 + s.w * 1.5}px)`;
      c.drawImage(base, 0, 0);
    }
    c.restore();
  }

  function drawShape(c, s) {
    if (s.t === 'mosaic' || s.t === 'blur') { drawObscure(c, s); return; }
    if (s.t === 'highlight') {
      c.save(); c.globalCompositeOperation = 'multiply'; c.globalAlpha = 0.6; c.fillStyle = s.color;
      c.fillRect(Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1));
      c.restore(); return;
    }
    if (s.t === 'step') {
      const r = s.size * 0.6;
      c.save();
      c.beginPath(); c.arc(s.x1, s.y1, r, 0, Math.PI * 2); c.fillStyle = s.color; c.fill();
      c.lineWidth = Math.max(2, r * 0.12); c.strokeStyle = '#fff'; c.stroke();
      c.fillStyle = '#fff'; c.font = `800 ${Math.round(r * 1.15)}px "Segoe UI","Malgun Gothic",sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(s.n), s.x1, s.y1 + r * 0.06);
      c.restore(); return;
    }
    c.strokeStyle = c.fillStyle = s.color; c.lineWidth = s.w; c.lineCap = c.lineJoin = 'round';
    if (s.t === 'rect') c.strokeRect(Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1));
    else if (s.t === 'ellipse') {
      c.beginPath();
      c.ellipse((s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2, Math.abs(s.x2 - s.x1) / 2, Math.abs(s.y2 - s.y1) / 2, 0, 0, Math.PI * 2);
      c.stroke();
    } else if (s.t === 'line' || s.t === 'arrow') {
      c.beginPath(); c.moveTo(s.x1, s.y1); c.lineTo(s.x2, s.y2); c.stroke();
      if (s.t === 'arrow') {
        const a = Math.atan2(s.y2 - s.y1, s.x2 - s.x1), h = Math.max(12, s.w * 4);
        c.beginPath();
        c.moveTo(s.x2, s.y2);
        c.lineTo(s.x2 - h * Math.cos(a - Math.PI / 6), s.y2 - h * Math.sin(a - Math.PI / 6));
        c.lineTo(s.x2 - h * Math.cos(a + Math.PI / 6), s.y2 - h * Math.sin(a + Math.PI / 6));
        c.closePath(); c.fill();
      }
    } else if (s.t === 'text') {
      c.save();
      c.font = fontOf(s); c.textBaseline = 'top';
      const lines = s.text.split('\n'), lh = s.size * 1.2;
      const widths = lines.map((l) => c.measureText(l).width);
      if (s.bg) {
        const w = Math.max(...widths), pad = s.size * 0.25;
        c.fillStyle = s.bg; c.fillRect(s.x1 - pad, s.y1 - pad, w + pad * 2, lines.length * lh + pad * 2 - (lh - s.size));
        c.fillStyle = s.color;
      }
      lines.forEach((ln, i) => {
        const y = s.y1 + i * lh;
        if (s.outline) {   // 외곽선: 글자색이 밝으면 검정, 어두우면 흰색
          c.strokeStyle = isLight(s.color) ? '#000' : '#fff';
          c.lineWidth = Math.max(2, s.size * 0.16); c.lineJoin = 'round';
          c.strokeText(ln, s.x1, y);
        }
        c.fillText(ln, s.x1, y);
        const t = Math.max(1, s.size * (s.bold ? 0.08 : 0.055));
        if (s.underline && widths[i]) c.fillRect(s.x1, y + s.size * 1.08, widths[i], t);
        if (s.strike && widths[i]) c.fillRect(s.x1, y + s.size * 0.6, widths[i], t);
      });
      c.restore();
    }
  }
  const fontFamilyOf = (s) => `${s.font ? `"${s.font}", ` : ''}"Malgun Gothic", sans-serif`;
  const fontOf = (s) => `${s.italic ? 'italic ' : ''}${s.bold ? 700 : 400} ${s.size}px ${fontFamilyOf(s)}`;
  const isLight = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 160; };

  /* 선택/이동용 경계와 적중 검사 */
  function bounds(s) {
    if (s.t === 'step') { const r = s.size * 0.6; return { x: s.x1 - r, y: s.y1 - r, w: r * 2, h: r * 2 }; }
    if (s.t === 'text') {
      ctx.save(); ctx.font = fontOf(s);
      const lines = s.text.split('\n');
      const pad = s.bg ? s.size * 0.25 : 0;
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + (s.italic ? s.size * 0.2 : 0);
      ctx.restore();
      return { x: s.x1 - pad, y: s.y1 - pad, w: w + pad * 2, h: lines.length * s.size * 1.2 + pad * 2 };
    }
    return { x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2), w: Math.abs(s.x2 - s.x1), h: Math.abs(s.y2 - s.y1) };
  }
  const segDist = (px, py, x1, y1, x2, y2) => {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2)) : 0;
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  };
  function hits(s, p) {
    const tol = Math.max(10 * cv.width / Math.max(1, cv.clientWidth), (s.w || 0) / 2 + 4);
    const b = bounds(s);
    if (s.t === 'step') return Math.hypot(p.x - s.x1, p.y - s.y1) <= s.size * 0.6 + 4;
    if (s.t === 'highlight' || s.t === 'mosaic' || s.t === 'blur') return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
    if (s.t === 'text') return p.x >= b.x - 4 && p.x <= b.x + b.w + 4 && p.y >= b.y - 4 && p.y <= b.y + b.h + 4;
    if (s.t === 'line' || s.t === 'arrow') return segDist(p.x, p.y, s.x1, s.y1, s.x2, s.y2) <= tol;
    if (s.t === 'rect') {
      const inOuter = p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol;
      const inInner = p.x > b.x + tol && p.x < b.x + b.w - tol && p.y > b.y + tol && p.y < b.y + b.h - tol;
      return inOuter && !inInner;
    }
    const a = b.w / 2 + 0.001, h = b.h / 2 + 0.001, nx = (p.x - (b.x + a)) / a, ny = (p.y - (b.y + h)) / h;
    return Math.abs(Math.hypot(nx, ny) - 1) * Math.min(a, h) <= tol;
  }
  const hitTop = (p) => { for (let i = shapes.length - 1; i >= 0; i--) if (hits(shapes[i], p)) return i; return -1; };
  function moveShape(s, dx, dy) { s.x1 += dx; s.y1 += dy; if (s.x2 !== undefined) { s.x2 += dx; s.y2 += dy; } }

  function draw() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(base, 0, 0);
    shapes.forEach((s, i) => { if (i !== editing) drawShape(ctx, s); });
    if (draft) drawShape(ctx, draft);
    if (sel >= 0 && sel !== editing && shapes[sel]) {
      const b = bounds(shapes[sel]), k = cv.width / Math.max(1, cv.clientWidth), g = 6 * k;
      ctx.save(); ctx.strokeStyle = '#2f6df0'; ctx.lineWidth = 2 * k;
      ctx.setLineDash([8 * k, 6 * k]); ctx.strokeRect(b.x - g, b.y - g, b.w + g * 2, b.h + g * 2); ctx.restore();
    }
    if (cropRect) {
      const r = cropRect;
      ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.5)';
      ctx.fillRect(0, 0, cv.width, r.y); ctx.fillRect(0, r.y + r.h, cv.width, cv.height - r.y - r.h);
      ctx.fillRect(0, r.y, r.x, r.h); ctx.fillRect(r.x + r.w, r.y, cv.width - r.x - r.w, r.h);
      ctx.strokeStyle = '#fff'; ctx.setLineDash([8, 6]); ctx.lineWidth = Math.max(2, cv.width / 600);
      ctx.strokeRect(r.x, r.y, r.w, r.h); ctx.restore();
    }
  }

  const pos = (e) => {
    const r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height };
  };
  const clampPt = (p) => ({ x: Math.min(cv.width, Math.max(0, p.x)), y: Math.min(cv.height, Math.max(0, p.y)) });

  function constrain(s, shift) {
    if (!shift) return;
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1;
    if (['rect', 'ellipse', 'highlight', 'mosaic', 'blur'].includes(s.t)) { const m = Math.max(Math.abs(dx), Math.abs(dy)); s.x2 = s.x1 + Math.sign(dx || 1) * m; s.y2 = s.y1 + Math.sign(dy || 1) * m; }
    else { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), d = Math.hypot(dx, dy); s.x2 = s.x1 + d * Math.cos(a); s.y2 = s.y1 + d * Math.sin(a); }
  }

  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    commitText();
    const p = clampPt(pos(e));
    if (tool === 'text') {
      const i = hitTop(p);
      if (i >= 0 && shapes[i].t === 'text') editText(i); else startText(p);
      return;
    }
    cv.setPointerCapture(e.pointerId);
    if (tool === 'select') {
      sel = hitTop(p);
      if (sel >= 0) { drag = { sx: p.x, sy: p.y, orig: JSON.parse(JSON.stringify(shapes[sel])), moved: false }; syncControls(); }
      draw();
      return;
    }
    if (tool === 'step') {
      pushUndo();
      const n = 1 + Math.max(0, ...shapes.filter((x) => x.t === 'step').map((x) => x.n));
      shapes.push({ t: 'step', x1: p.x, y1: p.y, n, size: sizeValue(), color: $('edColor').value });
      draw();
      return;
    }
    if (tool === 'crop') { cropRect = { x: p.x, y: p.y, w: 0, h: 0, ox: p.x, oy: p.y }; return; }
    draft = { t: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color: $('edColor').value, w: Number($('edWidth').value) };
  });
  cv.addEventListener('pointermove', (e) => {
    const p = clampPt(pos(e));
    if (drag) {
      const slack = 4 * cv.width / Math.max(1, cv.clientWidth);   // 화면 4px 이내 흔들림은 클릭으로 본다
      if (!drag.moved && Math.hypot(p.x - drag.sx, p.y - drag.sy) < slack) return;
      if (!drag.moved) { pushUndo(); drag.moved = true; }
      shapes[sel] = JSON.parse(JSON.stringify(drag.orig));
      moveShape(shapes[sel], p.x - drag.sx, p.y - drag.sy);
      draw();
    } else if (cropRect && e.buttons) {
      cropRect.x = Math.min(cropRect.ox, p.x); cropRect.y = Math.min(cropRect.oy, p.y);
      cropRect.w = Math.abs(p.x - cropRect.ox); cropRect.h = Math.abs(p.y - cropRect.oy); draw();
    } else if (draft) { draft.x2 = p.x; draft.y2 = p.y; constrain(draft, e.shiftKey); draw(); }
  });
  cv.addEventListener('pointerup', () => {
    if (drag) {
      const clicked = !drag.moved; drag = null;
      if (clicked && sel >= 0 && shapes[sel].t === 'text') editText(sel); else draw();
      return;
    }
    if (draft) {
      const d = draft; draft = null;
      if (Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 3) { pushUndo(); shapes.push(d); }
      draw();
    } else if (cropRect) {
      if (cropRect.w < 4 || cropRect.h < 4) { cropRect = null; draw(); return; }
      applyCrop();
    }
  });

  function applyCrop() {
    const r = cropRect; cropRect = null;
    pushUndo();
    const out = document.createElement('canvas');
    out.width = Math.round(r.w); out.height = Math.round(r.h);
    const c = out.getContext('2d');
    c.drawImage(base, -Math.round(r.x), -Math.round(r.y));
    c.translate(-Math.round(r.x), -Math.round(r.y));
    for (const s of shapes) drawShape(c, s);   // 주석을 바탕에 합쳐서 확정
    base = out; shapes = [];
    cv.width = out.width; cv.height = out.height;
    fit(); draw();
  }

  // 새 글자 또는 기존 글자 수정용 입력칸. Enter 확정, Shift+Enter 줄바꿈, Esc 취소.
  function openInput(pt, value) {
    const inp = document.createElement('textarea');
    inp.className = 'tin'; inp.value = value; inp.rows = 1; inp.wrap = 'off'; inp.spellcheck = false;
    inp._pt = pt;
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing) return;   // 한글 조합 중의 Enter 는 무시
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitText(); }
      else if (e.key === 'Escape') { e.preventDefault(); cancelText(); }
      else if ((e.ctrlKey || e.metaKey) && ['b', 'i', 'u'].includes(e.key.toLowerCase())) { e.preventDefault(); toggleStyle({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]); }
    });
    inp.addEventListener('input', () => styleInput());
    // 상단의 글자 설정(크기·색·효과)으로 옮겨간 경우에는 입력을 끝내지 않는다
    inp.addEventListener('blur', (e) => { if (!(e.relatedTarget && e.relatedTarget.closest('.textopt'))) commitText(); });
    $('edWrap').append(inp); textInput = inp;
    styleInput();
    setTimeout(() => { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }, 0);
  }
  function styleInput() {
    const inp = textInput; if (!inp) return;
    const s = inp._pt, k = cv.clientWidth / cv.width;
    Object.assign(inp.style, {
      left: `${s.x1 * k}px`, top: `${s.y1 * k}px`, color: s.color, background: s.bg || 'rgba(255,255,255,.35)',
      fontFamily: fontFamilyOf(s), fontSize: `${s.size * k}px`, fontWeight: s.bold ? '700' : '400', fontStyle: s.italic ? 'italic' : 'normal',
      textDecoration: [s.underline ? 'underline' : '', s.strike ? 'line-through' : ''].join(' ').trim() || 'none',
    });
    ctx.save(); ctx.font = fontOf(s);
    const lines = inp.value.split('\n');
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
    ctx.restore();
    inp.style.width = `${Math.max(80, w * k + s.size * k)}px`;
    inp.style.height = `${lines.length * s.size * 1.2 * k + 4}px`;
  }
  function startText(p) {
    editing = -1; sel = -1;
    openInput({ t: 'text', x1: p.x, y1: p.y, size: sizeValue(), font: fontSelect.value, color: $('edColor').value, bg: $('edBgOn').checked ? $('edBg').value : null, ...style }, '');
    draw();
  }
  function editText(i) {
    editing = i; sel = i; syncControls();
    openInput({ ...shapes[i] }, shapes[i].text);
    draw();
  }
  function commitText() {
    const inp = textInput; if (!inp) return;
    textInput = null;
    const i = editing; editing = -1;
    const text = inp.value.replace(/\s+$/, ''), pt = { ...inp._pt, text };
    inp.remove();
    if (i < 0) {                       // 새 글자
      if (text.trim()) { pushUndo(); shapes.push(pt); }
    } else if (!text.trim()) {         // 모두 지우면 삭제
      pushUndo(); shapes.splice(i, 1); sel = -1;
    } else if (JSON.stringify(pt) !== JSON.stringify(shapes[i])) {
      pushUndo(); shapes[i] = pt;
    }
    draw();
  }
  function cancelText() {
    const inp = textInput; if (!inp) return;
    textInput = null; editing = -1;
    inp.remove(); draw();
  }

  const lastColor = {};   // 도구별 마지막 색 (형광펜은 노랑, 나머지는 빨강이 기본)
  function setTool(t) {
    if (tool !== 'select') lastColor[tool] = $('edColor').value;
    if (t !== 'select') $('edColor').value = lastColor[t] || (t === 'highlight' ? '#ffe14d' : '#ff3b30');
    commitText(); cropRect = null; drag = null; if (t !== 'select') sel = -1; tool = t; draw();
    cv.title = t === 'select' || t === 'text' ? '글자를 클릭하면 다시 수정할 수 있어요' : '';
    for (const b of $('edTools').children) b.classList.toggle('on', b.dataset.tool === t);
    cv.style.cursor = t === 'text' ? 'text' : t === 'select' ? 'default' : 'crosshair';
  }
  $('edTools').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTool(b.dataset.tool); });

  /* 선택한 주석의 속성을 상단 컨트롤에 반영 / 컨트롤 변경을 선택한 주석에 적용 */
  function syncControls() {
    const s = shapes[sel]; if (!s) return;
    $('edColor').value = s.color;
    if (s.t === 'step') $('edSize').value = String(s.size);
    else if (s.t === 'text') {
      fontSelect.value = s.font || '';
      $('edSize').value = String(s.size); $('edBgOn').checked = !!s.bg; if (s.bg) $('edBg').value = s.bg;
      for (const k of Object.keys(style)) style[k] = !!s[k];
      showStyle();
    }
    else $('edWidth').value = String(s.w);
  }
  function applyToSel(fn) {
    if (sel < 0 || !shapes[sel]) return;
    pushUndo(); fn(shapes[sel]); draw();
  }
  const sizeValue = () => Math.min(400, Math.max(8, Number($('edSize').value) || 28));
  // 글자 설정 적용: 입력 중이면 입력칸에, 아니면 선택한 주석에
  function applyText(fn) {
    if (textInput) { fn(textInput._pt); styleInput(); }
    else if (sel >= 0 && shapes[sel] && shapes[sel].t === 'text') applyToSel(fn);
  }
  const showStyle = () => { for (const b of $('edStyle').children) { b.classList.toggle('on', style[b.dataset.style]); b.setAttribute('aria-pressed', String(style[b.dataset.style])); } };
  function toggleStyle(k) {
    style[k] = !style[k]; showStyle();
    applyText((s) => { s[k] = style[k]; });
  }
  $('edStyle').addEventListener('mousedown', (e) => e.preventDefault());   // 입력 중인 칸의 커서를 유지
  $('edStyle').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) toggleStyle(b.dataset.style); });
  const colorChange = () => {
    if (textInput) applyText((s) => { s.color = $('edColor').value; });
    else applyToSel((s) => { s.color = $('edColor').value; });
  };
  $('edColor').addEventListener('input', () => { if (textInput) colorChange(); });
  $('edColor').addEventListener('change', colorChange);
  $('edWidth').addEventListener('change', () => applyToSel((s) => { if (s.t !== 'text') s.w = Number($('edWidth').value); }));
  fontSelect.addEventListener('change', () => applyText((s) => { s.font = fontSelect.value; }));
  $('edSize').addEventListener('input', () => { if (textInput) applyText((s) => { s.size = sizeValue(); }); });
  $('edSize').addEventListener('change', () => {
    $('edSize').value = String(sizeValue());
    if (textInput) applyText((s) => { s.size = sizeValue(); });
    else if (sel >= 0 && shapes[sel] && (shapes[sel].t === 'text' || shapes[sel].t === 'step')) applyToSel((s) => { s.size = sizeValue(); });
  });
  const bgChange = () => applyText((s) => { s.bg = $('edBgOn').checked ? $('edBg').value : null; });
  $('edBgOn').addEventListener('change', bgChange);
  $('edBg').addEventListener('change', bgChange);
  const delSel = () => { if (sel < 0) return; pushUndo(); shapes.splice(sel, 1); sel = -1; draw(); };

  const doUndo = () => { commitText(); if (!undo.length) return; redo.push(snap0()); restore(undo.pop()); };
  const doRedo = () => { commitText(); if (!redo.length) return; undo.push(snap0()); restore(redo.pop()); };
  $('edUndo').addEventListener('click', doUndo);
  $('edRedo').addEventListener('click', doRedo);

  function close() { commitText(); sel = -1; drag = null; $('editor').hidden = true; base = null; shapes = []; undo = []; redo = []; draft = cropRect = null; }
  $('edCancel').addEventListener('click', close);
  $('edSave').addEventListener('click', async () => {
    commitText();
    const out = document.createElement('canvas');
    out.width = base.width; out.height = base.height;
    const c = out.getContext('2d'); c.drawImage(base, 0, 0);
    for (const s of shapes) drawShape(c, s);
    const id = await snap.addEdited(baseId, out.toDataURL('image/png'));
    close();
    if (id) { await refresh(id); toast('새 에셋으로 저장했습니다'); } else toast('저장하지 못했습니다');
  });

  window.addEventListener('keydown', (e) => {
    if ($('editor').hidden) return;
    if (e.target.className === 'tin') return;
    if (textInput && e.key === 'Escape') { e.preventDefault(); cancelText(); return; }
    if ((e.ctrlKey || e.metaKey) && ['b', 'i', 'u'].includes(e.key.toLowerCase())) { e.preventDefault(); toggleStyle({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]); return; }
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); doRedo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel >= 0) { e.preventDefault(); delSel(); }
    else if (e.key === 'Escape') { if (cropRect) { cropRect = null; draw(); } else close(); }
    else if (e.key === 'Enter' && cropRect && cropRect.w > 3) applyCrop();
    else if (!e.ctrlKey && !e.altKey && e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') {
      const m = { v: 'select', h: 'highlight', n: 'step', m: 'mosaic', b: 'blur', r: 'rect', o: 'ellipse', l: 'line', a: 'arrow', t: 'text', c: 'crop' }[k];
      if (m) { e.preventDefault(); setTool(m); }
    }
  });

  window.openEditor = async (id) => {
    const fontLoad = loadEditorFonts();
    const url = await snap.getImageData(id);
    if (!url) return;
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    await fontLoad;
    base = document.createElement('canvas');
    base.width = img.naturalWidth; base.height = img.naturalHeight;
    base.getContext('2d').drawImage(img, 0, 0);
    baseId = id; shapes = []; undo = []; redo = []; draft = cropRect = null; sel = -1; drag = null; editing = -1;
    showStyle();
    cv.width = base.width; cv.height = base.height;
    $('editor').hidden = false;
    fit();
    setTool('rect'); sync();
  };
  $('edit').addEventListener('click', () => selectedId && window.openEditor(selectedId));
})();
