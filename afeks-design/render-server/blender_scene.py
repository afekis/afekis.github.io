"""AFEKS Design — Blender (bpy) 3D motion render.

Ishga tushirish:  python blender_scene.py spec.json out.mp4
spec: {"title","aspect","fps","theme":{"bg","fg","accent"},"scenes":[{"visual","title","text","number","image","duration"}],"audio_url"}
Har sahna: 3D hajmli sarlavha (bevel + yorug'lik), kamera harakati, ostida izoh matni.
visual=counter -> raqam 0 dan qiymatgacha sanaydi; image bo'lsa -> 3D karta ustida rasm.
"""
import json, math, os, re, subprocess, sys, tempfile, urllib.request

import bpy

FONT_BOLD = os.environ.get("AFEKS_FONT_BOLD", "/usr/share/fonts/opentype/inter/Inter-Bold.otf")
FONT_REG = os.environ.get("AFEKS_FONT", "/usr/share/fonts/opentype/inter/Inter-Regular.otf")
SIZES = {"16:9": (1280, 720), "9:16": (720, 1280), "1:1": (1080, 1080)}


def hex_rgb(h, fallback=(0.1, 0.8, 0.4)):
    m = re.fullmatch(r"#?([0-9a-fA-F]{6})", str(h or "").strip())
    if not m:
        return fallback
    v = m.group(1)
    srgb = [int(v[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    # sRGB -> linear (Blender rang maydoni chiziqli)
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb)


def font(path):
    try:
        return bpy.data.fonts.load(path, check_existing=True)
    except Exception:
        return None


def material(name, rgb, emission=0.0, rough=0.35, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.diffuse_color = (*[min(1.0, c * (1 + emission * 0.4)) for c in rgb], 1)  # Workbench uchun
    m.roughness = rough
    m.metallic = metal
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emission:
        b.inputs["Emission Color"].default_value = (*rgb, 1)
        b.inputs["Emission Strength"].default_value = emission
    return m


def wrap(text, n):
    words, lines, cur = str(text or "").split(), [], ""
    for w in words:
        if len(cur) + len(w) + 1 > n and cur:
            lines.append(cur)
            cur = w
        else:
            cur = (cur + " " + w).strip()
    if cur:
        lines.append(cur)
    return "\n".join(lines[:4])


def text_obj(body, fnt, size, extrude, mat, y=0.0, z=0.0, name="txt"):
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = body
    if fnt:
        cu.font = fnt
    cu.size = size
    cu.extrude = extrude
    cu.bevel_depth = extrude * 0.25 if extrude else 0
    cu.bevel_resolution = 3
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    cu.space_line = 1.05
    ob = bpy.data.objects.new(name, cu)
    ob.location = (0, y, z)
    ob.rotation_euler = (math.radians(90), 0, 0)
    ob.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def image_card(path, aspect_w, aspect_h, y=0.6):
    img = bpy.data.images.load(path)
    w, h = img.size
    r = (w / h) if h else 1.6
    bpy.ops.mesh.primitive_plane_add(size=1)
    pl = bpy.context.active_object
    W = 6.2 if aspect_w >= aspect_h else 4.0
    pl.scale = (W, W / r, 1)
    pl.rotation_euler = (math.radians(90), 0, 0)
    pl.location = (0, y, 0.4)
    m = bpy.data.materials.new("img")
    m.use_nodes = True
    nt = m.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    bsdf = nt.nodes.get("Principled BSDF")
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 0.6
    bsdf.inputs["Roughness"].default_value = 0.6
    pl.data.materials.append(m)
    return pl


def key(ob, frame, loc=None, rot=None, scale=None):
    if loc is not None:
        ob.location = loc
        ob.keyframe_insert("location", frame=frame)
    if rot is not None:
        ob.rotation_euler = rot
        ob.keyframe_insert("rotation_euler", frame=frame)
    if scale is not None:
        ob.scale = scale
        ob.keyframe_insert("scale", frame=frame)



def morph_blob(mat, x, z, f0, f1, size=1.5, name="morph"):
    """Shape keys (bpy.types.Key) bilan morf: shar → kub → to'lqinli shakl → shar."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=size, location=(x, 0.6, z))
    ob = bpy.context.active_object
    ob.name = name
    ob.data.materials.append(mat)
    for poly in ob.data.polygons:
        poly.use_smooth = True
    ob.shape_key_add(name="Basis", from_mix=False)          # Key.reference_key
    cube = ob.shape_key_add(name="Kub", from_mix=False)
    wave = ob.shape_key_add(name="Toʻlqin", from_mix=False)
    for i, v in enumerate(ob.data.vertices):
        co = v.co
        m = max(abs(co.x), abs(co.y), abs(co.z)) or 1.0
        cube.data[i].co = co * (size / m) * 0.8
        r = co.length or 1.0
        th = math.atan2(co.y, co.x)
        ph = math.acos(max(-1.0, min(1.0, co.z / r)))
        wave.data[i].co = co * (1 + 0.2 * math.sin(6 * th) * math.sin(4 * ph))
    ob.data.shape_keys.use_relative = True                   # Key.use_relative
    n = max(1, f1 - f0)
    for sk, frames in ((cube, [(0, 0), (0.12, 0), (0.38, 1), (0.55, 0)]), (wave, [(0, 0), (0.5, 0), (0.75, 1), (1.0, 0.25)])):
        for t, val in frames:
            sk.value = val
            sk.keyframe_insert("value", frame=f0 + int(n * t))
    key(ob, f0, rot=(0, 0, 0))
    key(ob, f1, rot=(math.radians(20), math.radians(-15), math.radians(220)))
    return ob


def smooth_all():
    for ob in bpy.data.objects:
        ad = ob.animation_data
        if not ad or not ad.action:
            continue
        try:
            curves = ad.action.fcurves
        except AttributeError:  # Blender 5: layered actions
            curves = [fc for layer in ad.action.layers for strip in layer.strips for bag in strip.channelbags for fc in bag.fcurves]
        for fc in curves:
            for kp in fc.keyframe_points:
                kp.interpolation = "BEZIER"
                kp.easing = "AUTO"


def download(url, d):
    if not url:
        return None
    try:
        p = os.path.join(d, f"img_{abs(hash(url)) % 10**8}.img")
        req = urllib.request.Request(url, headers={"User-Agent": "AFEKS-render/1.0"})
        with urllib.request.urlopen(req, timeout=40) as r, open(p, "wb") as f:
            f.write(r.read())
        return p
    except Exception as e:  # rasm bo'lmasa ham sahna chiqadi
        print("image download failed", e, file=sys.stderr)
        return None


def build(spec, workdir):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    W, H = SIZES.get(spec.get("aspect", "16:9"), SIZES["16:9"])
    fps = int(spec.get("fps", 24))
    sc.render.resolution_x, sc.render.resolution_y = W, H
    sc.render.fps = fps
    sc.render.resolution_percentage = int(os.environ.get("AFEKS_RES_PCT", "100"))
    engine = os.environ.get("AFEKS_ENGINE") or ("BLENDER_EEVEE" if os.path.exists("/dev/nvidia0") else "BLENDER_WORKBENCH")
    try:
        sc.render.engine = engine
    except TypeError:
        sc.render.engine = "BLENDER_EEVEE_NEXT"
    if sc.render.engine == "CYCLES":
        sc.cycles.samples = int(os.environ.get("AFEKS_SAMPLES", "12"))
        sc.cycles.use_denoising = True
        sc.cycles.max_bounces = 4
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = os.environ.get("AFEKS_GPU", "CUDA")
            prefs.get_devices()
            if any(d.type != "CPU" for d in prefs.devices):
                for d in prefs.devices: d.use = True
                sc.cycles.device = "GPU"
        except Exception:
            pass
    else:
        try:
            sc.eevee.taa_render_samples = int(os.environ.get("AFEKS_SAMPLES", "32"))
        except Exception:
            pass
    if sc.render.engine == "BLENDER_WORKBENCH":
        sh = sc.display.shading
        sh.light = "STUDIO"
        sh.color_type = "MATERIAL"
        sh.show_shadows = True
        sh.shadow_intensity = 0.35
        sh.show_cavity = True
        sh.cavity_type = "BOTH"
        sh.show_specular_highlight = True
        sc.display.render_aa = os.environ.get("AFEKS_AA", "8")
    sc.view_settings.view_transform = "AgX" if "AgX" in [v.identifier for v in type(sc.view_settings).bl_rna.properties["view_transform"].enum_items] else "Filmic"

    th = spec.get("theme") or {}
    bg = hex_rgb(th.get("bg"), (0.004, 0.008, 0.006))
    fg = hex_rgb(th.get("fg"), (0.85, 0.9, 0.87))
    ac = hex_rgb(th.get("accent"), (0.02, 0.7, 0.16))

    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (*bg, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    world.color = bg
    sc.world = world

    # Pol (aks berish uchun) va yorug'lik
    bpy.ops.mesh.primitive_plane_add(size=2000, location=(0, 0, -3.4))
    floor = bpy.context.active_object
    floor.data.materials.append(material("floor", tuple(c * 0.6 for c in bg), rough=0.18, metal=0.2))
    floor.visible_shadow = True
    for i, (x, z, e, col) in enumerate([(-6, 5, 900, (1, 1, 1)), (6, 3, 500, ac), (0, -4, 300, fg)]):
        ld = bpy.data.lights.new(f"l{i}", "AREA")
        ld.energy = e
        ld.size = 6
        ld.color = col
        lo = bpy.data.objects.new(f"l{i}", ld)
        lo.location = (x, -6, z)
        lo.rotation_euler = (math.radians(70), 0, math.radians(-x * 4))
        sc.collection.objects.link(lo)

    cam_d = bpy.data.cameras.new("cam")
    cam_d.lens = 40
    cam = bpy.data.objects.new("cam", cam_d)
    sc.collection.objects.link(cam)
    sc.camera = cam

    fb, fr = font(FONT_BOLD), font(FONT_REG)
    m_title = material("title", fg, rough=0.25, metal=0.1)
    m_acc = material("acc", ac, emission=1.6, rough=0.3)
    m_sub = material("sub", fg, emission=0.4, rough=0.6)

    portrait = H > W
    wrapn = 14 if portrait else 22
    tsize = 0.95 if portrait else 1.15
    frame = 1
    counters = []
    scenes = spec.get("scenes") or []
    for idx, s in enumerate(scenes):
        dur = max(1.5, float(s.get("duration") or 4))
        n = int(round(dur * fps))
        f0, f1 = frame, frame + n - 1
        X = idx * 40.0  # har sahna o'z "orolida"
        objs = []
        img_path = download(s.get("image"), workdir)
        has_img = bool(img_path)
        if has_img:
            card = image_card(img_path, W, H)
            card.location.x += X
            objs.append(card)
        vis = str(s.get("visual") or "")
        title = wrap(s.get("title") or "", wrapn)
        zt = -1.6 if has_img else 0.5
        if vis == "morph" and not has_img:
            zt = -1.5
            blob = morph_blob(m_acc, X, 1.05, f0, f0 + n - 1, size=1.1 if portrait else 1.2, name=f"morph{idx}")
            objs.append(blob)
        if vis == "counter" and s.get("number"):
            num = text_obj(str(s["number"]), fb, tsize * 2.4, 0.18, m_acc, z=zt + 1.4, name=f"num{idx}")
            num.location.x += X
            counters.append((num, str(s["number"]), f0, f0 + int(n * 0.6)))
            objs.append(num)
            t = text_obj(title, fb, tsize * 0.7, 0.06, m_title, z=zt - 0.6, name=f"t{idx}")
        else:
            t = text_obj(title, fb, tsize * (0.8 if has_img else 1.0), 0.14, m_acc if vis in ("kinetic", "logo") else m_title, z=zt, name=f"t{idx}")
        t.location.x += X
        objs.append(t)
        sub = wrap(s.get("text") or "", wrapn + 12)
        if sub and not has_img:
            st = text_obj(sub, fr, tsize * 0.36, 0.0, m_sub, z=zt - 1.9, name=f"s{idx}")
            st.location.x += X
            objs.append(st)
        # Ob'ektlar: pastdan, aylanib, kattalashib kirib keladi
        for k, ob in enumerate(objs):
            base = ob.location.copy()
            rot = ob.rotation_euler.copy()
            s0 = tuple(ob.scale)
            d = min(int(fps * 0.8), n // 3)
            key(ob, f0 + k * 3, loc=(base.x, base.y + 3, base.z - 1.2), rot=(rot.x, rot.y + math.radians(-18), rot.z), scale=tuple(v * 0.6 for v in s0))
            key(ob, f0 + k * 3 + d, loc=tuple(base), rot=tuple(rot), scale=s0)
            key(ob, f1, loc=(base.x, base.y - 0.4, base.z), rot=(rot.x, rot.y + math.radians(4), rot.z), scale=s0)
        # Kamera: sekin yaqinlashish va yon tomonga siljish
        side = 1 if idx % 2 == 0 else -1
        key(cam, f0, loc=(X - 2.2 * side, -13.5, 1.4), rot=(math.radians(86), 0, math.radians(-8 * side)))
        key(cam, f1, loc=(X + 1.2 * side, -10.5, 0.9), rot=(math.radians(88), 0, math.radians(5 * side)))
        frame += n
    sc.frame_start, sc.frame_end = 1, frame - 1
    smooth_all()
    # Kamera sahnalar orasida "sakramasin" — kesish (constant) qilamiz
    return counters


def count_text(final, p):
    m = re.match(r"^([^\d]*)([\d.,]+)(.*)$", final)
    if not m:
        return final
    pre, num, post = m.groups()
    try:
        v = float(num.replace(",", "."))
    except ValueError:
        return final
    cur = v * (1 - (1 - p) ** 3)
    s = f"{cur:.{len(num.split('.')[1]) if '.' in num else 0}f}"
    return pre + s + post


def render(spec, out):
    global sc
    work = tempfile.mkdtemp(prefix="afeks_blend_")
    counters = build(spec, work)
    sc = bpy.context.scene
    frames = os.path.join(work, "f")
    os.makedirs(frames, exist_ok=True)
    sc.render.image_settings.file_format = "PNG"
    total = sc.frame_end
    only = os.environ.get("AFEKS_ONLY_FRAME")

    def upd(scene, *_):
        f = scene.frame_current
        for ob, final, a, b in counters:
            p = 0 if f < a else 1 if f >= b else (f - a) / max(1, b - a)
            ob.data.body = count_text(final, p)
        if f % 12 == 0:
            print(json.dumps({"progress": round(f / total, 3)}), flush=True)

    bpy.app.handlers.frame_change_pre.append(upd)
    if only:
        sc.frame_set(int(only))
        sc.render.filepath = os.path.join(frames, f"{int(only):05d}.png")
        bpy.ops.render.render(write_still=True)
        return sc.render.filepath
    sc.render.filepath = os.path.join(frames, "#####")
    try:
        bpy.ops.render.render(animation=True)
    except RuntimeError as e:  # GPU/EGL bo'lmasa — tezkor Workbench bilan qayta
        print("render engine failed, workbench fallback:", e, file=sys.stderr)
        os.environ["AFEKS_ENGINE"] = "BLENDER_WORKBENCH"
        counters[:] = build(spec, work)
        sc = bpy.context.scene
        sc.render.image_settings.file_format = "PNG"
        sc.render.filepath = os.path.join(frames, "#####")
        bpy.app.handlers.frame_change_pre.append(upd)
        bpy.ops.render.render(animation=True)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(sc.render.fps), "-i", os.path.join(frames, "%05d.png")]
    audio = spec.get("audio_url")
    if audio:
        cmd += ["-i", audio, "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "160k", "-shortest"]
    cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]
    subprocess.run(cmd, check=True)
    return out


if __name__ == "__main__":
    spec = json.load(open(sys.argv[1], encoding="utf-8"))
    render(spec, sys.argv[2])
    print(json.dumps({"done": sys.argv[2]}))
