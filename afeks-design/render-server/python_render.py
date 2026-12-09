"""AFEKS Design — Python (MoviePy + Matplotlib + Pillow) motion render.

Ishga tushirish:  python python_render.py spec.json out.mp4
Bu dvigatel infografika va rasmli videolar uchun:
  - chart: {"type":"bar|line|pie","labels":[...],"values":[...]} — diagramma kadrma-kadr "o'sadi"
  - image: rasm sekin yaqinlashadi (Ken Burns) + sarlavha
  - counter / kinetic / list / quote — matnli sahnalar
"""
import io, json, math, os, re, sys, urllib.request

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from moviepy import AudioFileClip, VideoClip

SIZES = {"16:9": (1280, 720), "9:16": (720, 1280), "1:1": (1080, 1080)}
FB = os.environ.get("AFEKS_FONT_BOLD", "/usr/share/fonts/opentype/inter/Inter-Bold.otf")
FR = os.environ.get("AFEKS_FONT", "/usr/share/fonts/opentype/inter/Inter-Regular.otf")


def rgb(h, d):
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(h or "").strip())
    return tuple(int(m.group(1)[i:i + 2], 16) for i in (0, 2, 4)) if m else d


def F(path, size, _c={}):
    k = (path, size)
    if k not in _c:
        try:
            _c[k] = ImageFont.truetype(path, size)
        except OSError:
            _c[k] = ImageFont.load_default(size)
    return _c[k]


def ease(t):
    t = min(max(t, 0.0), 1.0)
    return 1 - (1 - t) ** 3


def wrap(draw, text, font, maxw):
    lines, cur = [], ""
    for w in str(text or "").split():
        test = (cur + " " + w).strip()
        if draw.textlength(test, font=font) > maxw and cur:
            lines.append(cur)
            cur = w
        else:
            cur = test
    if cur:
        lines.append(cur)
    return lines[:5]


def fetch(url):
    if not url:
        return None
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "AFEKS-render/1.0"})
        with urllib.request.urlopen(req, timeout=40) as r:
            return Image.open(io.BytesIO(r.read())).convert("RGB")
    except Exception as e:
        print("image failed", e, file=sys.stderr)
        return None


