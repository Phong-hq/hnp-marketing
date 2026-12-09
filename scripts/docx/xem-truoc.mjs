#!/usr/bin/env node
// Tạo file Word "bản xem trước" cho chủ thương hiệu từ thư mục bài content.
// Dùng: node scripts/docx/xem-truoc.mjs content/<slug>/<ten-brief> [--kenh facebook,blog] [--out <file.docx>]
// Không cần cài gì (Node >= 22). Ảnh .webp/.avif đổi sang PNG bằng ffmpeg nếu có trong PATH.
import fs from 'fs';
import path from 'path';
import os from 'os';
import zlib from 'zlib';
import { execFileSync } from 'child_process';

// ---------- tham số ----------
const args = process.argv.slice(2);
const dir = args.find(a => !a.startsWith('--'));
if (!dir || !fs.existsSync(dir)) { console.error('Cách dùng: node scripts/docx/xem-truoc.mjs content/<slug>/<ten-brief> [--kenh facebook,blog] [--out file.docx]'); process.exit(1); }
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const tenBrief = path.basename(path.resolve(dir));
const kenh = (opt('kenh') || 'facebook,blog').split(',').map(s => s.trim()).filter(Boolean);
const out = opt('out') || path.join(dir, `Xem-truoc-${tenBrief}.docx`);
const BRAND = opt('brand') || 'Thiết bị mạng Hoàng Nam Phát';
const read = f => { const p = path.join(dir, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : null; };

// ---------- markdown ----------
function frontmatter(t) {
  const m = t.match(/^---\n([\s\S]*?)\n---\n?/); const fm = {};
  if (!m) return { fm, body: t };
  for (const l of m[1].split('\n')) { const k = l.match(/^([\w_]+):\s*(.*?)\s*(#.*)?$/); if (k) fm[k[1]] = k[2].replace(/^["']|["']$/g, ''); }
  return { fm, body: t.slice(m[0].length) };
}
const STOP = /^##\s+(SEO|Gợi ý|Ghi chú nguồn|Tự kiểm|Hashtag|Lịch sử|Nguồn|Checklist|Cần chủ thương hiệu|Cần xác nhận)/i;
function postBody(body) {
  const lines = body.split('\n'); let i = lines.findIndex(l => /^##\s+Bài đăng/i.test(l));
  i = i < 0 ? 0 : i + 1; const res = [];
  for (; i < lines.length; i++) { if (STOP.test(lines[i])) break; res.push(lines[i]); }
  return res.join('\n').replace(/<!--[\s\S]*?-->/g, '').trim();
}
function section(t, re) { // các dòng dưới heading khớp re (cùng cấp hoặc tới heading cùng cấp)
  if (!t) return []; const lines = t.split('\n'); const out = [];
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(/^(#+)\s+(.*)/); if (!h || !re.test(h[2])) continue;
    for (let j = i + 1; j < lines.length; j++) { const h2 = lines[j].match(/^(#+)\s/); if (h2 && h2[1].length <= h[1].length) break; if (lines[j].trim()) out.push(lines[j].trim()); }
  }
  return out;
}
function parseTable(lines) {
  const rows = lines.filter(l => l.trim().startsWith('|')).map(l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
  return rows.filter(r => !r.every(c => /^:?-{2,}:?$/.test(c)));
}

// ---------- XML docx ----------
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const FONT = 'Arial';
function run(text, o = {}) {
  const pr = [`<w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/>`];
  // thứ tự theo chuẩn OOXML: rFonts, b, i, color, sz, szCs, u, shd
  if (o.b) pr.push('<w:b/>'); if (o.i) pr.push('<w:i/>');
  if (o.color) pr.push(`<w:color w:val="${o.color}"/>`); if (o.size) pr.push(`<w:sz w:val="${o.size * 2}"/><w:szCs w:val="${o.size * 2}"/>`);
  if (o.u) pr.push('<w:u w:val="single"/>');
  if (o.hl) pr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${o.hl}"/>`);
  return `<w:r><w:rPr>${pr.join('')}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}
function inline(text, base = {}) { // **đậm**, *nghiêng*, `mã`, [chữ](link)
  const re = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|`[^`]+`|(?<![\w*])\*[^*\s][^*]*\*(?!\w))/g; let last = 0, m, xml = '';
  while ((m = re.exec(text))) {
    if (m.index > last) xml += run(text.slice(last, m.index), base);
    const t = m[0];
    if (t.startsWith('**')) xml += run(t.slice(2, -2), { ...base, b: true });
    else if (t.startsWith('[')) { const k = t.match(/\[([^\]]+)\]\(([^)]+)\)/); xml += run(k[1], { ...base, color: '1A5FB4', u: true }); }
    else if (t.startsWith('`')) xml += run(t.slice(1, -1), { ...base, hl: 'EEEEEE' });
    else xml += run(t.slice(1, -1), { ...base, i: true });
    last = m.index + t.length;
  }
  if (last < text.length) xml += run(text.slice(last), base);
  return xml;
}
function para(content, o = {}) {
  const pr = [];
  if (o.style) pr.push(`<w:pStyle w:val="${o.style}"/>`);
  // thứ tự: pStyle, keepNext, pageBreakBefore, pBdr, shd, spacing, ind, jc
  if (o.keep) pr.push('<w:keepNext/>');
  if (o.pageBreak) pr.push('<w:pageBreakBefore/>');
  if (o.border) pr.push(`<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="${o.border}"/></w:pBdr>`);
  if (o.fill) pr.push(`<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>`);
  pr.push(`<w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 120}" w:line="${o.line ?? 288}" w:lineRule="auto"/>`);
  if (o.indent) pr.push(`<w:ind w:left="${o.indent}" w:hanging="${o.hanging ?? 0}"/>`);
  if (o.align) pr.push(`<w:jc w:val="${o.align}"/>`);
  return `<w:p><w:pPr>${pr.join('')}</w:pPr>${content}</w:p>`;
}
const W_CONTENT = 9638; // A4 - lề 2cm, đơn vị twip
function table(rows, o = {}) { // rows: [[cellXml...]], o.widths (twip), o.header, o.fill, o.border
  const n = rows[0].length; const widths = o.widths || Array(n).fill(Math.floor((o.width || W_CONTENT) / n));
  const bc = o.border || 'BFBFBF';
  const b = `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => `<w:${s} w:val="single" w:sz="${o.bsz || 4}" w:space="0" w:color="${bc}"/>`).join('')}</w:tblBorders>`;
  let x = `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, c) => a + c, 0)}" w:type="dxa"/>${o.center ? '<w:jc w:val="center"/>' : ''}${b}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="${o.pad ?? 80}" w:type="dxa"/><w:left w:w="${o.pad ?? 120}" w:type="dxa"/><w:bottom w:w="${o.pad ?? 80}" w:type="dxa"/><w:right w:w="${o.pad ?? 120}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  rows.forEach((r, ri) => {
    const trp = (o.height ? `<w:trHeight w:val="${o.height}" w:hRule="atLeast"/>` : '') + (ri === 0 && o.header ? '<w:tblHeader/>' : '');
    x += `<w:tr>${trp ? `<w:trPr>${trp}</w:trPr>` : ''}`;
    r.forEach((c, ci) => {
      const fill = ri === 0 && o.header ? 'E8EEF4' : (o.fill || null);
      x += `<w:tc><w:tcPr><w:tcW w:w="${widths[ci]}" w:type="dxa"/>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}${o.vcenter ? '<w:vAlign w:val="center"/>' : ''}</w:tcPr>${c || para('')}</w:tc>`;
    });
    x += '</w:tr>';
  });
  return x + '</w:tbl>' + para('', { after: 60 });
}

// ---------- ảnh ----------
const media = []; // {name, data, ext}
let docPr = 1;
function imgSize(buf, ext) {
  if (ext === 'png') return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (ext === 'gif') return [buf.readUInt16LE(6), buf.readUInt16LE(8)];
  if (ext === 'jpeg') {
    let i = 2; while (i < buf.length) {
      if (buf[i] !== 0xFF) { i++; continue; } const mk = buf[i + 1], len = buf.readUInt16BE(i + 2);
      if (mk >= 0xC0 && mk <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(mk)) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
      i += 2 + len;
    }
  }
  return [1200, 800];
}
function loadImage(rel) {
  const p = path.resolve(dir, decodeURI(rel)); if (!fs.existsSync(p)) return null;
  let ext = path.extname(p).slice(1).toLowerCase(); if (ext === 'jpg') ext = 'jpeg';
  let file = p;
  if (!['png', 'jpeg', 'gif'].includes(ext)) {
    const tmp = path.join(os.tmpdir(), `xt-${Date.now()}-${media.length}.png`);
    try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', p, tmp]); file = tmp; ext = 'png'; } catch { return null; }
  }
  const data = fs.readFileSync(file); const [w, h] = imgSize(data, ext);
  return { data, ext, w, h };
}
function image(rel, alt, maxCm = 15) {
  const im = loadImage(rel);
  if (!im) return placeholder(`Ảnh chưa có: ${path.basename(rel)}`, alt, maxCm);
  const id = media.length + 1; const name = `image${id}.${im.ext === 'jpeg' ? 'jpg' : im.ext}`;
  media.push({ name, data: im.data, ext: im.ext });
  const cx = Math.round(Math.min(maxCm, im.w / 96 * 2.54) * 360000), cy = Math.round(cx * im.h / im.w);
  const n = docPr++;
  const d = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Ảnh ${n}" descr="${esc(alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="${name}" descr="${esc(alt)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  return para(d, { align: 'center', after: 40 }) + (alt ? para(run(alt, { i: true, size: 9, color: '666666' }), { align: 'center', after: 160 }) : '');
}
function placeholder(title, alt, maxCm = 15) {
  const w = Math.round(maxCm / 2.54 * 1440);
  return table([[para(run('🖼  ' + title, { b: true, color: '7A7A7A', size: 10 }), { align: 'center', after: 40 }) + (alt ? para(run(alt, { i: true, color: '7A7A7A', size: 9 }), { align: 'center', after: 0 }) : '')]],
    { widths: [w], fill: 'F2F2F2', border: 'C8C8C8', height: 1700, vcenter: true, center: true });
}

// ---------- dựng thân bài từ markdown ----------
function renderMd(md, o = {}) { // o.fb: kiểu Facebook (mỗi dòng 1 đoạn), o.imgCm
  const lines = md.split('\n'); let x = ''; let buf = [];
  const flushTable = () => { if (!buf.length) return; const rows = parseTable(buf); buf = []; if (!rows.length) return;
    x += table(rows.map((r, ri) => r.map(c => para(inline(c, ri === 0 ? { b: true, size: 10 } : { size: 10 }), { after: 0 }))), { header: true, width: o.width }); };
  for (const raw of lines) {
    const l = raw.trimEnd();
    if (l.trim().startsWith('|')) { buf.push(l); continue; } flushTable();
    if (!l.trim()) continue;
    let m;
    if ((m = l.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/))) { x += image(m[2], m[1], o.imgCm || 15); continue; }
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) {
      const lv = m[1].length + (o.shift || 0);
      x += para(inline(m[2]), { style: `Heading${Math.min(lv, 4)}`, keep: true }); continue;
    }
    if ((m = l.match(/^(\s*)[-*+]\s+(?:\[( |x)\]\s+)?(.*)/))) { const lv = Math.floor(m[1].length / 2); x += para(run(m[2] === 'x' ? '☑ ' : m[2] === ' ' ? '☐ ' : '•  ') + inline(m[3]), { indent: 360 + lv * 360, hanging: 260, after: 60 }); continue; }
    if ((m = l.match(/^(\s*)(\d+)[.)]\s+(.*)/))) { x += para(run(m[2] + '.  ') + inline(m[3]), { indent: 360, hanging: 300, after: 60 }); continue; }
    if ((m = l.match(/^>\s?(.*)/))) { x += para(inline(m[1], { i: true, color: '555555' }), { border: 'C8C8C8', indent: 240, after: 80 }); continue; }
    x += para(inline(l.trim()), { after: o.fb ? 80 : 140 });
  }
  flushTable();
  return x;
}

// ---------- dữ liệu ----------
const publish = read('publish.md');
const pubRows = publish ? parseTable(publish.split('\n')) : [];
const pubHead = pubRows.find(r => r.some(c => /^File$/i.test(c)));
const col = re => pubHead ? pubHead.findIndex(c => re.test(c)) : -1;
const cFile = col(/^File$/i), cTime = col(/Ngày\/giờ/i), cTag = col(/Hashtag/i), cLink = col(/Link đích/i);
function pubRow(file, label) {
  if (cFile < 0) return null;
  const rows = pubRows.filter(r => r !== pubHead && r[cFile] && r[cFile].includes(file));
  const n = label && (label.match(/Bài\s*(\d+)/i) || [])[1];
  return (n && rows.find(r => new RegExp(`Bài\\s*${n}\\b`, 'i').test(r[cFile]))) || rows[0] || null;
}
const clean = s => (s || '').replace(/`/g, '').replace(/\[GIẢ ĐỊNH\]/g, '(giả định)').trim();

const needConfirm = [];
for (const f of ['kiem-ky-thuat.md', 'review.md', 'publish.md', ...kenh.map(k => k + '.md')]) {
  for (const l of section(read(f), /xác nhận/i)) {
    const t = l.replace(/^[-*]\s+/, '').replace(/^\d+\.\s+/, '');
    if (!t.startsWith('|') && !needConfirm.includes(t)) needConfirm.push(t);
  }
}
const kt = read('kiem-ky-thuat.md'); const ktFm = kt ? frontmatter(kt).fm : null;

// ---------- tài liệu ----------
let body = '';
const today = new Date().toISOString().slice(0, 10);
body += para(run('BẢN XEM TRƯỚC NỘI DUNG', { b: true, size: 11, color: '1A5FB4' }), { after: 60 });
body += para(run(tenBrief.replace(/^\d{4}-\d\d-\d\d-/, '').replace(/-/g, ' ').toUpperCase(), { b: true, size: 20 }), { after: 120 });
body += para(run(`Gửi chủ thương hiệu duyệt · tạo ${today} · thư mục ${tenBrief}`, { size: 9, color: '666666' }), { after: 240 });
body += para(run('Đây là hình dung bài khi đăng: khung Facebook giống cách bài hiện trên trang, phần blog giống trang web. Ô xám là chỗ ảnh chưa có. Anh/chị ghi ý kiến vào bảng cuối mỗi phần hoặc sửa thẳng trong file (bật Track Changes).', { size: 10, color: '444444' }), { fill: 'F5F7FA', after: 240 });

// Cần xác nhận
body += para(run('Cần anh/chị xác nhận trước khi đăng', { b: true, size: 13, color: 'B5470B' }), { keep: true, after: 80 });
if (needConfirm.length) needConfirm.forEach((t, i) => { body += para(run(`${i + 1}.  `) + inline(t), { indent: 360, hanging: 300, after: 60 }); });
else body += para(run('Không có mục nào cần xác nhận riêng. Anh/chị chỉ cần đọc và duyệt nội dung bên dưới.', { i: true, color: '666666' }));
if (ktFm) body += para(run(`Kiểm kỹ thuật (đối chiếu trang/datasheet chính hãng): ${ktFm.ket_qua || '?'} · ${ktFm.dung || '?'}/${ktFm.tong || '?'} câu đúng.`, { size: 9, color: '2E7D32' }), { before: 120 });

// Lịch đăng
if (pubHead && cTime >= 0) {
  const rows = pubRows.filter(r => r !== pubHead && r[cFile] && kenh.some(k => r[cFile].includes(k + '.md')));
  if (rows.length) {
    body += para(run('Lịch đăng đề xuất', { b: true, size: 13 }), { before: 240, keep: true, after: 80 });
    body += table([['Kênh / bài', 'Ngày giờ đề xuất'], ...rows.map(r => [clean(r[cFile]), clean(r[cTime])])].map((r, ri) => r.map(c => para(run(c, { size: 10, b: ri === 0 }), { after: 0 }))), { header: true, widths: [5600, 4038] });
  }
}

function feedback(title) {
  return para(run(title, { b: true, size: 10, color: '444444' }), { before: 160, after: 60, keep: true }) +
    table([['Đồng ý đăng', 'Cần sửa', 'Ghi chú của chủ thương hiệu'], ['☐', '☐', '']].map((r, ri) => r.map(c => para(run(c, { size: ri ? 14 : 10, b: !ri }), { after: 0, align: ri && c ? 'center' : undefined }))), { header: true, widths: [1800, 1800, 6038], height: 700 });
}

let sec = 0;
for (const k of kenh) {
  const t = read(k + '.md'); if (!t) continue;
  const { fm, body: b } = frontmatter(t); const post = postBody(b);
  const draft = fm.status && fm.status !== 'da-duyet' && fm.status !== 'da-dang';
  sec++;
  const isFb = /facebook|zalo|tiktok/.test(k);
  body += para(run(`${sec}. ${isFb ? (k.includes('genz') ? 'Facebook (giọng Gen Z)' : k.startsWith('facebook') ? 'Facebook' : k) : 'Blog trên website hoangnamphat.vn'}`, { b: true, size: 16, color: '1A5FB4' }), { pageBreak: true, after: 80 });
  if (draft) body += para(run(`Lưu ý: bản này đang ở trạng thái "${fm.status}", chưa qua duyệt cuối.`, { b: true, color: 'B00020', size: 10 }), { fill: 'FDECEA', after: 160 });

  if (isFb) {
    // tách từng bài theo ###
    const parts = []; let cur = null;
    for (const l of post.split('\n')) {
      const h = l.match(/^###\s+(.*)/);
      if (h) { cur = { title: h[1], lines: [] }; parts.push(cur); continue; }
      if (/^#{1,2}\s/.test(l)) continue;
      if (!cur) { cur = { title: '', lines: [] }; parts.push(cur); }
      cur.lines.push(l);
    }
    for (const p of parts.filter(p => p.lines.join('').trim())) {
      const row = pubRow(k + '.md', p.title);
      const video = /reel|video|tiktok|kịch bản/i.test(p.title);
      body += para(run(p.title || 'Bài đăng', { b: true, size: 12 }), { before: 200, after: 80, keep: true });
      if (video) { body += para(run('Kịch bản video: phần dưới là lời đọc / cảnh quay, không phải chữ đăng.', { i: true, size: 9, color: '666666' }), { after: 80 }); body += renderMd(p.lines.join('\n'), { fb: true, imgCm: 10 }); continue; }
      let card = para(run('●', { color: '1877F2', size: 16 }) + run('  ' + BRAND, { b: true, size: 11 }), { after: 0 });
      card += para(run(`${row && cTime >= 0 ? clean(row[cTime]) : 'Lịch đăng: chưa có'} · 🌐 Công khai`, { size: 8, color: '65676B' }), { after: 160 });
      let text = p.lines.join('\n').trim();
      const imgs = []; text = text.replace(/^!\[([^\]]*)\]\(([^)\s]+)[^)]*\)\s*$/gm, (_, a, s) => { imgs.push([s, a]); return ''; });
      card += renderMd(text, { fb: true, width: 8800 });
      if (row && cTag >= 0 && row[cTag] && !/#\w/.test(text) && /#/.test(row[cTag])) card += para(run(clean(row[cTag]), { color: '1A5FB4', size: 10 }), { after: 120 });
      if (imgs.length) imgs.forEach(([s, a]) => { card += image(s, a, 12); });
      else {
        const hint = section(b, /Gợi ý hình ảnh/i).find(l => /^[-*]|^\d/.test(l));
        card += placeholder('Ảnh bài đăng (chưa gắn)', hint ? hint.replace(/^[-*]\s+|^\d+\.\s+/, '').replace(/[*`]/g, '').slice(0, 160) : 'Ảnh theo "Gợi ý hình ảnh" trong bài', 12);
      }
      card += para(run('👍 Thích        💬 Bình luận        ↗ Chia sẻ', { size: 9, color: '65676B' }), { before: 120, after: 0, align: 'center' });
      body += table([[card]], { widths: [9200], border: 'DADDE1', pad: 200, center: true });
    }
    body += feedback(`Ý kiến về phần ${k}`);
  } else {
    const row = pubRow(k + '.md');
    const url = fm.slug ? `hoangnamphat.vn › ${fm.slug}` : 'hoangnamphat.vn';
    body += para(run('Khi khách tìm trên Google, bài hiện như sau:', { size: 9, color: '666666' }), { after: 60 });
    body += table([[para(run(url, { size: 9, color: '202124' }), { after: 20 }) + para(run(fm.meta_title || '(chưa có meta_title)', { size: 14, color: '1A0DAB' }), { after: 40 }) + para(run(fm.meta_description || '(chưa có meta_description)', { size: 10, color: '4D5156' }), { after: 0 })]], { widths: [9200], border: 'E0E0E0', pad: 180, center: true });
    if (row && cTime >= 0) body += para(run(`Ngày đăng đề xuất: ${clean(row[cTime])}`, { size: 9, color: '666666' }), { after: 200 });
    body += para(run('Nội dung bài trên trang web', { b: true, size: 9, color: '666666' }), { before: 120, after: 120 });
    body += renderMd(post, { imgCm: 15 });
    body += feedback('Ý kiến về bài blog');
  }
}
if (!sec) { console.error(`Không thấy file kênh nào (${kenh.join(', ')}.md) trong ${dir}`); process.exit(1); }

// ---------- đóng gói ----------
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const sect = `<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>`;
const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}${sect}</w:body></w:document>`;
const hs = (id, sz, color, before) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="heading ${id.slice(-1)}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="100"/><w:outlineLvl w:val="${+id.slice(-1) - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`;
const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}" w:eastAsia="${FONT}"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${hs('Heading1', 36, '1F1F1F', 240)}${hs('Heading2', 28, '1F1F1F', 280)}${hs('Heading3', 24, '333333', 200)}${hs('Heading4', 22, '444444', 160)}</w:styles>`;
const footerXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run(`Bản xem trước · ${tenBrief} · trang `, { size: 8, color: '888888' })}<w:r><w:rPr><w:sz w:val="16"/><w:color w:val="888888"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="888888"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="888888"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>${media.map((m, i) => `<Relationship Id="rIdImg${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.name}"/>`).join('')}</Relationships>`;
const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc('Bản xem trước ' + tenBrief)}</dc:title><dc:creator>hnp-marketing</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`;

function zip(entries) { // [{name, data:Buffer}]
  const locals = [], centrals = []; let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'); const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const comp = zlib.deflateRawSync(raw); const crc = zlib.crc32(raw);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(0, 10);
    lh.writeUInt32LE(crc >>> 0, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(0, 12);
    ch.writeUInt32LE(crc >>> 0, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, name, comp); centrals.push(ch, name); off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
fs.writeFileSync(out, zip([
  { name: '[Content_Types].xml', data: ct }, { name: '_rels/.rels', data: rootRels }, { name: 'docProps/core.xml', data: core },
  { name: 'word/document.xml', data: documentXml }, { name: 'word/styles.xml', data: stylesXml }, { name: 'word/footer1.xml', data: footerXml },
  { name: 'word/_rels/document.xml.rels', data: rels }, ...media.map(m => ({ name: 'word/media/' + m.name, data: m.data })),
]));
console.log(JSON.stringify({ file: out, kenh: kenh.filter(k => read(k + '.md')), anh: media.length, can_xac_nhan: needConfirm.length }));
