'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Stitcher } = require('../stitch');
const { validateProject, updateLibrary, privacyCandidates, remapBackup } = require('../library');
const { readBackup, writeBackup, exportPDF, exportName } = require('../exchange');

const source = {id:'source01',width:640,height:320,name:'테스트',createdAt:123456};
const project = {sourceId:source.id,crop:{x:20,y:10,w:520,h:255},shapes:[{t:'text',x1:18,y1:20,text:'주석',size:24}]};
const edit = {...source,id:'edited01',width:520,height:255,project};
function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cb-v2-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return path.join(dir,'out');
}

test('deletion is reversible and original images cannot be purged under an edit',()=>{
  let list=updateLibrary([source,edit],[source.id],'trash');
  assert.ok(list[0].deletedAt);assert.equal(list[1].deletedAt,undefined);
  assert.throws(()=>updateLibrary(list,[source.id],'purge'));
  assert.deepEqual(updateLibrary(list,[source.id],'restore'),[source,edit]);
  list=updateLibrary(list,[edit.id],'trash');
  assert.deepEqual(updateLibrary(list,[edit.id,source.id],'purge'),[]);
});
test('validated edits, drafts and tags keep their source after import',()=>{
  assert.throws(()=>validateProject({...project,crop:{x:0,y:0,w:641,h:1}},source));
  assert.throws(()=>validateProject({...project,shapes:[{t:'line',x1:NaN}]},source));
  const list=updateLibrary([{...source,draft:project},edit],[source.id],'organize',{tags:['x','x',' y '],favorite:true});
  const [a,b]=remapBackup(list);
  assert.deepEqual(a.tags,['x','y']);assert.ok(a.favorite);
  assert.equal(a.draft.sourceId,a.id);assert.equal(b.project.sourceId,a.id);assert.notEqual(a.id,source.id);
  assert.deepEqual(b.project.shapes,project.shapes);
  assert.throws(()=>remapBackup([edit]));
});
test('sensitive line detection accepts spaces and Korean telephone formats',()=>{
  const lines=['테스트@example.org','test @ example.org','010 - 1234 - 5678','900101-1234567','기타','02 123 4567'].map((text,i)=>({x:2,y:i,w:200,h:20,text}));
  const results=privacyCandidates(lines);
  assert.deepEqual(results.map(x=>x.y),[0,1,2,3,5]);
});
test('authenticated backup • order, wrong password, corruption and incomplete files',async t=>{
  const file=fixture(t),password='not-a-real-password',manifest=[source,edit];
  const bytes=id=>Buffer.from('sample '+id);
  await writeBackup(file,password,manifest,bytes);
  const original=fs.readFileSync(file);
  assert.ok(!original.includes('source01')&&!original.includes('주석'));
  const restored=[];
  const parse=data=>JSON.parse(data.toString());
  const decoded=await readBackup(file,password,parse,async(a,b)=>restored.push(b));
  assert.deepEqual(decoded,manifest);assert.deepEqual(restored,manifest.map(a=>bytes(a.id)));
  await assert.rejects(readBackup(file,'another-password',parse,()=>{}),/암호/);
  for (const changed of [original.subarray(0,-1),Buffer.concat([original,Buffer.alloc(1)])]) {
    fs.writeFileSync(file,changed);
    await assert.rejects(readBackup(file,password,parse,()=>{}));
  }
  original[original.length-2]^=5;fs.writeFileSync(file,original);
  await assert.rejects(readBackup(file,password,parse,()=>{}),/암호/);
  await assert.rejects(writeBackup(file,password,manifest,()=>{throw Error('disk');}));
  assert.deepEqual(fs.readFileSync(file),original);
});
test('PDF has one valid cross-reference entry per object and respects selected order',async t=>{
  const file=fixture(t),order=[];
  await exportPDF(file,[edit,source],id=>{order.push(id);return Buffer.from('jpg');});
  const text=fs.readFileSync(file,'latin1');
  assert.match(text,/\/Count 2/);assert.deepEqual(order,[edit.id,source.id]);
  const offset=Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(offset,offset+4),'xref');
  const rows=text.slice(offset).split('\n').slice(3,11);
  for(const [i,row] of rows.entries())assert.ok(text.slice(Number(row.slice(0,10))).startsWith((i+1)+' 0 obj'));
  assert.equal(exportName('a/b:c',2,'png'),'003-a-b-c.png');
});
test('fixed heading and footer appear only once even across split boundaries',()=>{
  const width=64,height=500,stride=width*4;
  const data=require('node:crypto').randomBytes(stride*1700);
  const head=Buffer.alloc(48*stride,99),foot=Buffer.alloc(22*stride,155);
  function frame(top) {
    return {width,height,data:Buffer.concat([head,data.subarray(top*stride,(top+430)*stride),foot])};
  }
  const results=[];
  const st=new Stitcher(frame(0),{maxHeight:920,onSplit:part=>results.push(part.data)});
  for (const top of [280,560,840,1120,1270]) assert.equal(st.add(frame(top)).status,'added');
  assert.equal(st.add(frame(1270)).status,'end');
  results.push(st.result().data);
  assert.ok(results.length>1);
  assert.ok(Buffer.concat(results).equals(Buffer.concat([head,data,foot])));
});
test('30,200px output splits without lost or duplicated rows',()=>{
  const width=12,height=500,stride=width*4;
  const page=require('node:crypto').randomBytes(30200*stride);
  const frame=y=>({width,height,data:page.subarray(y*stride,(y+height)*stride)});
  const parts=[];
  const st=new Stitcher(frame(0),{onSplit:part=>parts.push(part.data)});
  for(let y=300;y<=29700;y+=300) assert.equal(st.add(frame(y)).shift,300);
  parts.push(st.result().data);
  assert.equal(parts.length,2);assert.ok(Buffer.concat(parts).equals(page));
});
