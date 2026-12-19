'use strict';

const crypto = require('node:crypto');

const types = new Set(['rect','ellipse','arrow','line','highlight','step','text','mosaic','blur','mask']);

function validateProject(project, source) {
  const crop = project?.crop;
  if (!source || project.sourceId !== source.id || source.project || !crop ||
      ![crop.x,crop.y,crop.w,crop.h].every(Number.isInteger) || crop.x < 0 || crop.y < 0 ||
      crop.w < 1 || crop.h < 1 || crop.x + crop.w > source.width || crop.y + crop.h > source.height ||
      !Array.isArray(project.shapes) || project.shapes.length > 10000) throw new Error('편집 원본 또는 자르기 범위를 확인하세요.');
  for (const shape of project.shapes) {
    const coords = [shape.x1,shape.y1];
    if (!['step','text'].includes(shape.t)) coords.push(shape.x2,shape.y2);
    if (!types.has(shape.t) || coords.some(v => !Number.isFinite(v) || Math.abs(v) > 1e6) ||
        (shape.t === 'text' && typeof shape.text !== 'string') ||
        (shape.size !== undefined && (!Number.isFinite(shape.size) || shape.size < 1 || shape.size > 400)) ||
        (shape.w !== undefined && ![2,4,8,14].includes(shape.w))) throw new Error('주석 정보가 올바르지 않습니다.');
  }
  return project;
}

function updateLibrary(assets, ids, action, payload = {}) {
  const wanted = new Set(ids);
  const selected = assets.filter(a => wanted.has(a.id));
  if (action === 'purge') {
    if (selected.some(a => !a.deletedAt)) throw new Error('휴지통에 있는 캡처만 영구 삭제할 수 있습니다.');
    const kept = assets.filter(a => !wanted.has(a.id));
    if (kept.some(a => wanted.has(a.project?.sourceId) || wanted.has(a.draft?.sourceId))) {
      throw new Error('편집본에서 사용하는 원본입니다. 연결된 편집본도 함께 삭제하거나 원본을 복원하세요.');
    }
    return kept;
  }
  const now = Date.now();
  return assets.map(a => {
    if (!wanted.has(a.id)) return a;
    const next = { ...a };
    switch (action) {
      case 'trash': next.deletedAt = now; break;
      case 'restore': delete next.deletedAt; break;
      case 'organize':
        if (typeof payload.favorite === 'boolean') next.favorite = payload.favorite;
        if (typeof payload.folder === 'string') next.folder = payload.folder.trim().slice(0, 60);
        if (Array.isArray(payload.tags)) next.tags = [...new Set(payload.tags.map(v => String(v).trim().slice(0,40)).filter(Boolean))].slice(0,32);
        break;
      default: throw new Error('지원하지 않는 보관함 작업입니다.');
    }
    return next;
  });
}

function privacyCandidates(lines) {
  const rules = [
    ['이메일', /[a-z0-9가-힣._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i],
    ['주민등록번호', /(?:^|\D)\d{6}[-–]?[1-8]\d{6}(?!\d)/],
    ['전화번호', /(?:^|\D)(?:\+82[-.]?0?|0)(?:1[016789]|2|[3-6]\d|70)[-.]?\d{3,4}[-.]?\d{4}(?!\d)/],
  ];
  return lines.flatMap(line => {
    const text = line.text.normalize('NFKC').replace(/\s+/g,'');
    const labels = rules.filter(([,re]) => re.test(text)).map(([name]) => name);
    if (!labels.length) return [];
    const {x,y,w,h} = line;
    return [{x,y,w,h,label:labels.join(' · '),text:line.text}];
  });
}

// Always allocate fresh IDs. Restores never replace a capture or bind an edit to a local original.
function remapBackup(manifest) {
  const ids = new Map(manifest.map(a => [a.id, crypto.randomUUID().replaceAll('-', '')]));
  const byId = new Map(manifest.map(a => [a.id,a]));
  return manifest.map(a => {
    if (!Number.isFinite(a.createdAt) || typeof a.name !== 'string' || !Number.isInteger(a.width) || !Number.isInteger(a.height) ||
        (a.tags && (!Array.isArray(a.tags) || a.tags.some(t => typeof t !== 'string'))) ||
        (a.folder && typeof a.folder !== 'string') || (a.ocr && typeof a.ocr !== 'string')) throw new Error('백업 목록이 올바르지 않습니다.');
    const next = {...a, id:ids.get(a.id)};
    for (const field of ['project','draft']) {
      const p = a[field];
      if (!p) continue;
      validateProject(p,byId.get(p.sourceId));
      if (p.sourceId !== (a.project?.sourceId || a.id)) throw new Error('원본 연결이 잘못되었습니다.');
      next[field] = {...p,sourceId:ids.get(p.sourceId)};
    }
    return next;
  });
}

module.exports = {validateProject, updateLibrary, privacyCandidates, remapBackup};
