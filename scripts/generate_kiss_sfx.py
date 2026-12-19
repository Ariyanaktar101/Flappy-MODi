"""Generates a short funny romantic cartoon kiss + harp sparkle revive SFX (kiss-revive.wav)."""
import math
import os
import random
import struct
import wave

SR = 44100
TWO_PI = 2.0 * math.pi
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "sounds", "kiss-revive.wav")
os.makedirs(os.path.dirname(OUT), exist_ok=True)


def main():
    dur = 1.15
    n = int(SR * dur)
    buf = [0.0] * n
    rng = random.Random(143)

    # 1. Cartoon smooch "MWAH!" (0.00 - 0.24s)
    ph = 0.0
    for i in range(int(SR * 0.24)):
        t = i / SR
        if t < 0.09:
            # Suction lip pucker
            nz = (rng.random() * 2.0 - 1.0) * math.sin(math.pi * (t / 0.09)) * 0.22
            f = 520.0 + 980.0 * (t / 0.09)
            ph += TWO_PI * f / SR
            buf[i] += nz + math.sin(ph) * 0.22 * (t / 0.09)
        else:
            # Crisp exaggerated pop-mwah release!
            rt = t - 0.09
            f = 1520.0 * math.exp(-rt * 11.5) + 460.0
            ph += TWO_PI * f / SR
            env = math.exp(-rt * 15.0)
            pop = math.sin(ph) * env * 0.92
            snap = (rng.random() * 2.0 - 1.0) * math.exp(-rt * 55.0) * 0.45
            buf[i] += pop + snap

    # 2. Romantic dreamy harp/chime sparkle arpeggio (C5 E5 G5 B5 C6 E6 G6)
    notes = [523.25, 659.25, 783.99, 987.77, 1046.50, 1318.51, 1567.98]
    for idx, freq in enumerate(notes):
        start = int(SR * (0.18 + idx * 0.075))
        length = int(SR * 0.48)
        for i in range(length):
            pos = start + i
            if pos >= n:
                break
            t = i / SR
            env = min(1.0, t / 0.008) * math.exp(-t * 6.5)
            # Bell-like dreamy harmonic tone
            s = (
                0.70 * math.sin(TWO_PI * freq * t)
                + 0.22 * math.sin(TWO_PI * freq * 2.0 * t) * math.exp(-t * 10.0)
                + 0.08 * math.sin(TWO_PI * freq * 3.0 * t) * math.exp(-t * 14.0)
            ) * env * 0.34
            buf[pos] += s

    # Soft normalize & fade ends
    peak = max(abs(x) for x in buf) or 1.0
    scale = 0.88 / peak
    raw = bytearray()
    for i, x in enumerate(buf):
        fade = min(1.0, i / 32.0, (n - 1 - i) / 256.0)
        v = int(max(-32767, min(32767, round(x * scale * fade * 32767.0))))
        raw += struct.pack("<h", v)
    with wave.open(OUT, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(raw)
    print(f"Wrote {OUT} ({dur:.2f}s, {len(raw)+44} bytes)")


if __name__ == "__main__":
    main()