class Renderer:
    def __init__(self, spec):
        self.spec = spec
        self.W, self.H = SIZES.get(spec.get("aspect", "16:9"), SIZES["16:9"])
        th = spec.get("theme") or {}
        self.bg = rgb(th.get("bg"), (11, 15, 13))
        self.fg = rgb(th.get("fg"), (236, 242, 238))
        self.ac = rgb(th.get("accent"), (43, 213, 99))
        self.big = int(min(self.W, self.H) * 0.105)
        self.scenes = spec.get("scenes") or []
        self.starts, t = [], 0.0
        for s in self.scenes:
            self.starts.append(t)
            t += max(1.0, float(s.get("duration") or 3))
        self.total = t
        self.images = [fetch(s.get("image")) for s in self.scenes]
        self.charts = {}
        self.base_bg = self._background()

    def _background(self):
        im = Image.new("RGB", (self.W, self.H), self.bg)
        glow = Image.new("RGB", (self.W, self.H), self.bg)
        d = ImageDraw.Draw(glow)
        r = int(max(self.W, self.H) * 0.45)
        cx, cy = int(self.W * 0.78), int(self.H * 0.12)
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=tuple(int(b + (a - b) * 0.28) for a, b in zip(self.ac, self.bg)))
        glow = glow.filter(ImageFilter.GaussianBlur(r * 0.45))
        return Image.blend(im, glow, 0.9)

    # ---------------- chizish yordamchilari
    def centered(self, d, lines, font, y, color):
        lh = int(font.size * 1.18)
        for i, ln in enumerate(lines):
            w = d.textlength(ln, font=font)
            d.text(((self.W - w) / 2, y + i * lh), ln, font=font, fill=color)
        return y + len(lines) * lh

    def chart_frame(self, s, p, idx):
        ch = s.get("chart") or {}
        labels = [str(x) for x in (ch.get("labels") or [])][:8]
        vals = [float(v) for v in (ch.get("values") or [])][:len(labels)]
        if not labels or not vals:
            return None
        w_in, h_in = self.W * 0.82 / 100, self.H * 0.6 / 100
        fig = plt.figure(figsize=(w_in, h_in), dpi=100)
        fig.patch.set_alpha(0)
        ax = fig.add_subplot(111)
        ax.set_facecolor((0, 0, 0, 0))
        fgc = tuple(c / 255 for c in self.fg)
        acc = tuple(c / 255 for c in self.ac)
        kind = ch.get("type", "bar")
        if kind == "pie":
            k = ease(p)
            ax.pie([v * k for v in vals] + [sum(vals) * (1 - k) + 1e-9], labels=labels + [""], startangle=90, counterclock=False,
                   colors=[tuple(min(1, a * (0.55 + 0.45 * (i + 1) / len(vals))) for a in acc) for i in range(len(vals))] + [(0, 0, 0, 0)],
                   textprops={"color": fgc, "fontsize": 13}, wedgeprops={"linewidth": 2, "edgecolor": tuple(c / 255 for c in self.bg)})
            ax.set_aspect("equal")
        elif kind == "line":
            n = max(2, int(round(1 + ease(p) * (len(vals) - 1))))
            ax.plot(range(n), vals[:n], color=acc, linewidth=4, marker="o", markersize=8)
            ax.fill_between(range(n), vals[:n], color=acc, alpha=0.15)
            ax.set_xlim(-0.3, len(vals) - 0.7)
            ax.set_ylim(0, max(vals) * 1.15)
            ax.set_xticks(range(len(labels)), labels)
        else:
            bars = ax.bar(labels, [v * ease(p - i * 0.06) for i, v in enumerate(vals)], color=acc, width=0.6)
            ax.set_ylim(0, max(vals) * 1.18)
            for b, v in zip(bars, vals):
                if p > 0.55:
                    ax.text(b.get_x() + b.get_width() / 2, b.get_height() + max(vals) * 0.03, f"{v:g}", ha="center", color=fgc, fontsize=13, fontweight="bold")
        if kind != "pie":
            for sp in ("top", "right"):
                ax.spines[sp].set_visible(False)
            for sp in ("left", "bottom"):
                ax.spines[sp].set_color((*fgc, 0.35))
            ax.tick_params(colors=fgc, labelsize=12)
            ax.grid(axis="y", color=(*fgc, 0.12))
        buf = io.BytesIO()
        fig.savefig(buf, format="png", transparent=True)
        plt.close(fig)
        buf.seek(0)
        return Image.open(buf).convert("RGBA")

    def scene_frame(self, i, t):
        s = self.scenes[i]
        dur = max(1.0, float(s.get("duration") or 3))
        p = t / dur
        im = self.base_bg.copy()
        img = self.images[i]
        if img is not None:
            sc = 1.05 + 0.12 * p if s.get("animation") != "zoom-out" else 1.17 - 0.12 * p
            r = max(self.W / img.width, self.H / img.height) * sc
            res = img.resize((int(img.width * r), int(img.height * r)), Image.LANCZOS)
            dx = (res.width - self.W) // 2
            dy = (res.height - self.H) // 2
            im = res.crop((dx, dy, dx + self.W, dy + self.H))
            shade = Image.new("RGBA", (self.W, self.H))
            grad = np.linspace(0, 235, self.H).astype(np.uint8) * (np.linspace(0, 1, self.H) > 0.35)
            shade.putalpha(Image.fromarray(np.repeat(grad[:, None], self.W, 1)))
            colr = Image.new("RGBA", (self.W, self.H), (*self.bg, 255))
            im = Image.composite(colr, im.convert("RGBA"), shade.split()[-1]).convert("RGB")
        d = ImageDraw.Draw(im)
        vis = s.get("visual") or "kinetic"
        title, text = s.get("title") or "", s.get("text") or ""
        fb = F(FB, int(self.big * (0.62 if s.get("chart") or img is not None else 0.9)))
        enter = ease(p * dur / 0.7)
        if s.get("chart"):
            y = int(self.H * 0.07)
            self.centered(d, wrap(d, title, fb, self.W * 0.85), fb, y, self.fg)
            cimg = self.chart_frame(s, min(1, p / 0.7), i)
            if cimg is not None:
                im.paste(cimg, ((self.W - cimg.width) // 2, int(self.H * 0.3)), cimg)
        elif img is not None:
            lines = wrap(d, title, fb, self.W * 0.85)
            y0 = self.H - int(self.H * 0.1) - len(lines) * int(fb.size * 1.18) - (40 if text else 0)
            self.centered(d, lines, fb, y0 + int((1 - enter) * 40), self.fg)
            if text:
                self.centered(d, wrap(d, text, F(FR, int(self.big * 0.3)), self.W * 0.8)[:1], F(FR, int(self.big * 0.3)), self.H - int(self.H * 0.1), self.fg)
        elif vis == "counter" and s.get("number"):
            m = re.match(r"^([^\d]*)([\d.,]+)(.*)$", str(s["number"]))
            if m:
                v = float(m.group(2).replace(",", ".")) * ease(p / 0.6)
                dec = len(m.group(2).split(".")[1]) if "." in m.group(2) else 0
                num = f"{m.group(1)}{v:.{dec}f}{m.group(3)}"
            else:
                num = str(s["number"])
            fn = F(FB, int(self.big * 1.6))
            y = self.centered(d, [num], fn, int(self.H * 0.3), self.ac)
            self.centered(d, wrap(d, title, F(FB, int(self.big * 0.5)), self.W * 0.8), F(FB, int(self.big * 0.5)), y + 10, self.fg)
        elif vis == "list":
            y = self.centered(d, wrap(d, title, fb, self.W * 0.85), fb, int(self.H * 0.22), self.fg) + 24
            fi = F(FB, int(self.big * 0.4))
            for k, it in enumerate([x for x in re.split(r"\s*[·•;\n]\s*", text) if x][:5]):
                a = ease((p * dur - 0.4 - k * 0.25) / 0.5)
                if a <= 0:
                    continue
                x0 = int(self.W * 0.28 - (1 - a) * 60)
                d.ellipse((x0, y + 6, x0 + fi.size, y + 6 + fi.size), fill=self.ac)
                d.text((x0 + fi.size + 18, y), it, font=fi, fill=tuple(int(c * a + b * (1 - a)) for c, b in zip(self.fg, self.bg)))
                y += int(fi.size * 1.6)
        elif vis == "quote":
            full = text or title
            n = int(len(full) * min(1, p / 0.7))
            fq = F(FB, int(self.big * 0.6))
            self.centered(d, ["“"], F(FB, int(self.big * 1.8)), int(self.H * 0.12), self.ac)
            self.centered(d, wrap(d, full[:n] + ("|" if n < len(full) else ""), fq, self.W * 0.8), fq, int(self.H * 0.38), self.fg)
        else:
            lines = wrap(d, title, fb, self.W * 0.85)
            y = int(self.H * 0.36 + (1 - enter) * 50)
            y = self.centered(d, lines, fb, y, self.fg)
            if text:
                fs = F(FR, int(self.big * 0.33))
                a = ease((p * dur - 0.35) / 0.6)
                self.centered(d, wrap(d, text, fs, self.W * 0.75), fs, y + 18, tuple(int(c * a + b * (1 - a)) for c, b in zip(self.fg, self.bg)))
        # chiqish: oxirgi 0.3 s da qorayadi
        out = ease((dur - t) / 0.3)
        if out < 1:
            im = Image.blend(Image.new("RGB", im.size, self.bg), im, out)
        # progress + brend
        d = ImageDraw.Draw(im)
        gt = self.starts[i] + t
        d.rectangle((0, self.H - 5, int(self.W * gt / self.total), self.H), fill=self.ac)
        d.text((self.W - 24 - d.textlength(self.spec.get("brand", "AFEKS Design"), font=F(FB, 18)), 18), self.spec.get("brand", "AFEKS Design"), font=F(FB, 18), fill=tuple(int(c * 0.55 + b * 0.45) for c, b in zip(self.fg, self.bg)))
        return np.asarray(im)

    def make_frame(self, t):
        i = 0
        while i + 1 < len(self.scenes) and t >= self.starts[i + 1]:
            i += 1
        return self.scene_frame(i, t - self.starts[i])


def render(spec, out):
    r = Renderer(spec)
    fps = int(spec.get("fps", 30))
    clip = VideoClip(r.make_frame, duration=r.total)
    if spec.get("audio_url"):
        try:
            a = AudioFileClip(spec["audio_url"])
            clip = clip.with_audio(a.with_duration(min(a.duration, r.total)))
        except Exception as e:
            print("audio failed", e, file=sys.stderr)
    clip.write_videofile(out, fps=fps, codec="libx264", audio_codec="aac", preset="veryfast", ffmpeg_params=["-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart"], logger=None)
    return out


if __name__ == "__main__":
    render(json.load(open(sys.argv[1], encoding="utf-8")), sys.argv[2])
    print(json.dumps({"done": sys.argv[2]}))
