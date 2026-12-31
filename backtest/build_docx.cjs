// Turns the block list from document.py (JSON on stdin) into a Word file: node build_docx.cjs out.docx
const fs = require('fs'), path = require('path')
const D = require('docx')
const { blocks, title, footer } = JSON.parse(fs.readFileSync(0, 'utf8'))
const FONT = 'Calibri', INK = '1F2933', MUTED = '5F6B76', LINE = 'C9D1D9', HEAD = 'EEF2F6'
const PORTRAIT = 12240 - 2 * 1224, LANDSCAPE = 15840 - 2 * 864   // text width: margins 0.85in and 0.6in

const runs = (s, o = {}) => s.split(/(\*\*.+?\*\*)/).filter(Boolean).map((t) => t.startsWith('**') ? new D.TextRun({ ...o, text: t.slice(2, -2), bold: true }) : new D.TextRun({ ...o, text: t }))
const none = { style: D.BorderStyle.NONE, size: 0, color: 'auto' }
const rule = { style: D.BorderStyle.SINGLE, size: 4, color: LINE }

/** Column widths follow the longest text in each column, so nothing narrow wraps. */
function widths(rows, total, size, wrap) {
  const need = rows[0].map((_, c) => {
    if (wrap && wrap[c]) return 0
    const body = Math.max(...rows.slice(1).map((r) => String(r[c]).length))
    const word = Math.max(...String(rows[0][c]).split(' ').map((w) => w.length))
    return Math.max(body, word) * size * 10 + 130
  })
  const fixed = need.reduce((a, b) => a + b, 0), flex = need.filter((x) => x === 0).length
  const w = flex ? need.map((x, c) => x || ((total - fixed) * wrap[c]) / wrap.reduce((a, b) => a + (b || 0), 0)) : need.map((x) => (x * total) / fixed)
  const out = w.map(Math.floor)
  out[0] += total - out.reduce((a, b) => a + b, 0)
  return out
}

function table(b, total) {
  const size = b.size || 9.5, rows = [b.head, ...b.rows], w = widths(rows, total, size, b.wrap)
  return new D.Table({
    width: { size: total, type: D.WidthType.DXA }, columnWidths: w, layout: D.TableLayoutType.FIXED,
    borders: { top: none, bottom: rule, left: none, right: none, insideVertical: none, insideHorizontal: rule },
    rows: rows.map((r, i) => new D.TableRow({
      tableHeader: i === 0, cantSplit: true,
      children: r.map((c, k) => new D.TableCell({
        width: { size: w[k], type: D.WidthType.DXA }, verticalAlign: i === 0 ? D.VerticalAlign.BOTTOM : D.VerticalAlign.TOP,
        margins: { top: size < 8 ? 25 : 50, bottom: size < 8 ? 25 : 50, left: 60, right: 60 },
        shading: i === 0 ? { type: D.ShadingType.CLEAR, color: 'auto', fill: HEAD } : undefined,
        children: [new D.Paragraph({
          alignment: k >= b.left ? D.AlignmentType.RIGHT : D.AlignmentType.LEFT, spacing: { before: 0, after: 0 },
          keepNext: b.keep && i < rows.length - 1,
          children: runs(String(c), { font: FONT, size: Math.round(size * 2), bold: i === 0 || (b.bold || []).includes(i - 1), color: INK }),
        })],
      })),
    })),
  })
}

const sections = [], page = (landscape) => ({ size: { width: 12240, height: 15840, orientation: landscape ? D.PageOrientation.LANDSCAPE : D.PageOrientation.PORTRAIT }, margin: landscape ? { top: 864, bottom: 864, left: 864, right: 864 } : { top: 1152, bottom: 1080, left: 1224, right: 1224 } })
const foot = () => ({ default: new D.Footer({ children: [new D.Paragraph({ alignment: D.AlignmentType.RIGHT, children: [new D.TextRun({ font: FONT, size: 17, color: MUTED, children: [`${footer}   `, D.PageNumber.CURRENT] })] })] }) })
let kids, land
const start = (l) => { land = l; kids = []; sections.push({ properties: { page: page(l) }, footers: foot(), children: kids }) }
start(false)
const H = { h1: D.HeadingLevel.HEADING_1, h2: D.HeadingLevel.HEADING_2, h3: D.HeadingLevel.HEADING_3 }
blocks.forEach((b) => {
  if (b.t === 'section') return start(b.landscape)
  if (b.t === 'title') kids.push(new D.Paragraph({ heading: D.HeadingLevel.TITLE, children: [new D.TextRun(b.text)] }))
  else if (H[b.t]) kids.push(new D.Paragraph({ heading: H[b.t], pageBreakBefore: b.newPage, children: [new D.TextRun(b.text)] }))
  else if (b.t === 'sub') kids.push(new D.Paragraph({ spacing: { after: 200 }, children: runs(b.text, { color: MUTED, size: 21 }) }))
  else if (b.t === 'note') kids.push(new D.Paragraph({ spacing: { before: 80, after: 200 }, keepNext: b.keep, children: runs(b.text, { color: MUTED, size: 19 }) }))
  else if (b.t === 'p') kids.push(new D.Paragraph({ keepNext: b.keep, children: runs(b.text) }))
  else if (b.t === 'ul') b.items.forEach((x) => kids.push(new D.Paragraph({ numbering: { reference: 'dots', level: 0 }, spacing: { after: 90 }, children: runs(x) })))
  else if (b.t === 'img') {
    const data = fs.readFileSync(path.join(__dirname, b.path)), wpx = b.width || 640
    kids.push(new D.Paragraph({ spacing: { before: 40, after: 160 }, children: [new D.ImageRun({ type: 'png', data, altText: { title: b.alt, description: b.alt, name: path.basename(b.path) }, transformation: { width: wpx, height: Math.round((wpx * data.readUInt32BE(20)) / data.readUInt32BE(16)) } })] }))
  } else if (b.t === 'table') kids.push(table(b, land ? LANDSCAPE : PORTRAIT), new D.Paragraph({ spacing: { before: 0, after: b.size < 8 ? 60 : 120 }, children: [] }))
  else throw new Error(`unknown block ${b.t}`)
})
const h = (size, before, after) => ({ run: { font: FONT, size, bold: true, color: INK }, paragraph: { spacing: { before, after, line: 252, lineRule: D.LineRuleType.AUTO }, keepNext: true } })
const doc = new D.Document({
  title, creator: '', description: '',
  styles: { default: { document: { run: { font: FONT, size: 22, color: INK }, paragraph: { spacing: { after: 130, line: 269 } } }, title: h(40, 0, 80), heading1: h(30, 340, 110), heading2: h(24, 260, 90), heading3: h(22, 200, 60) } },
  numbering: { config: [{ reference: 'dots', levels: [{ level: 0, format: D.LevelFormat.BULLET, text: '•', alignment: D.AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 240 } } } }] }] },
  sections,
})
D.Packer.toBuffer(doc).then((x) => fs.writeFileSync(process.argv[2], x))
