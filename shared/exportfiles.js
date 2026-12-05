/* Download everything as an Excel (.xlsx) or Word (.docx) file, built on this phone. Nothing is sent anywhere.
   vexportfiles.xlsx(all, fileName) and vexportfiles.docx(all, fileName); "all" is what vexport.collect() returns. Needs shared/jszip.min.js. */
(function () {
  function esc(s) { return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function cell(v) { if (v == null) return ''; if (typeof v === 'object') return JSON.stringify(v); return String(v); }
  function colName(i) { var s = ''; i++; while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function label(k) { return k === '_id' ? 'id' : String(k).replace(/([A-Z])/g, ' $1').replace(/^./, function (c) { return c.toUpperCase(); }); }
  function lists(all) {
    var out = []; if (all.business) out.push({ name: 'business', rows: [all.business] });
    Object.keys(all.data || {}).forEach(function (k) { if (all.data[k] && all.data[k].length) out.push({ name: k, rows: all.data[k] }); });
    return out;
  }
  function cols(rows) { var c = []; rows.forEach(function (r) { Object.keys(r).forEach(function (k) { if (c.indexOf(k) < 0) c.push(k); }); }); return c; }
  function save(blob, name) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000); }

  function xlsxBlob(all) {
    var L = lists(all), z = new JSZip(), names = [];
    L.forEach(function (l, i) { var n = l.name.replace(/[\[\]:*?\/\\]/g, ' ').slice(0, 31) || ('Sheet' + (i + 1)); while (names.indexOf(n) > -1) n = n.slice(0, 28) + '_' + i; names.push(n); });
    if (!L.length) { L.push({ name: 'empty', rows: [{ note: 'No records yet' }] }); names.push('empty'); }
    z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + L.map(function (l, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>');
    z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    z.file('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + names.map(function (n, i) { return '<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>');
    z.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + L.map(function (l, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (L.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    z.file('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
    L.forEach(function (l, i) {
      var c = cols(l.rows), x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1">';
      c.forEach(function (k, j) { x += '<c r="' + colName(j) + '1" t="inlineStr" s="1"><is><t>' + esc(label(k)) + '</t></is></c>'; });
      x += '</row>';
      l.rows.forEach(function (r, ri) {
        x += '<row r="' + (ri + 2) + '">';
        c.forEach(function (k, j) {
          var v = r[k]; if (v == null || v === '') return; var ref = colName(j) + (ri + 2);
          if (typeof v === 'number' && isFinite(v)) x += '<c r="' + ref + '"><v>' + v + '</v></c>';
          else x += '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + esc(cell(v).slice(0, 32000)) + '</t></is></c>';
        });
        x += '</row>';
      });
      z.file('xl/worksheets/sheet' + (i + 1) + '.xml', x + '</sheetData></worksheet>');
    });
    return z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  function docxBlob(all, title) {
    var z = new JSZip(), B = [];
    function p(t, o) { o = o || {}; B.push('<w:p>' + (o.style ? '<w:pPr><w:pStyle w:val="' + o.style + '"/></w:pPr>' : '') + '<w:r>' + (o.bold ? '<w:rPr><w:b/></w:rPr>' : '') + '<w:t xml:space="preserve">' + esc(t) + '</w:t></w:r></w:p>'); }
    p(title || 'Business data', { style: 'Title' }); p('Exported ' + new Date().toLocaleString());
    lists(all).forEach(function (l) {
      p(label(l.name) + ' (' + l.rows.length + ')', { style: 'Heading1' });
      l.rows.forEach(function (r, i) {
        var first = r.name || r.title || r.number || r.customerName || r.email || r.description || ('Record ' + (i + 1)); p(String(first).slice(0, 120), { bold: true });
        Object.keys(r).forEach(function (k) { var v = r[k]; if (v == null || v === '' || k === '_id') return; p(label(k) + ': ' + cell(v).slice(0, 2000)); });
        p('');
      });
    });
    z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
    z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    z.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
    z.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="Title" w:name="Title"><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1" w:name="heading 1"><w:pPr><w:keepNext/><w:spacing w:before="360"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style></w:styles>');
    z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + B.join('') + '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>');
    return z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  window.vexportfiles = {
    xlsxBlob: xlsxBlob, docxBlob: docxBlob,
    xlsx: function (all, name) { return xlsxBlob(all).then(function (b) { save(b, name + '.xlsx'); }); },
    docx: function (all, name, title) { return docxBlob(all, title).then(function (b) { save(b, name + '.docx'); }); }
  };
})();
