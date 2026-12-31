"""Print HTML to PDF with headless Chromium, and turn document.py's blocks into a plain, printable page.

Chromium: $CHROME, else Playwright's headless shell in ~/.cache/ms-playwright. If it lacks system libraries or fonts,
point $PDF_LIBS at a folder of .so files and $PDF_FONTS at a folder of .ttf files (for example Liberation Serif).
"""
import glob, html, os, re, subprocess, tempfile
from pathlib import Path

CSS = """@page{size:Letter;margin:0.85in 0.8in}@page land{size:Letter landscape;margin:0.6in 0.6in}
body{font:11pt/1.42 "Liberation Serif","Times New Roman",Times,serif;color:#000;margin:0}
h1{font-size:19pt;line-height:1.2;margin:0 0 6pt}h2{font-size:14pt;margin:18pt 0 6pt}h3{font-size:11.5pt;margin:14pt 0 4pt}
h1,h2,h3,.keep{break-after:avoid}p{margin:0 0 8pt;orphans:3;widows:3}.sub{color:#333;margin-bottom:12pt}.note{font-size:9.5pt;color:#333}
ul{margin:0 0 8pt;padding-left:20pt}li{margin-bottom:4pt}img{display:block;width:88%;margin:4pt auto 10pt;break-inside:avoid}
table{border-collapse:collapse;margin:4pt 0 10pt;width:100%}th,td{border:0.5pt solid #999;padding:2.5pt 5pt;text-align:left;vertical-align:top}
th{font-weight:bold}.r{text-align:right}tr{break-inside:avoid}thead{display:table-header-group}table.keep{break-inside:avoid}
.new{break-before:page}.land{page:land}.land h2:first-child{margin-top:0}
.t7 td,.t7 th{font-size:7pt;padding:1.2pt 2.5pt;white-space:nowrap}.t8 td,.t8 th{font-size:8.5pt}.t9 td,.t9 th{font-size:9.5pt}.t10 td,.t10 th{font-size:10pt}"""


def inline(s):
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", html.escape(s, quote=False))


def blocks_html(blocks, title, base=""):
    """document.py's blocks as one HTML page. `base` is prefixed to image paths."""
    out, land = [], False
    for b in blocks:
        t, new = b["t"], ' class="new"' if b.get("newPage") else ""
        keep = " keep" if b.get("keep") else ""
        if t == "section":
            if b.get("landscape") and not land:
                out.append('<div class="land new">')
                land = True
        elif t in ("title", "h1", "h2"):
            n = {"title": 1, "h1": 2, "h2": 3}[t]
            out.append(f"<h{n}{new}>{inline(b['text'])}</h{n}>")
        elif t == "ul":
            out.append("<ul>" + "".join(f"<li>{inline(x)}</li>" for x in b["items"]) + "</ul>")
        elif t == "img":
            out.append(f'<img src="{base}{b["path"]}" alt="{html.escape(b["alt"])}">')
        elif t == "table":
            n, size = len(b["head"]), b.get("size", 10)
            cls = f"t{7 if size < 8 else 8 if size < 9 else 9 if size < 10 else 10}{keep}"
            align = lambda i: ' class="r"' if i >= b["left"] else ""
            head = "".join(f"<th{align(i)}>{inline(c)}</th>" for i, c in enumerate(b["head"]))
            rows = "".join("<tr>" + "".join(f"<td{align(i)}>{inline(c)}</td>" for i, c in enumerate(r)) + "</tr>" for r in b["rows"])
            out.append(f'<table class="{cls}"><thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table>')
        else:
            cls = {"sub": "sub", "note": "note"}.get(t, "")
            classes = " ".join(x for x in (cls, keep.strip()) if x)
            out.append(f"<p{f' class={chr(34)}{classes}{chr(34)}' if classes else ''}>{inline(b['text'])}</p>")
    if land:
        out.append("</div>")
    return f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title><style>{CSS}</style></head><body>{"".join(out)}</body></html>'


def chrome():
    if os.environ.get("CHROME"):
        return os.environ["CHROME"]
    found = sorted(glob.glob(os.path.expanduser("~/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell")))
    if not found:
        raise SystemExit("No Chromium found: install Playwright's headless shell (npx playwright install chromium-headless-shell) or set CHROME")
    return found[-1]


def print_pdf(page: Path, pdf: Path):
    """Print an HTML file to PDF, with no header or footer."""
    pdf.unlink(missing_ok=True)
    env = dict(os.environ)
    if os.environ.get("PDF_LIBS"):
        env["LD_LIBRARY_PATH"] = os.environ["PDF_LIBS"] + (":" + env["LD_LIBRARY_PATH"] if env.get("LD_LIBRARY_PATH") else "")
    with tempfile.TemporaryDirectory() as data:
        if os.environ.get("PDF_FONTS"):
            Path(data, "fonts").symlink_to(os.environ["PDF_FONTS"])
            env["XDG_DATA_HOME"] = data
        r = subprocess.run([chrome(), "--no-sandbox", "--no-pdf-header-footer", f"--print-to-pdf={pdf}", page.resolve().as_uri()],
                           env=env, capture_output=True, text=True, timeout=180)
    if not pdf.exists() or "written to file" not in r.stderr + r.stdout:
        raise SystemExit(f"Chromium did not write {pdf}:\n{r.stderr[-2000:]}")
