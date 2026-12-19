'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const derive = promisify(crypto.scrypt);
const tick = () => new Promise(resolve => setImmediate(resolve));
const MAGIC = Buffer.from('CBPACK02');
const MAX_RECORD = 512 * 1024 * 1024;

async function atomicOutput(file, write) {
  const tmp = path.join(path.dirname(file), '.capturebox-' + crypto.randomUUID() + '.tmp');
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    await write(fd);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, file);
  } catch (e) {
    if (fd !== undefined) fs.closeSync(fd);
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

function integer(n) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(n);
  return buf;
}

function keyFor(password, salt) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 512) throw new Error('백업 암호는 10~512자로 입력하세요.');
  return derive(password, salt, 32, { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
}

// One authenticated record per image. The manifest specifies exact order and count.
// Each archive has a fresh salt and key. Record numbers are unique within that key.
async function writeBackup(file, password, assets, readImage, progress = () => {}) {
  const salt = crypto.randomBytes(32);
  const key = await keyFor(password, salt);
  try {
    await atomicOutput(file, async fd => {
      fs.writeFileSync(fd, Buffer.concat([MAGIC, salt]));
      function record(n, data) {
        if (!data.length || data.length > MAX_RECORD) throw new Error('백업 항목 크기 한도를 초과했습니다.');
        const cipher = crypto.createCipheriv('aes-256-gcm', key, Buffer.concat([MAGIC, integer(n)]));
        cipher.setAAD(Buffer.concat([MAGIC, integer(n), integer(data.length)]));
        for (const buf of [integer(data.length), cipher.update(data), cipher.final(), cipher.getAuthTag()]) fs.writeFileSync(fd, buf);
      }
      record(0, Buffer.from(JSON.stringify(assets)));
      for (let i = 0; i < assets.length; i++) {
        record(i + 1, readImage(assets[i].id));
        progress(i + 1, assets.length);
        await tick();
      }
    });
  } finally { key.fill(0); }
}

async function readBackup(file, password, parse, receive) {
  const fd = fs.openSync(file, 'r');
  let key;
  try {
    const total = fs.fstatSync(fd).size;
    let pos = 0;
    const take = n => {
      if (!n || n > MAX_RECORD || pos + n > total) throw new Error('백업 파일이 손상되었거나 잘렸습니다.');
      const bytes = Buffer.allocUnsafe(n);
      for (let done = 0; done < n;) {
        const read = fs.readSync(fd, bytes, done, n - done, pos);
        if (!read) throw new Error('백업 파일을 읽지 못했습니다.');
        done += read;
        pos += read;
      }
      return bytes;
    };
    if (!take(MAGIC.length).equals(MAGIC)) throw new Error('CaptureBox 2 백업 파일이 아닙니다.');
    key = await keyFor(password, take(32));
    const record = n => {
      const len = take(4);
      const data = take(len.readUInt32BE());
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.concat([MAGIC, integer(n)]));
      decipher.setAAD(Buffer.concat([MAGIC, integer(n), len]));
      decipher.setAuthTag(take(16));
      try { return Buffer.concat([decipher.update(data), decipher.final()]); }
      catch { throw new Error('백업 암호가 틀렸거나 파일이 손상되었습니다.'); }
    };
    const manifest = parse(record(0), '백업 목록');
    for (let i = 0; i < manifest.length; i++) {
      await receive(manifest[i], record(i + 1), manifest, i);
      await tick();
    }
    if (pos !== total) throw new Error('백업 파일 길이가 올바르지 않습니다.');
    return manifest;
  } finally { if (key) key.fill(0); fs.closeSync(fd); }
}

function exportName(name, i, format) {
  const base = String(name || 'CaptureBox').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').slice(0, 120).replace(/[. ]+$/, '');
  return String(i + 1).padStart(3, '0') + '-' + base + '.' + format;
}

// PDF 1.4, one JPEG per page. Write directly so long batches don't have to fit in memory.
async function exportPDF(file, assets, jpeg, progress = () => {}) {
  if (!assets.length) throw new Error('이미지를 선택하세요.');
  await atomicOutput(file, async fd => {
    const offsets = [0];
    let position = 0;
    const put = content => {
      const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content, 'ascii');
      fs.writeFileSync(fd, bytes);
      position += bytes.length;
    };
    function object(n, dict, bytes) {
      offsets[n] = position;
      put(n + ' 0 obj\n<< ' + dict + (bytes ? ' /Length ' + bytes.length : '') + ' >>\n');
      if (bytes) { put('stream\n'); put(bytes); put('\nendstream\n'); }
      put('endobj\n');
    }
    put('%PDF-1.4\n');
    object(1, '/Type /Catalog /Pages 2 0 R');
    object(2, '/Type /Pages /Count ' + assets.length + ' /Kids [' + assets.map((_, i) => (3 + i * 3) + ' 0 R').join(' ') + ']');
    for (const [i, a] of assets.entries()) {
      const id = 3 + 3 * i;
      const [w, h] = a.width > a.height ? [842, 595] : [595, 842];
      const k = Math.min((w - 32) / a.width, (h - 32) / a.height);
      const x = a.width * k, y = a.height * k;
      object(id, '/Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h + '] /Resources << /XObject << /Im ' + (id + 2) + ' 0 R >> >> /Contents ' + (id + 1) + ' 0 R');
      const matrix = [x, 0, 0, y, (w - x) / 2, (h - y) / 2].map(n => n.toFixed(3)).join(' ');
      object(id + 1, '', Buffer.from('q ' + matrix + ' cm /Im Do Q'));
      object(id + 2, '/Type /XObject /Subtype /Image /Width ' + a.width + ' /Height ' + a.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', jpeg(a.id));
      progress(i + 1, assets.length);
      await tick();
    }
    const xref = position;
    put('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
    for (const off of offsets.slice(1)) put(String(off).padStart(10, '0') + ' 00000 n \n');
    put('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
  });
}

module.exports = { writeBackup, readBackup, exportName, exportPDF };
