"""
Extracts a clean transparent PNG cutout of the uploaded portrait (mamata-pillar.png)
from scratch/mamata_raw.bin into public/assets/characters/mamata-pillar.png.
Preserves the original face, hair bun, earring, blouse, and white saree 100%.
"""
from collections import deque
import os
import struct
import zlib

W, H = 299, 225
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


def is_bg_tent(x, y, r, g, b):
    l = 0.299 * r + 0.587 * g + 0.114 * b
    # Protect warm skin (face, forehead, neck, ear) and teal blouse strictly
    if r > g + 12 and r > b + 16:
        return False
    # Protect pure bright white saree & shoulder pleats
    if l > 206 and (b - r) < 22 and not (x >= 245 and y <= 65):
        return False
    # Protect patterned inner white saree/blouse/neck shadow strictly inside torso
    if 145 <= x <= 190 and 125 <= y <= 225:
        return False
    # Protect dark hair bun/crown (deep low lum, neutral/warm)
    if l < 60 and (b - r) < 18:
        return False
    # Clear top-right flag corner strictly outside forehead/hair
    if x >= 262 and y <= 62:
        return True
    if x >= 238 and y <= 28 and (b >= r + 4 or g >= r + 6):
        return True
    # Lavender/grey-blue tent fabric has clear blue dominance (b > r + 10, b > g + 8)
    if b >= r + 10 and b >= g + 8 and l < 214:
        return True
    # Subtle warm-grey fold along far-left upper tent edge
    if x < 110 and y < 120 and l < 186 and b >= r - 2 and b >= g - 4 and (r - g) < 16:
        return True
    # Clear right-side lavender tent strictly to the right of her white saree front edge
    if x > 224 and y > 90 and l < 192 and b >= r + 6:
        return True
    return False


def auto_crop(buf, pad=3):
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


def main():
    buf = load_bgra("mamata_raw.bin")

    # Flood-fill lavender/grey tent backdrop from top, left, and right borders
    vis = [[False] * W for _ in range(H)]
    q = deque()
    for x in range(W):
        q.append((x, 0))
    for y in range(H):
        q.append((0, y))
        q.append((W - 1, y))
    # Clear isolated top-right flag corner safely right of her forehead/eyebrow
    for y in range(0, 62):
        for x in range(266, W):
            q.append((x, y))

    while q:
        x, y = q.popleft()
        if not (0 <= x < W and 0 <= y < H) or vis[y][x]:
            continue
        vis[y][x] = True
        r, g, b, _ = buf[y][x]
        if is_bg_tent(x, y, r, g, b):
            buf[y][x][3] = 0
            for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H and not vis[ny][nx]:
                    q.append((nx, ny))

    # Trim tiny stray left-shoulder tent speck and lower-right lavender wedge beside white saree
    for y in range(138, 168):
        for x in range(0, 34):
            r, g, b, _ = buf[y][x]
            if lum((r, g, b)) < 185:
                buf[y][x][3] = 0
    for y in range(130, 212):
        for x in range(190, 224):
            r, g, b, _ = buf[y][x]
            if b >= r + 8 and b >= g + 6 and lum((r, g, b)) < 195:
                buf[y][x][3] = 0

    keep_largest_component(buf)

    # Smooth 1px outer alpha edge and neutralize faint lavender fringe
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
                    if b > r + 6 and b > g + 6:
                        buf[y][x][2] = max(r, g)
                    if n_trans >= 2:
                        buf[y][x][3] = 175
                    else:
                        buf[y][x][3] = 228

    cropped = auto_crop(buf, pad=2)
    out_path = os.path.join(OUT_DIR, "mamata-pillar.png")
    save_png(out_path, cropped)
    composite_on_sky(cropped, os.path.join(SCRATCH, "preview_mamata_sky.png"))


if __name__ == "__main__":
    main()
