"""
Extracts a clean transparent PNG cutout of Giorgia Meloni from scratch/meloni_raw.bin
into public/assets/characters/meloni.png.
Removes pure white background + outer gold geometric triangle frame while keeping
hair strands, face, earrings, cream shirt collar, and dark blue blazer 100% intact.
"""
from collections import deque
import os
import struct
import zlib

W, H = 546, 562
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


def composite_on_dark(buf, out_path: str):
    h = len(buf)
    w = len(buf[0])
    out = []
    for y in range(h):
        row = []
        for x in range(w):
            r, g, b, a = buf[y][x]
            al = a / 255.0
            br, bg, bb = 38, 16, 42  # Dark romantic plum backdrop to expose any white halo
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


def is_white_or_gold_bg(x, y, r, g, b):
    l = 0.299 * r + 0.587 * g + 0.114 * b
    sat = max(r, g, b) - min(r, g, b)
    # 1. Pure white outer background
    if l > 236 and sat < 18:
        return True
    # 2. Outer geometric flat gold/tan frame strictly below shoulder height (never touches blonde hair y<265!)
    if y >= 252:
        # Never touch dark blue blazer (b > r + 8) or gold buttons inside chest (x=170..370, y=450..505)
        in_button_zone = (160 <= x <= 385 and 445 <= y <= 505)
        if not in_button_zone and b < r - 18 and r > 155 and g > 130 and b < 175:
            return True
    return False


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
                cx, cy = q.popleft()
                comp.append((cx, cy))
                for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                    nx, ny = cx + dx, cy + dy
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


def main():
    buf = load_bgra("meloni_raw.bin")

    # Flood-fill white background + outer gold geometric triangle frame from all 4 borders
    vis = [[False] * W for _ in range(H)]
    q = deque()
    for x in range(W):
        q.append((x, 0))
        q.append((x, H - 1))
    for y in range(H):
        q.append((0, y))
        q.append((W - 1, y))
    # Also seed enclosed white gaps inside right gold triangle outline
    for sx, sy in [(475, 430), (495, 480), (465, 505), (50, 440), (45, 360)]:
        if is_white_or_gold_bg(sx, sy, *buf[sy][sx][:3]):
            q.append((sx, sy))

    while q:
        x, y = q.popleft()
        if not (0 <= x < W and 0 <= y < H) or vis[y][x]:
            continue
        vis[y][x] = True
        r, g, b, _ = buf[y][x]
        if is_white_or_gold_bg(x, y, r, g, b):
            buf[y][x][3] = 0
            for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and not vis[ny][nx]:
                    q.append((nx, ny))

    keep_largest_component(buf)

    # Anti-halo 1px smooth feather along outer edge (kill bright white fringe around blonde hair!)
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
                    if l > 218 and n_trans >= 2:
                        buf[y][x][3] = 0
                    elif l > 205:
                        buf[y][x][3] = 115
                    elif n_trans >= 2:
                        buf[y][x][3] = 180
                    else:
                        buf[y][x][3] = 232

    cropped = auto_crop(buf, pad=4)
    # Trim neatly to bottom of blazer (clean crisp portrait!)
    out_path = os.path.join(OUT_DIR, "meloni.png")
    save_png(out_path, cropped)
    composite_on_dark(cropped, os.path.join(SCRATCH, "preview_meloni_dark.png"))


if __name__ == "__main__":
    main()
