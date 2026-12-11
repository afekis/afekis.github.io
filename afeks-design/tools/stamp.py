#!/usr/bin/env python3
"""AFEKS Design — keshni buzish (cache busting).

GitHub Pages fayllarni brauzerda 10 daqiqagacha saqlaydi, shu sabab yangilanish darhol ko'rinmaydi.
Bu skript har bir JS/CSS faylning mazmunidan qisqa xesh olib:
  • index.html va admin sahifasiga import map yozadi (./assets/x.js → ./assets/x.js?v=<xesh>),
  • style.css va app.js havolalariga ?v=<xesh> qo'yadi,
  • assets/version.json ga umumiy versiyani yozadi (ilova uni tekshirib, yangi versiyada o'zi yangilanadi).
Har push'dan oldin ishga tushiring:  python3 tools/stamp.py
"""
import hashlib, json, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
PAGES = [ROOT / "index.html", *ROOT.glob("boshqaruv-*.html")]

def h(p: pathlib.Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()[:10]

files = sorted([*ASSETS.glob("*.js"), *ASSETS.glob("vendor/*.js")])
vers = {f"./{f.relative_to(ROOT).as_posix()}": h(f) for f in files}
css_v = h(ASSETS / "style.css")
overall = hashlib.sha256((json.dumps(vers, sort_keys=True) + css_v).encode()).hexdigest()[:12]

imap = {"imports": {k: f"{k}?v={v}" for k, v in vers.items()}}
block = ("<!-- afeks:importmap -->\n<script>window.AFEKS_VERSION=" + json.dumps(overall) + "</script>\n"
         "<script type=\"importmap\">" + json.dumps(imap, separators=(",", ":")) + "</script>\n<!-- /afeks:importmap -->")

for page in PAGES:
    s = page.read_text(encoding="utf-8")
    s = re.sub(r"<!-- afeks:importmap -->.*?<!-- /afeks:importmap -->\n?", "", s, flags=re.S)
    s = re.sub(r'href="\./assets/style\.css(\?v=[^"]*)?"', f'href="./assets/style.css?v={css_v}"', s)
    # import map module skriptlardan OLDIN bo'lishi shart
    m = re.search(r'<script type="module"', s)
    s = s[: m.start()] + block + "\n" + s[m.start():] if m else s.replace("</head>", block + "\n</head>")
    s = re.sub(r'src="\./assets/(\w+)\.js(\?v=[^"]*)?"', lambda mm: f'src="./assets/{mm.group(1)}.js?v={vers.get(f"./assets/{mm.group(1)}.js", "")}"', s)
    page.write_text(s, encoding="utf-8")

(ASSETS / "version.json").write_text(json.dumps({"v": overall}) + "\n", encoding="utf-8")
print("versiya:", overall, "| fayllar:", len(vers))
