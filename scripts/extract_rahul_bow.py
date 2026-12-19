"""
Extracts a clean transparent PNG cutout of the 3rd uploaded Rahul Gandhi image (cap + tongue-out + bow)
from scratch/img3_raw.bin into public/assets/characters/rahul-bow.png.
Completely removes the dark-green handprint background and the top gold "MY PAPPU" text.
Preserves the original face, expression, cap, scarf, kurta, arrow, and wooden bow 100%.
"""
from collections import deque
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


def is_dark_green_bg(r, g, b):
    l = 0.299 * r + 0.587 * g + 0.114 * b
    if l > 82:
        return False
    # Classic dark green pattern (with subtle lighter green hand silhouettes)
    if g >= r + 3 and g >= b + 2 and l < 76:
        return True
    # Near-black shadows in dark green backdrop
    if l < 28 and g >= r - 2:
        return True
    # Muted forest green transition pixels
    if g > r and r < 52 and g < 72 and b < 60:
        return True
    return False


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


def process_bow():
    buf = load_bgra("img3_raw.bin")

    # 1. Remove top gold "MY PAPPU" text completely (preserving only the wooden bow top tip on far right!)
    for y in range(0, 106):
        for x in range(W):
            if y < 60:
                buf[y][x][3] = 0
            elif x < 292 and y < 96:
                buf[y][x][3] = 0
            elif x < 276 and y < 106:
                buf[y][x][3] = 0

    # 2. Flood-fill dark green background from outer borders AND inside the bowstring/head gap
    vis = [[False] * W for _ in range(H)]
    q = deque()
    for x in range(W):
        q.append((x, 0))
        q.append((x, 96))
    for y in range(0, H):
        q.append((0, y))
        q.append((W - 1, y))
    # Safe seeds strictly inside the dark green backdrop pockets between head/bowstring/bow
    for sx, sy in [
        (30, 140), (35, 220), (25, 310),
        (215, 130), (235, 195), (230, 265), (235, 315),
        (268, 250), (280, 310), (288, 370),
        (295, 185), (308, 250), (305, 340),
        (272, 412), (242, 405),
    ]:
        r, g, b, _ = buf[sy][sx]
        if is_dark_green_bg(r, g, b):
            q.append((sx, sy))

    # Protect face/hair/beard interior against accidental nibbling
    def in_head_core(x, y):
        hx = (x - 144.0) / 52.0
        hy = (y - 230.0) / 72.0
        return hx * hx + hy * hy <= 1.0

    while q:
        x, y = q.popleft()
        if not (0 <= x < W and 0 <= y < H) or vis[y][x]:
            continue
        vis[y][x] = True
        r, g, b, a = buf[y][x]
        if a == 0 or (not in_head_core(x, y) and is_dark_green_bg(r, g, b)):
            buf[y][x][3] = 0
            for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and not vis[ny][nx]:
                    q.append((nx, ny))

    # 3. Also catch any isolated enclosed dark-green gaps inside the bowstring/arrow area
    # (keep the dark arrow feather at x=212..262, y=408..438 and wooden bow tip x>=285 solid!)
    for y in range(96, 445):
        for x in range(195, W):
            if in_head_core(x, y):
                continue
            if 210 <= x <= 268 and 406 <= y <= 440:
                continue
            if x >= 285 and y <= 145 and buf[y][x][0] > buf[y][x][1]:
                continue
            r, g, b, a = buf[y][x]
            if a > 0 and is_dark_green_bg(r, g, b):
                buf[y][x][3] = 0

    # 4. Also clear any tiny floating dark-green/gold speck left above the cap/bow (y < 110 except bow knob)
    for y in range(58, 112):
        for x in range(0, 282):
            buf[y][x][3] = 0

    # 5. Clean 1px outer green fringe & feather edge smoothly
    alphas = [[buf[y][x][3] for x in range(W)] for y in range(H)]
    for y in range(1, H - 1):
        for x in range(1, W - 1):
            if alphas[y][x] == 255:
                n_trans = sum(
                    1
                    for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]
                    if alphas[y + dy][x + dx] == 0
                )
                if n_trans > 0:
                    r, g, b, _ = buf[y][x]
                    l = lum((r, g, b))
                    # Despill faint green rim halo
                    if g > r and g > b:
                        buf[y][x][1] = max(r, b)
                    if n_trans >= 2 and l < 64 and g >= r - 2:
                        buf[y][x][3] = 0
                    elif n_trans >= 2:
                        buf[y][x][3] = 175
                    elif l < 58 and g >= r - 4:
                        buf[y][x][3] = 120
                    else:
                        buf[y][x][3] = 230

    # Keep only the main subject (+ bow/arrow connected or close) by dropping tiny isolated specks (< 25px)
    vis2 = [[False] * W for _ in range(H)]
    for sy in range(H):
        for sx in range(W):
            if vis2[sy][sx] or buf[sy][sx][3] == 0:
                continue
            q2 = deque([(sx, sy)])
            vis2[sy][sx] = True
            comp = []
            while q2:
                cx, cy = q2.popleft()
                comp.append((cx, cy))
                for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < W and 0 <= ny < H and not vis2[ny][nx] and buf[ny][nx][3] > 0:
                        vis2[ny][nx] = True
                        q2.append((nx, ny))
            if len(comp) < 40:
                for cx, cy in comp:
                    buf[cy][cx][3] = 0

    cropped = auto_crop(buf, pad=3)
    out_path = os.path.join(OUT_DIR, "rahul-bow.png")
    save_png(out_path, cropped)
    composite_on_sky(cropped, os.path.join(SCRATCH, "preview_rahul_bow_sky.png"))


if __name__ == "__main__":
    process_bow()
