import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readDocx, readPptx } from '../src/office.mjs';

// minimal stored (uncompressed) zip
function zip(files) {
  const locals = []; const central = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name); const d = Buffer.from(text);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt32LE(d.length, 18); l.writeUInt32LE(d.length, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    locals.push(l, n, d); central.push(c, n); off += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(central);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 8); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, e]);
}

test('Word: headings, bold, lists, tables, pictures by URL', () => {
  const doc = readDocx(zip({
    'word/document.xml': '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="H1"/></w:pPr><w:r><w:t>Giới thiệu</w:t></w:r></w:p>'
      + '<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/></w:numPr></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Đậm &amp; rõ</w:t></w:r></w:p>'
      + '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:drawing><a:blip r:embed="rId5"/></w:drawing></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>',
    'word/styles.xml': '<w:styles><w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/></w:style></w:styles>',
    'word/_rels/document.xml.rels': '<Relationships><Relationship Id="rId5" Target="media/a.png"/></Relationships>',
    'word/media/a.png': 'png',
  }), { imgUrl: (p) => `/x?part=${p}` });
  assert.equal(doc.blocks[0].h, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(doc.blocks[1].runs[0])), { t: 'Đậm & rõ', b: true });
  assert.equal(doc.blocks[1].list, 1);
  assert.equal(doc.blocks[2].rows[0][0].paras[0].runs[0].t, 'A1');
  assert.equal(doc.blocks[2].rows[0][1].paras[0].runs[0].img, '/x?part=word/media/a.png');
});

test('PowerPoint: slides with positioned text and pictures', () => {
  const deck = readPptx(zip({
    'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>',
    'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="rId2" Target="slides/slide1.xml"/></Relationships>',
    'ppt/slides/slide1.xml': '<p:sld><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="100" y="200"/><a:ext cx="3000" cy="400"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:rPr sz="4000" b="1"/><a:t>Tiêu đề</a:t></a:r></a:p></p:txBody></p:sp>'
      + '<p:pic><p:blipFill><a:blip r:embed="rId3"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="10" cy="10"/></a:xfrm></p:spPr></p:pic></p:sld>',
    'ppt/slides/_rels/slide1.xml.rels': '<Relationships><Relationship Id="rId3" Target="../media/i.jpg"/></Relationships>',
    'ppt/media/i.jpg': 'jpg',
  }));
  assert.equal(deck.slides.length, 1);
  const [title, pic] = deck.slides[0].shapes;
  assert.equal(title.title, true);
  assert.deepEqual(title.box, { x: 100, y: 200, w: 3000, h: 400 });
  assert.deepEqual(title.paras[0].runs[0], { t: 'Tiêu đề', b: true, i: undefined, sz: 40, color: undefined });
  assert.equal(pic.src, 'ppt/media/i.jpg');
});
