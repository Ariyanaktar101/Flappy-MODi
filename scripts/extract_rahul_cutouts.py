"""
Extracts clean transparent PNG cutouts from the two user-uploaded Rahul Gandhi photos
(pure Python stdlib + raw RGBA dumps from System.Drawing).
Preserves original real photo faces, expressions, clothes, and hands 100%.
Also saves sky-blue composite preview PNGs in scratch/ for visual inspection.
"""
from collections import deque
import math
import os
import struct
import zlib

W, H = 335, 597
SCRATCH = r"C:\Users\user\.gemini\antigravity\brain\b8f3fefa-054d-44ef-8316-5e44ed1a52c0\scratch"
OUT_DIR = r"C:\Users\user\.gemini\antigravity\scratch\flappy-modi\public\assets\characters"
os.makedirs(OUT_DIR, exist_ok=True)


def load_bgra(name: str):
    raw = open(os.path.join(SCRATCH, name), "rb").read()
    buf = []
    for y in range(H):
        row = []
        off = y * W * 4
        for x in range(W):
            b, g, r, a = raw[off + x * 4 : off + x * 4 + 4]
            row.append([r, g, b, 255])
        buf.append(row)
    return buf


def save_png(path: str, buf):
    h = len(buf)
    w = len(buf[0])

    def chunk(ctype: bytes, data: bytes) -> bytes:
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    raw = bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):
            r, g, b, a = buf[y][x]
            raw.extend((int(max(0, min(255, r))), int(max(0, min(255, g))), int(max(0, min(255, b))), int(max(0, min(255, a)))))
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)
    print(f"Saved {path} ({w}x{h}, {len(png)} bytes)")


def composite_on_sky(buf, out_path: str):
    h = len(buf)
    w = len(buf[0])
    out = []
    for y in range(h):
        row = []
        for x in range(w):
            r, g, b, a = buf[y][x]
            al = a / 255.0
            # Bright Flappy Modi sky blue backdrop to reveal any halos or stray pixels
            br, bg, bb = 78, 178, 252
            row.append([
                int(r * al + br * (1.0 - al)),
                int(g * al + bg * (1.0 - al)),
                int(b * al + bb * (1.0 - al)),
                255,
            ])
        out.append(row)
    save_png(out_path, out)


def lum(px):
    return 0.299 * px[0] + 0.587 * px[1] + 0.114 * px[2]


def sat(px):
    return max(px[0], px[1], px[2]) - min(px[0], px[1], px[2])


def auto_crop(buf, pad=4):
    h = len(buf)
    w = len(buf[0])
    minx, miny, maxx, maxy = w, h, 0, 0
    for y in range(h):
        for x in range(w):
            if buf[y][x][3] > 20:
                minx = min(minx, x)
                maxx = max(maxx, x)
                miny = min(miny, y)
                maxy = max(maxy, y)
    minx = max(0, minx - pad)
    miny = max(0, miny - pad)
    maxx = min(w - 1, maxx + pad)
    maxy = min(h - 1, maxy + pad)
    return [row[minx : maxx + 1] for row in buf[miny : maxy + 1]]


def feather_and_defringe(buf, dark_thresh=42):
    h = len(buf)
    w = len(buf[0])
    alphas = [[buf[y][x][3] for x in range(w)] for y in range(h)]
    # Smooth 1px outer alpha edge
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            if alphas[y][x] == 255:
                n_trans = sum(
                    1
                    for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]
                    if alphas[y + dy][x + dx] == 0
                )
                if n_trans > 0:
                    # Slight anti-alias & kill dark JPEG rim halo
                    l = lum(buf[y][x])
                    if l < dark_thresh and n_trans >= 2:
                        buf[y][x][3] = 0
                    elif l < dark_thresh:
                        buf[y][x][3] = 110
                    elif n_trans >= 2:
                        buf[y][x][3] = 185
                    else:
                        buf[y][x][3] = 230


def keep_largest_component(buf):
    h = len(buf)
    w = len(buf[0])
    vis = [[False] * w for _ in range(h)]
    best = []
    for sy in range(h):
        for sx in range(w):
            if vis[sy][sx] or buf[sy][sx][3] == 0:
                continue
            q = deque([(sx, sy)])
            vis[sy][sx] = True
            comp = []
            while q:
                x, y = q.popleft()
                comp.append((x, y))
                for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < w and 0 <= ny < h and not vis[ny][nx] and buf[ny][nx][3] > 0:
                        vis[ny][nx] = True
                        q.append((nx, ny))
            if len(comp) > len(best):
                best = comp
    keep = set(best)
    for y in range(h):
        for x in range(w):
            if (x, y) not in keep:
                buf[y][x][3] = 0


