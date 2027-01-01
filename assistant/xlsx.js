// Minimal Excel (.xlsx) writer, no libraries: several tabs, text and numbers, a bold header row. Text is stored as plain strings, so a cell
// that starts with = or + can never run as a formula. Used for "Download my data" and the owner backup.
(function (root) {
  var enc = new TextEncoder(), TABLE = null;
  function crc32(b) {
    if (!TABLE) { TABLE = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; TABLE[n] = c >>> 0; } }
    var crc = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) crc = TABLE[(crc ^ b[i]) & 255] ^ (crc >>> 8); return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function esc(s) { return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function col(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function cell(v, r, c, bold) {
    var ref = col(c) + (r + 1), st = bold ? ' s="1"' : '';
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>';
    if (typeof v === 'boolean') v = v ? 'TRUE' : 'FALSE';
    if (typeof v === 'object') { try { v = JSON.stringify(v); } catch (e) { v = String(v); } }
    v = String(v); if (v.length > 32000) v = v.slice(0, 32000) + ' ...(cut: too long for one cell)';
    return '<c r="' + ref + '"' + st + ' t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
  }
  function sheetXml(rows) {
    var widths = [];
    rows.forEach(function (row, r) { row.forEach(function (v, c) { var l = v == null ? 0 : (typeof v === 'object' ? 20 : String(v).length); if (r < 200 && (!widths[c] || l > widths[c])) widths[c] = Math.min(l, 60); }); });
    var cols = widths.length ? '<cols>' + widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + Math.max(8, (w || 8) + 2) + '" customWidth="1"/>'; }).join('') + '</cols>' : '';
    var body = rows.map(function (row, r) { return '<row r="' + (r + 1) + '">' + row.map(function (v, c) { return cell(v, r, c, r === 0); }).join('') + '</row>'; }).join('');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' + cols + '<sheetData>' + body + '</sheetData></worksheet>';
  }
  function zip(files) {   // "stored" zip (no compression) is valid and simple
    var parts = [], central = [], offset = 0;
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, 0, true); h.setUint16(12, 0x21, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      var c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, 0, true); c.setUint16(14, 0x21, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name); offset += 30 + name.length + data.length;
    });
    var csize = 0; central.forEach(function (p) { csize += p.length; });
    var e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function safeName(n, used) {
    var s = String(n || 'Sheet').replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 31) || 'Sheet', base = s, i = 2;
    while (used[s.toLowerCase()]) { s = base.slice(0, 28) + ' ' + i++; } used[s.toLowerCase()] = 1; return s;
  }
  // sheets: [{ name: 'Payments', rows: [['Header1','Header2'], ['a', 1], ...] }]  (first row is the header)
  function build(sheets) {
    var used = {}, list = (sheets || []).filter(function (s) { return s && s.rows; }); if (!list.length) list = [{ name: 'Empty', rows: [['Nothing to show']] }];
    var names = list.map(function (s) { return safeName(s.name, used); });
    var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + list.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>';
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    var wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + names.map(function (n, i) { return '<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>';
    var wbrels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + list.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (list.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
    var styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    var files = [{ name: '[Content_Types].xml', data: ct }, { name: '_rels/.rels', data: rels }, { name: 'xl/workbook.xml', data: wb }, { name: 'xl/_rels/workbook.xml.rels', data: wbrels }, { name: 'xl/styles.xml', data: styles }];
    list.forEach(function (s, i) { files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: sheetXml(s.rows) }); });
    return zip(files);
  }
  // A list of plain objects -> rows (header = every field name found; objects and lists inside a cell are written as text).
  function rowsFrom(list, preferred) {
    var keys = (preferred || []).slice(), seen = {}; keys.forEach(function (k) { seen[k] = 1; });
    (list || []).forEach(function (o) { Object.keys(o || {}).forEach(function (k) { if (!seen[k]) { seen[k] = 1; keys.push(k); } }); });
    if (!keys.length) return [['(nothing saved)']];
    return [keys].concat((list || []).map(function (o) { return keys.map(function (k) { return o[k]; }); }));
  }
  function save(filename, sheets) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(build(sheets)); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (e) { /* ignore */ } }, 30000);
  }

  // ---- reading a file back (for Restore). Understands the files this app saves, and files re-saved by Excel or Google Sheets. ----
  function u16(d, o) { return d[o] | (d[o + 1] << 8); }
  function u32(d, o) { return (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0; }
  function unzip(d) {
    var end = -1, i; for (i = d.length - 22; i >= Math.max(0, d.length - 70000); i--) { if (u32(d, i) === 0x06054b50) { end = i; break; } }
    if (end < 0) throw new Error('That is not a saved backup file (an .xlsx).');
    var n = u16(d, end + 10), off = u32(d, end + 16), out = {}, dec = new TextDecoder();
    for (i = 0; i < n; i++) {
      if (u32(d, off) !== 0x02014b50) throw new Error('The file looks damaged.');
      var method = u16(d, off + 10), csize = u32(d, off + 20), nl = u16(d, off + 28), el = u16(d, off + 30), cl = u16(d, off + 32), lh = u32(d, off + 42);
      var name = dec.decode(d.subarray(off + 46, off + 46 + nl)), lnl = u16(d, lh + 26), lel = u16(d, lh + 28), start = lh + 30 + lnl + lel;
      out[name] = { method: method, data: d.subarray(start, start + csize) };
      off += 46 + nl + el + cl;
    }
    return out;
  }
  function inflate(u8) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('This browser cannot open a re-saved file. Use the file exactly as it was downloaded.'));
    var ds = new DecompressionStream('deflate-raw'); return new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  function text(e) { if (!e) return Promise.resolve(''); var dec = new TextDecoder(); return e.method === 0 ? Promise.resolve(dec.decode(e.data)) : inflate(e.data).then(function (u) { return dec.decode(u); }); }
  function xml(s) { return new DOMParser().parseFromString(s, 'application/xml'); }
  function colNo(ref) { var m = /^([A-Z]+)/.exec(ref || ''), n = 0; if (!m) return 0; for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64); return n - 1; }
  function kids(node, tag) { return Array.prototype.filter.call(node.getElementsByTagName(tag), function () { return true; }); }
  function runs(si) { return kids(si, 't').map(function (t) { return t.textContent; }).join(''); }
  // file (a File or an ArrayBuffer) -> { 'Sheet name': [[cell, cell...], ...] }
  function read(file) {
    return (file.arrayBuffer ? file.arrayBuffer() : Promise.resolve(file)).then(function (buf) {
      if (buf.byteLength > 8000000) throw new Error('That file is too big to be a backup.');
      var z = unzip(new Uint8Array(buf));
      return Promise.all([text(z['xl/workbook.xml']), text(z['xl/_rels/workbook.xml.rels']), text(z['xl/sharedStrings.xml'])]).then(function (t) {
        var wb = xml(t[0]), rels = xml(t[1]), shared = t[2] ? kids(xml(t[2]), 'si').map(runs) : [], target = {};
        kids(rels, 'Relationship').forEach(function (r) { target[r.getAttribute('Id')] = r.getAttribute('Target'); });
        var sheets = kids(wb, 'sheet').map(function (s, i) {
          var rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'), tg = target[rid] || ('worksheets/sheet' + (i + 1) + '.xml');
          tg = tg.replace(/^\//, ''); if (tg.indexOf('xl/') !== 0) tg = 'xl/' + tg;
          return { name: s.getAttribute('name'), file: tg };
        });
        return Promise.all(sheets.map(function (s) { return text(z[s.file]); })).then(function (xs) {
          var out = {};
          sheets.forEach(function (s, i) {
            var rows = [];
            kids(xml(xs[i]), 'row').forEach(function (r) {
              var row = [];
              kids(r, 'c').forEach(function (c) {
                var ty = c.getAttribute('t'), v = '', ve = c.getElementsByTagName('v')[0];
                if (ty === 'inlineStr') v = runs(c); else if (ty === 's') v = shared[Number(ve && ve.textContent)] || ''; else if (ve) { v = ve.textContent; if (ty === 'b') v = v === '1'; else if (ty !== 'str' && ty !== 'e' && v !== '' && isFinite(Number(v))) v = Number(v); }
                row[colNo(c.getAttribute('r'))] = v;
              });
              for (var k = 0; k < row.length; k++) if (row[k] === undefined) row[k] = '';
              rows.push(row);
            });
            out[s.name] = rows;
          });
          return out;
        });
      });
    });
  }
  // rows with a header row -> a list of plain objects (empty cells are left out)
  function objects(rows) {
    if (!rows || rows.length < 2) return [];
    var h = rows[0].map(function (x) { return String(x || '').trim(); });
    return rows.slice(1).map(function (r) { var o = {}; h.forEach(function (k, i) { if (k && r[i] !== undefined && r[i] !== '') o[k] = r[i]; }); return o; }).filter(function (o) { return Object.keys(o).length; });
  }
  root.VQXlsx = { build: build, save: save, rowsFrom: rowsFrom, read: read, objects: objects };
})(typeof window !== 'undefined' ? window : globalThis);
