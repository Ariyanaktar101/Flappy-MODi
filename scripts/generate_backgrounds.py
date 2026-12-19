"""Generate pixel-art background PNG assets (sky.png, clouds.png, ground.png) with pure Python stdlib."""
import math
import os
import random
import struct
import zlib

OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "backgrounds")
os.makedirs(OUT_DIR, exist_ok=True)


def save_png(path: str, w: int, h: int, pixels: bytearray):
    def chunk(ctype: bytes, data: bytes) -> bytes:
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    raw = bytearray()
    stride = w * 4
    for y in range(h):
        raw.append(0)
        raw.extend(pixels[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)
    print(f"Wrote {os.path.basename(path)} ({w}x{h}, {len(png)} bytes)")


def set_px(buf: bytearray, w: int, h: int, x: int, y: int, rgba):
    if 0 <= x < w and 0 <= y < h:
        i = (y * w + x) * 4
        buf[i : i + 4] = bytes(rgba)


def make_sky():
    w, h = 256, 256
    buf = bytearray(w * h * 4)
    stops = [
        (0.0, (42, 134, 238)),
        (0.45, (86, 179, 252)),
        (0.80, (148, 214, 255)),
        (1.0, (194, 236, 255)),
    ]
    for y in range(h):
        t = y / (h - 1)
        for j in range(len(stops) - 1):
            t0, c0 = stops[j]
            t1, c1 = stops[j + 1]
            if t0 <= t <= t1:
                u = (t - t0) / (t1 - t0)
                r = int(c0[0] + (c1[0] - c0[0]) * u)
                g = int(c0[1] + (c1[1] - c0[1]) * u)
                b = int(c0[2] + (c1[2] - c0[2]) * u)
                break
        for x in range(w):
            set_px(buf, w, h, x, y, (r, g, b, 255))
    save_png(os.path.join(OUT_DIR, "sky.png"), w, h, buf)


def make_clouds():
    w, h = 512, 140
    buf = bytearray(w * h * 4)
    clouds = [
        (78, 56, [(0, 0, 26), (-22, 8, 18), (24, 8, 20), (-36, 15, 12), (40, 14, 13)]),
        (246, 40, [(0, 0, 30), (-28, 10, 21), (30, 10, 22), (-46, 18, 13), (48, 17, 14)]),
        (418, 66, [(0, 0, 24), (-20, 8, 16), (22, 8, 18), (-34, 14, 11)]),
    ]
    for cx, cy, puffs in clouds:
        for y in range(0, h, 2):
            for x in range(0, w, 2):
                inside = False
                min_d = 999.0
                for px, py, rad in puffs:
                    d = math.hypot(x - (cx + px), (y - (cy + py)) * 1.15)
                    if d <= rad:
                        inside = True
                        min_d = min(min_d, d / rad)
                if inside:
                    bottom = y > cy + 12
                    if bottom:
                        col = (206, 232, 255, 255)
                    elif min_d > 0.78 and y > cy + 4:
                        col = (228, 243, 255, 255)
                    else:
                        col = (255, 255, 255, 255)
                    for dy in range(2):
                        for dx in range(2):
                            set_px(buf, w, h, x + dx, y + dy, col)
    save_png(os.path.join(OUT_DIR, "clouds.png"), w, h, buf)


def make_ground():
    # Crisp 64x64 seamless pixel-art grass-top + rich terracotta dirt tile
    w, h = 64, 64
    buf = bytearray(w * h * 4)
    rng = random.Random(101)
    # Dirt base
    dirt_pal = [(179, 106, 48, 255), (156, 86, 36, 255), (199, 126, 62, 255), (132, 69, 28, 255)]
    for y in range(0, h, 4):
        for x in range(0, w, 4):
            if y < 12:
                # Grass top
                col = (122, 214, 52, 255) if y == 0 else ((84, 184, 42, 255) if y == 4 else (56, 148, 34, 255))
                if y == 0 and (x // 4) % 3 == 0:
                    col = (158, 238, 72, 255)
            elif y == 12:
                # Jagged overhang grass shadow
                col = (56, 148, 34, 255) if (x // 4) % 2 == 0 else (112, 60, 22, 255)
            else:
                # Checkered retro soil pebbles
                idx = ((x // 4) + (y // 4) + rng.randint(0, 1)) % len(dirt_pal)
                col = dirt_pal[idx]
                if y >= 52 and (x // 4) % 2 == 0:
                    col = (124, 62, 24, 255)
            for dy in range(4):
                for dx in range(4):
                    set_px(buf, w, h, x + dx, y + dy, col)
    # Dark crisp pixel border under grass top
    for x in range(0, w):
        set_px(buf, w, h, x, 0, (42, 102, 26, 255))
        set_px(buf, w, h, x, 1, (42, 102, 26, 255))
    save_png(os.path.join(OUT_DIR, "ground.png"), w, h, buf)


if __name__ == "__main__":
    make_sky()
    make_clouds()
    make_ground()