def process_img1():
    buf = load_bgra("img1_raw.bin")

    # 1. Remove everything above head crown (y < 224) and clean wide text band outside head dome
    for y in range(H):
        for x in range(W):
            if y < 225:
                buf[y][x][3] = 0
            elif y < 252:
                # Natural head dome mask in the row band where white text "Rahul Gandhi warned" sits
                dx = (x - 165.0) / 28.5
                dy = (y - 258.0) / 33.5
                if dx * dx + dy * dy > 1.0:
                    buf[y][x][3] = 0
                else:
                    # Clean white overlay letter pixels overlapping top edge of dark hair
                    r, g, b, _ = buf[y][x]
                    if lum((r, g, b)) > 175 and sat((r, g, b)) < 26 and y < 246:
                        # Replace with natural dark brown-grey hair tone
                        buf[y][x] = [56, 51, 49, 255]

    # 1b. Direct surgical removal of tiny dark triangle between viewer-left forearm and white polo
    for y in range(405, 472):
        for x in range(106, 127):
            if lum(buf[y][x]) < 46 and sat(buf[y][x]) < 28:
                buf[y][x][3] = 0

    # 2. Flood-fill dark background from all borders (keeps dark hair, beard, skin, polo, khakis solid!)
    vis = [[False] * W for _ in range(H)]
    q = deque()
    for x in range(W):
        q.append((x, 225))
        q.append((x, H - 1))
    for y in range(225, H):
        q.append((0, y))
        q.append((W - 1, y))

    # Also seed dark triangles between torso and arms so no black blocks remain there
    seeds = [
        (106, 445), (109, 465), (112, 485),
        (114, 415), (117, 428), (118, 442), (119, 456),  # viewer-left inner elbow gap beside white polo
        (115, 470), (112, 490),
        (218, 445), (222, 465), (224, 485),
        (185, 560), (186, 580),  # gap between legs near bottom
    ]
    for sx, sy in seeds:
        if lum(buf[sy][sx]) < 62:
            q.append((sx, sy))

    def is_bg1(x, y):
        r, g, b, a = buf[y][x]
        if a == 0:
            return True
        l = lum((r, g, b))
        s = sat((r, g, b))
        # Dark studio background is strongly desaturated and low luminance
        if y < 252:
            return l < 42 and s < 28
        # Inner left arm/torso dark shadow gap beside bright white polo
        if 102 <= x <= 126 and 395 <= y <= 495:
            return l < 52 and s < 32
        # Lower area has slightly brighter warm clothing edge shadows vs dark grey BG
        if y > 490 and 120 <= x <= 212:
            # Protect khaki trouser shadows (khaki has higher R+G than B)
            return l < 24 and s < 14
        return l < 36 and s < 26

    while q:
        x, y = q.popleft()
        if not (0 <= x < W and 0 <= y < H) or vis[y][x]:
            continue
        vis[y][x] = True
        if is_bg1(x, y):
            buf[y][x][3] = 0
            for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and not vis[ny][nx]:
                    q.append((nx, ny))

    # 3. Also remove tiny disconnected specks & clean alpha edge
    keep_largest_component(buf)
    feather_and_defringe(buf, dark_thresh=44)
    cropped = auto_crop(buf, pad=4)

    out_path = os.path.join(OUT_DIR, "rahul-walk.png")
    save_png(out_path, cropped)
    composite_on_sky(cropped, os.path.join(SCRATCH, "preview_rahul_walk_sky.png"))


def inpaint_region(buf, x0, y0, x1, y1, mask_fn, sample_pad=6):
    # Collect clean reference border pixels outside mask_fn inside bounding box
    clean = []
    for y in range(max(0, y0 - sample_pad), min(H, y1 + sample_pad + 1)):
        for x in range(max(0, x0 - sample_pad), min(W, x1 + sample_pad + 1)):
            if not (x0 <= x <= x1 and y0 <= y <= y1):
                clean.append((x, y, buf[y][x][:3]))
    # Replace masked pixels via inverse-distance weighted interpolation from nearest ring of clean pixels
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            if not mask_fn(x, y, buf[y][x]):
                continue
            # Prefer nearest clean pixels horizontally/vertically
            num_r = num_g = num_b = den = 0.0
            for cx, cy, (cr, cg, cb) in clean:
                d2 = (x - cx) ** 2 + (y - cy) ** 2
                if d2 < 1:
                    continue
                if d2 > 625:
                    continue
                w = 1.0 / (d2 * d2)
                num_r += cr * w
                num_g += cg * w
                num_b += cb * w
                den += w
            if den > 0:
                buf[y][x][0] = int(num_r / den)
                buf[y][x][1] = int(num_g / den)
                buf[y][x][2] = int(num_b / den)


def process_img2():
    buf = load_bgra("img2_raw.bin")

    # 1. Remove yellow "Pappu" text + any anti-aliased yellow/brown/dark fringe around (198..288, 405..446)
    yellow_mask = [[False] * W for _ in range(H)]
    for y in range(404, 447):
        for x in range(196, 289):
            r, g, b = buf[y][x][:3]
            # Catch bright yellow, muted yellow fringe, and dark outline inside text box
            is_yel = (r > 125 and g > 110 and b < r - 28 and b < g - 20)
            is_dark = (202 <= x <= 284 and 411 <= y <= 438 and lum((r, g, b)) < 165)
            if is_yel or is_dark:
                yellow_mask[y][x] = True

    pset = set()
    for y in range(403, 448):
        for x in range(195, 290):
            if yellow_mask[y][x]:
                pset.add((x, y))
                continue
            # Dilate by 2px around yellow text to wipe residual halo
            hit = False
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < W and 0 <= ny < H and yellow_mask[ny][nx]:
                        hit = True
                        break
                if hit:
                    break
            if hit:
                # Preserve clean bright white shirt pixels strictly away from yellow hue
                r, g, b = buf[y][x][:3]
                if not (r > 235 and g > 235 and b > 232):
                    pset.add((x, y))

    # Multi-pass smooth neighbor fill so collar, shirt, and chin blend seamlessly!
    for _ in range(20):
        if not pset:
            break
        updates = []
        for x, y in list(pset):
            nbrs = [
                buf[y + dy][x + dx][:3]
                for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, 1), (-1, 1), (1, -1)]
                if 0 <= x + dx < W and 0 <= y + dy < H and (x + dx, y + dy) not in pset
            ]
            if nbrs:
                rr = sum(c[0] for c in nbrs) // len(nbrs)
                gg = sum(c[1] for c in nbrs) // len(nbrs)
                bb = sum(c[2] for c in nbrs) // len(nbrs)
                updates.append((x, y, rr, gg, bb))
        for x, y, rr, gg, bb in updates:
            buf[y][x][0] = rr
            buf[y][x][1] = gg
            buf[y][x][2] = bb
            pset.remove((x, y))

    # 2. Remove "Comedyvibe.in" watermark logo at bottom center of white kurta (x=125..210, y=528..560)
    # Use bright kurta cotton samples directly adjacent (keeps shirt wrinkles subtle and seamless!)
    wm_set = set()
    for y in range(525, 560):
        for x in range(125, 212):
            if lum(buf[y][x]) < 238:
                wm_set.add((x, y))
    for _ in range(14):
        updates = []
        for x, y in list(wm_set):
            nbrs = [
                buf[y + dy][x + dx][:3]
                for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]
                if 0 <= x + dx < W and 0 <= y + dy < H and (x + dx, y + dy) not in wm_set
            ]
            if nbrs:
                updates.append((
                    x, y,
                    sum(c[0] for c in nbrs) // len(nbrs),
                    sum(c[1] for c in nbrs) // len(nbrs),
                    sum(c[2] for c in nbrs) // len(nbrs),
                ))
        for x, y, rr, gg, bb in updates:
            buf[y][x][0] = rr
            buf[y][x][1] = gg
            buf[y][x][2] = bb
            wm_set.remove((x, y))

    # 3. Clean background removal preserving BOTH raised hands, cap, dark hair, and sleeves 100%
    vis = [[False] * W for _ in range(H)]
    q = deque()
    for x in range(W):
        q.append((x, 0))
    for y in range(0, 325):
        q.append((0, y))
        q.append((W - 1, y))
    for sx, sy in [(295, 290), (50, 390), (20, 405), (274, 340), (56, 368), (275, 368)]:
        if lum(buf[sy][sx]) < 56 and buf[sy][sx][0] < 72:
            q.append((sx, sy))

    def is_bg2(x, y):
        r, g, b, _ = buf[y][x]
        l = lum((r, g, b))
        # Dark reddish-brown backdrop is always low luminance & low red (< 82)
        # Never touch the bright hands, white cap, white sleeves, or dark hair inside the head oval!
        hx = (x - 166.0) / 108.0
        hy = (y - 258.0) / 140.0
        if hx * hx + hy * hy <= 1.0:
            return False
        # Protect right hand & wrist area (x>=270, y<=265) strictly by dark-brown bg test
        if x >= 270 and y <= 265:
            return l < 52 and r < 68 and g < 48 and b < 45
        if y < 345:
            return l < 64 and r < 82 and g < 62 and b < 58
        if 10 <= x <= 102 and 355 <= y <= 435:
            return l < 56 and r < 72
        if 252 <= x <= W and 255 <= y <= 395:
            return l < 58 and r < 74
        return False

    while q:
        x, y = q.popleft()
        if not (0 <= x < W and 0 <= y < H) or vis[y][x]:
            continue
        vis[y][x] = True
        if is_bg2(x, y):
            buf[y][x][3] = 0
            for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and not vis[ny][nx]:
                    q.append((nx, ny))

    feather_and_defringe(buf, dark_thresh=52)
    cropped = auto_crop(buf, pad=2)

    out_path = os.path.join(OUT_DIR, "rahul-closeup.png")
    save_png(out_path, cropped)
    composite_on_sky(cropped, os.path.join(SCRATCH, "preview_rahul_closeup_sky.png"))


if __name__ == "__main__":
    process_img1()
    process_img2()
    print("Done! Both cutouts saved to public/assets/characters/ and sky previews in scratch/.")
