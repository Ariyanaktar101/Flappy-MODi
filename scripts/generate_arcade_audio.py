"""
Generates TWO completely original, royalty-free, no-vocal cartoon arcade audio assets:
1. public/assets/sounds/bgm-cartoon.wav  (~69.57s, 40 bars @ 138 BPM, mathematically seamless loop)
2. public/assets/sounds/death-pop.wav    (1.18s one-shot exaggerated cartoon POP -> bass boom -> wobble -> final punch)

Pure Python stdlib (math, random, struct, wave). Zero copyrighted samples.
"""
import math
import os
import random
import struct
import wave

SR = 44100
TWO_PI = 2.0 * math.pi
OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "sounds")
os.makedirs(OUT_DIR, exist_ok=True)


def note_freq(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def write_wav_mono(path: str, buf: list[float], peak_target: float = 0.90):
    peak = max((abs(x) for x in buf), default=1.0) or 1.0
    scale = peak_target / peak
    raw = bytearray()
    for x in buf:
        v = int(max(-32767, min(32767, round(x * scale * 32767.0))))
        raw += struct.pack("<h", v)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(raw)
    rms = math.sqrt(sum((x * scale) ** 2 for x in buf) / max(1, len(buf)))
    print(f"Wrote {os.path.basename(path)} | dur={len(buf)/SR:.3f}s | peak={peak_target:.2f} | rms={rms:.3f} | size={len(raw)+44}B")


def soft_limit(buf: list[float], drive: float = 1.25) -> list[float]:
    d = math.tanh(drive)
    return [math.tanh(x * drive) / d for x in buf]


def add_at(dst: list[float], src: list[float], start_idx: int, gain: float = 1.0, wrap: bool = False):
    n = len(dst)
    if wrap:
        for i, v in enumerate(src):
            idx = (start_idx + i) % n
            dst[idx] += v * gain
    else:
        for i, v in enumerate(src):
            idx = start_idx + i
            if 0 <= idx < n:
                dst[idx] += v * gain


def lp_filter(buf: list[float], cutoff_hz: float) -> list[float]:
    rc = 1.0 / (TWO_PI * max(25.0, cutoff_hz))
    dt = 1.0 / SR
    a = dt / (rc + dt)
    out = [0.0] * len(buf)
    y = 0.0
    for i, x in enumerate(buf):
        y += a * (x - y)
        out[i] = y
    return out


# ==================== CARTOON ARCADE INSTRUMENTS ====================
def osc_square(phase: float, duty: float = 0.5) -> float:
    return 1.0 if (phase % TWO_PI) < (TWO_PI * duty) else -1.0


def osc_saw(phase: float) -> float:
    return 2.0 * ((phase / TWO_PI) % 1.0) - 1.0


def osc_tri(phase: float) -> float:
    u = (phase / TWO_PI) % 1.0
    return 4.0 * u - 1.0 if u < 0.5 else 3.0 - 4.0 * u


def inst_lead(midi: float, dur: float, style: str = "quirky") -> list[float]:
    n = int(SR * dur)
    f0 = note_freq(midi)
    out = [0.0] * n
    ph1 = 0.0
    ph2 = 0.0
    for i in range(n):
        t = i / SR
        p = t / dur
        # Slight playful pitch scoop on attack + subtle vibrato
        scoop = 1.0 - 0.035 * math.exp(-t * 48.0) if style == "quirky" else (1.0 + 0.018 * math.exp(-t * 36.0))
        vib = 1.0 + (0.012 if style == "kazoo" else 0.0055) * math.sin(TWO_PI * 7.2 * t) * min(1.0, t * 8.0)
        f = f0 * scoop * vib
        ph1 += TWO_PI * f / SR
        ph2 += TWO_PI * (f * 1.005) / SR
        if style == "kazoo":
            sig = 0.55 * osc_saw(ph1) + 0.35 * osc_square(ph2, 0.23) + 0.1 * math.sin(ph1 * 2.0)
        elif style == "bell":
            mod = math.sin(ph1 * 2.0) * math.exp(-t * 10.0) * 2.2
            sig = math.sin(ph1 + mod)
        else:
            sig = 0.52 * osc_square(ph1, 0.30) + 0.32 * osc_tri(ph2) + 0.16 * osc_saw(ph1)
        # Snappy arcade envelope
        att = min(1.0, t / 0.006)
        rel = max(0.0, (1.0 - p) / 0.32) if p > 0.68 else 1.0
        env = att * rel * (0.72 + 0.28 * math.exp(-t * 12.0))
        out[i] = sig * env
    return lp_filter(out, 3600.0 if style != "kazoo" else 2350.0)


def inst_bass(midi: float, dur: float, rubbery: bool = False) -> list[float]:
    n = int(SR * dur)
    f0 = note_freq(midi)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SR
        p = t / dur
        f = f0 * (1.0 + (0.06 * math.sin(TWO_PI * 12 * t) * math.exp(-t * 7.0) if rubbery else 0.025 * math.exp(-t * 50.0)))
        ph += TWO_PI * f / SR
        sig = 0.55 * osc_saw(ph) + 0.30 * osc_square(ph, 0.5) + 0.45 * math.sin(ph * 0.5)
        att = min(1.0, t / 0.005)
        decay = math.exp(-t * (6.2 if rubbery else 4.2))
        tail = max(0.0, (1.0 - p) / 0.18) if p > 0.82 else 1.0
        out[i] = sig * att * (0.35 + 0.65 * decay) * tail
    return lp_filter(out, 980.0 if rubbery else 760.0)


def inst_chord_stab(midis: list[float], dur: float) -> list[float]:
    n = int(SR * dur)
    out = [0.0] * n
    phases = [0.0] * len(midis)
    for i in range(n):
        t = i / SR
        s = 0.0
        for idx, m in enumerate(midis):
            phases[idx] += TWO_PI * note_freq(m) / SR
            s += 0.5 * osc_square(phases[idx], 0.38) + 0.5 * osc_tri(phases[idx])
        s /= max(1, len(midis))
        env = min(1.0, t / 0.005) * math.exp(-t * 14.0)
        out[i] = s * env
    return lp_filter(out, 2200.0)


def inst_kick() -> list[float]:
    dur = 0.17
    n = int(SR * dur)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SR
        f = 50.0 + 135.0 * math.exp(-t * 34.0)
        ph += TWO_PI * f / SR
        click = math.sin(TWO_PI * 1900.0 * t) * math.exp(-t * 140.0) * 0.18
        out[i] = math.tanh((math.sin(ph) * math.exp(-t * 16.5) + click) * 1.4)
    return out


def inst_snare(rng: random.Random) -> list[float]:
    dur = 0.14
    n = int(SR * dur)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SR
        f = 185.0 + 120.0 * math.exp(-t * 45.0)
        ph += TWO_PI * f / SR
        tone = math.sin(ph) * math.exp(-t * 28.0) * 0.45
        noise = (rng.random() * 2.0 - 1.0) * math.exp(-t * 22.0) * 0.72
        out[i] = tone + noise
    return lp_filter(out, 4200.0)


def inst_hat(rng: random.Random, open_hat: bool = False) -> list[float]:
    dur = 0.095 if open_hat else 0.042
    n = int(SR * dur)
    out = [0.0] * n
    decay = 28.0 if open_hat else 78.0
    prev = 0.0
    for i in range(n):
        t = i / SR
        nz = rng.random() * 2.0 - 1.0
        hp = nz - prev * 0.85  # Simple crisp high-pass feel
        prev = nz
        out[i] = hp * math.exp(-t * decay)
    return out


def inst_woodblock(midi: float) -> list[float]:
    dur = 0.09
    n = int(SR * dur)
    f0 = note_freq(midi)
    out = [0.0] * n
    for i in range(n):
        t = i / SR
        s = math.sin(TWO_PI * f0 * t) + 0.35 * math.sin(TWO_PI * f0 * 2.4 * t)
        out[i] = s * math.exp(-t * 46.0)
    return out


def inst_boing(start_hz: float = 180.0, peak_hz: float = 420.0, dur: float = 0.28) -> list[float]:
    n = int(SR * dur)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SR
        p = t / dur
        wob = 1.0 + 0.26 * math.sin(TWO_PI * 19.0 * t) * math.exp(-t * 4.0)
        f = (start_hz + (peak_hz - start_hz) * (1.0 - math.exp(-p * 6.0))) * wob
        ph += TWO_PI * f / SR
        out[i] = (0.7 * osc_tri(ph) + 0.3 * math.sin(ph)) * math.exp(-t * 7.2)
    return out


def inst_slide_whistle(f_start: float, f_end: float, dur: float = 0.30) -> list[float]:
    n = int(SR * dur)
    out = [0.0] * n
    ph = 0.0
    for i in range(n):
        t = i / SR
        p = t / dur
        f = f_start * ((f_end / f_start) ** p) * (1.0 + 0.015 * math.sin(TWO_PI * 10 * t))
        ph += TWO_PI * f / SR
        env = min(1.0, t / 0.015) * max(0.0, (1.0 - p) / 0.16 if p > 0.84 else 1.0)
        out[i] = (math.sin(ph) + 0.12 * math.sin(ph * 2.0)) * env
    return out


def inst_honk(midi: float = 72.0, dur: float = 0.14) -> list[float]:
    n = int(SR * dur)
    f0 = note_freq(midi)
    out = [0.0] * n
    ph1 = 0.0
    ph2 = 0.0
    for i in range(n):
        t = i / SR
        ph1 += TWO_PI * f0 / SR
        ph2 += TWO_PI * (f0 * 1.19) / SR
        env = min(1.0, t / 0.008) * math.exp(-t * 14.0)
        out[i] = (0.55 * osc_saw(ph1) + 0.45 * osc_square(ph2, 0.25)) * env
    return lp_filter(out, 2100.0)


# ==================== 1. BUILD SEAMLESS CARTOON BGM ====================
def generate_bgm():
    bpm = 138.0
    beat_sec = 60.0 / bpm
    step_sec = beat_sec / 2.0  # 8th-note grid
    total_bars = 40
    steps_per_bar = 8
    total_steps = total_bars * steps_per_bar
    total_samples = int(round(total_steps * step_sec * SR))
    mix = [0.0] * total_samples
    rng = random.Random(2026)

    print(f"Generating seamless BGM: {total_bars} bars @ {bpm} BPM -> {total_samples/SR:.3f}s")

    # Pre-bake drum one-shots for crisp timing & speed
    kick = inst_kick()
    snare = inst_snare(rng)
    hat_c = inst_hat(rng, False)
    hat_o = inst_hat(rng, True)
    wb_hi = inst_woodblock(88)
    wb_lo = inst_woodblock(81)
    boing_up = inst_boing(190, 480, 0.26)
    boing_dn = inst_boing(440, 150, 0.26)
    slide_up = inst_slide_whistle(520, 1480, 0.28)
    slide_dn = inst_slide_whistle(1380, 420, 0.30)
    honk_hi = inst_honk(76, 0.12)
    honk_lo = inst_honk(70, 0.14)

    def place_step(step: int, snd: list[float], gain: float):
        idx = int(round(step * step_sec * SR))
        add_at(mix, snd, idx, gain, wrap=True)

    # Chord progression chunks (100% original goofy arcade C-minor / Eb / Ab / G7 mischief)
    # MIDI: C3=48, Eb3=51, F3=53, G3=55, Ab3=56, Bb3=58, C4=60, D4=62, Eb4=63, F4=65, G4=67, Ab4=68, A4=69, Bb4=70, B4=71, C5=72, D5=74, Eb5=75, F5=77, G5=79
    mel_A1 = [
        (72, 1), (0, 1), (75, 1), (74, 1), (72, 1), (70, 1), (67, 2),
        (68, 1), (0, 1), (72, 1), (70, 1), (68, 1), (67, 1), (65, 1), (67, 1),
        (72, 1), (74, 1), (75, 1), (0, 1), (77, 1), (75, 1), (74, 1), (72, 1),
        (79, 1), (78, 1), (77, 1), (76, 1), (75, 1), (74, 1), (71, 2),
    ]
    mel_A2 = [
        (72, 1), (75, 1), (79, 1), (0, 1), (77, 1), (75, 1), (74, 1), (72, 1),
        (70, 1), (0, 1), (74, 1), (77, 1), (75, 1), (74, 1), (72, 2),
        (68, 1), (72, 1), (75, 1), (72, 1), (67, 1), (71, 1), (74, 1), (71, 1),
        (72, 1), (0, 1), (79, 1), (0, 1), (72, 2), (0, 2),
    ]
    # Carnival playful B section (bright cheeky Eb / Bb / Ab / G7 bounce)
    mel_B = [
        (75, 1), (79, 1), (82, 1), (0, 1), (79, 1), (77, 1), (75, 2),
        (74, 1), (77, 1), (81, 1), (0, 1), (77, 1), (75, 1), (74, 2),
        (72, 1), (75, 1), (79, 1), (77, 1), (75, 1), (74, 1), (72, 1), (70, 1),
        (71, 1), (74, 1), (77, 1), (79, 1), (83, 1), (79, 1), (74, 2),
    ]
    # Goofy polka / chase bridge
    mel_C = [
        (72, 1), (67, 1), (75, 1), (67, 1), (74, 1), (67, 1), (72, 1), (67, 1),
        (70, 1), (65, 1), (74, 1), (65, 1), (72, 1), (65, 1), (70, 1), (65, 1),
        (68, 1), (63, 1), (72, 1), (63, 1), (67, 1), (62, 1), (71, 1), (62, 1),
        (72, 1), (73, 1), (74, 1), (75, 1), (76, 1), (77, 1), (78, 1), (79, 1),
    ]
    # Sneaky tip-toe motif
    tiptoe = [
        (60, 1), (0, 1), (63, 1), (0, 1), (62, 1), (0, 1), (61, 1), (0, 1),
        (60, 1), (0, 1), (67, 1), (0, 1), (66, 1), (0, 1), (65, 1), (0, 1),
    ]

    def write_melody(start_bar: int, seq, style="quirky", gain=0.22, octave=0):
        step = start_bar * 8
        for m, length in seq:
            if m > 0:
                place_step(step, inst_lead(m + octave, length * step_sec * 0.90, style), gain)
            step += length

    # Root bass patterns per 4-bar phrase
    roots_A = [36, 43, 44, 39, 41, 36, 43, 36]  # C, G, Ab, Eb, F, C, G, C (half-bars)
    roots_B = [39, 46, 41, 43, 44, 39, 43, 43]  # Eb, Bb, F, G, Ab, Eb, G, G
    roots_C = [36, 43, 34, 41, 44, 39, 43, 43]

    chords_A = [
        [60, 63, 67], [55, 59, 62], [56, 60, 63], [51, 55, 58],
        [53, 56, 60], [60, 63, 67], [55, 59, 65], [60, 63, 67],
    ]
    chords_B = [
        [63, 67, 70], [58, 62, 65], [53, 56, 60], [55, 59, 65],
        [56, 60, 63], [63, 67, 70], [55, 59, 62], [55, 59, 65],
    ]

    def write_drums(start_bar: int, bars: int, energy: str = "full"):
        for b in range(bars):
            base = (start_bar + b) * 8
            is_fill = (b % 4 == 3)
            if energy == "intro":
                place_step(base + 0, kick, 0.38)
                place_step(base + 4, kick, 0.36)
                place_step(base + 2, wb_hi, 0.16)
                place_step(base + 6, wb_lo, 0.16)
            elif energy == "sneak":
                place_step(base + 0, wb_lo, 0.16)
                place_step(base + 3, wb_hi, 0.14)
                place_step(base + 6, wb_lo, 0.15)
                if b == bars - 1:
                    for s in range(4, 8):
                        place_step(base + s, snare, 0.16 + (s - 4) * 0.05)
            elif energy == "polka":
                for q in [0, 4]:
                    place_step(base + q, kick, 0.42)
                for q in [2, 6]:
                    place_step(base + q, snare, 0.24)
                    place_step(base + q, hat_o, 0.09)
            else:
                place_step(base + 0, kick, 0.45)
                place_step(base + 3, kick, 0.28)
                place_step(base + 4, kick, 0.42)
                place_step(base + 2, snare, 0.27)
                place_step(base + 6, snare, 0.30)
                for s in range(8):
                    if energy == "turbo" or s % 2 == 1:
                        place_step(base + s, hat_o if s == 7 and is_fill else hat_c, 0.08 if energy == "full" else 0.10)
                if is_fill:
                    place_step(base + 5, wb_hi, 0.18)
                    place_step(base + 6, snare, 0.28)
                    place_step(base + 7, snare, 0.32)

    def write_bass_and_chords(start_bar: int, bars: int, roots, chords, rubbery=False, chord_gain=0.14):
        for b in range(bars):
            base = (start_bar + b) * 8
            r1 = roots[(b * 2) % len(roots)]
            r2 = roots[(b * 2 + 1) % len(roots)]
            c1 = chords[(b * 2) % len(chords)]
            c2 = chords[(b * 2 + 1) % len(chords)]
            # Playful bouncing oom-pah bass line
            place_step(base + 0, inst_bass(r1, step_sec * 1.4, rubbery), 0.34)
            place_step(base + 2, inst_bass(r1 + 12, step_sec * 0.9, rubbery), 0.22)
            place_step(base + 3, inst_bass(r1 + 7, step_sec * 0.8, rubbery), 0.18)
            place_step(base + 4, inst_bass(r2, step_sec * 1.4, rubbery), 0.34)
            place_step(base + 6, inst_bass(r2 + 12, step_sec * 0.9, rubbery), 0.22)
            # Offbeat quirky chord stabs
            place_step(base + 2, inst_chord_stab(c1, step_sec * 0.85), chord_gain)
            place_step(base + 6, inst_chord_stab(c2, step_sec * 0.85), chord_gain)

    # ===== ARRANGE ALL 40 BARS (~69.57s) =====
    # Bars 0-3: Cheeky arcade intro hook
    write_drums(0, 4, "intro")
    write_bass_and_chords(0, 4, roots_A, chords_A, rubbery=True, chord_gain=0.11)
    write_melody(0, mel_A1, "bell", 0.21)
    place_step(3 * 8 + 6, slide_up, 0.13)

    # Bars 4-11: Main mischievous cartoon theme (A1 + A2)
    write_drums(4, 8, "full")
    write_bass_and_chords(4, 8, roots_A, chords_A, rubbery=False, chord_gain=0.14)
    write_melody(4, mel_A1, "quirky", 0.23)
    write_melody(8, mel_A2, "kazoo", 0.20)
    place_step(7 * 8 + 7, honk_hi, 0.18)
    place_step(11 * 8 + 5, boing_up, 0.18)
    place_step(11 * 8 + 7, honk_lo, 0.16)

    # Bars 12-19: Bouncy carnival section (B + high counter-bells)
    write_drums(12, 8, "full")
    write_bass_and_chords(12, 8, roots_B, chords_B, rubbery=True, chord_gain=0.15)
    write_melody(12, mel_B, "quirky", 0.22)
    write_melody(16, mel_B, "bell", 0.16, octave=12)
    write_melody(16, mel_A2, "kazoo", 0.18)
    place_step(15 * 8 + 6, slide_dn, 0.13)
    place_step(19 * 8 + 6, boing_dn, 0.18)

    # Bars 20-23: Sneaky tip-toe cartoon breakdown
    write_drums(20, 4, "sneak")
    for b in range(20, 24):
        base = b * 8
        place_step(base + 0, inst_bass(36 if b % 2 == 0 else 43, step_sec * 0.9, True), 0.26)
        place_step(base + 4, inst_bass(39 if b % 2 == 0 else 41, step_sec * 0.9, True), 0.24)
    write_melody(20, tiptoe, "bell", 0.22)
    write_melody(22, tiptoe, "bell", 0.22, octave=12)
    place_step(23 * 8 + 4, slide_up, 0.16)
    place_step(23 * 8 + 7, honk_hi, 0.20)

    # Bars 24-31: Chaotic turbo theme (double hats + dual synths!)
    write_drums(24, 8, "turbo")
    write_bass_and_chords(24, 8, roots_A, chords_A, rubbery=True, chord_gain=0.16)
    write_melody(24, mel_A1, "quirky", 0.22)
    write_melody(24, mel_A1, "bell", 0.11, octave=12)
    write_melody(28, mel_A2, "kazoo", 0.21)
    write_melody(28, mel_A2, "quirky", 0.12, octave=12)
    place_step(27 * 8 + 6, boing_up, 0.19)
    place_step(31 * 8 + 5, honk_lo, 0.17)
    place_step(31 * 8 + 6, honk_hi, 0.17)

    # Bars 32-35: Goofy polka bridge
    write_drums(32, 4, "polka")
    write_bass_and_chords(32, 4, roots_C, chords_A, rubbery=False, chord_gain=0.15)
    write_melody(32, mel_C, "quirky", 0.23)
    place_step(35 * 8 + 6, slide_dn, 0.13)

    # Bars 36-39: Energetic turnaround resolving cleanly into Bar 0!
    write_drums(36, 4, "turbo")
    write_bass_and_chords(36, 4, roots_A, chords_A, rubbery=True, chord_gain=0.15)
    write_melody(36, mel_A2, "quirky", 0.22)
    # Silly rising arpeggio cascade on bar 39 leading straight back to beat 1
    for i, m in enumerate([60, 63, 67, 72, 75, 79, 84]):
        place_step(39 * 8 + i, inst_lead(m, step_sec * 0.8, "bell"), 0.19)
    place_step(39 * 8 + 6, boing_up, 0.15)

    # Smooth micro-crossfade only at exact loop seam (first/last 60 samples) to guarantee ZERO click
    xfade = 64
    for i in range(xfade):
        t = i / xfade
        a = mix[i]
        b = mix[total_samples - xfade + i]
        mix[i] = a * t + b * (1.0 - t)
    mix = soft_limit(mix, drive=1.18)
    # Tiny DC removal
    mean = sum(mix) / len(mix)
    mix = [x - mean for x in mix]
    write_wav_mono(os.path.join(OUT_DIR, "bgm-cartoon.wav"), mix, peak_target=0.86)


# ==================== 2. BUILD EXAGGERATED CARTOON DEATH SFX ====================
def generate_death():
    dur = 1.18
    n = int(SR * dur)
    out = [0.0] * n
    rng = random.Random(777)

    # Layer A (0.00 - 0.09s): Sudden LOUD cartoon cork-POP!
    pop_ph = 0.0
    for i in range(int(SR * 0.10)):
        t = i / SR
        p = t / 0.10
        f = 185.0 + 820.0 * (p ** 0.36)
        pop_ph += TWO_PI * f / SR
        pop = math.sin(pop_ph) * math.exp(-t * 16.0) * 1.45
        snap = (rng.random() * 2.0 - 1.0) * math.exp(-t * 68.0) * 0.95
        out[i] += pop + snap

    # Layer B (0.07 - 0.56s): Ridiculous bass-heavy comedic explosion!
    boom_start = int(SR * 0.07)
    boom_len = int(SR * 0.52)
    boom_buf = [0.0] * boom_len
    b_ph = 0.0
    for i in range(boom_len):
        t = i / SR
        f = 165.0 * math.exp(-t * 6.5) + 34.0
        b_ph += TWO_PI * f / SR
        sub = math.sin(b_ph) * math.exp(-t * 5.2) * 1.35
        nz = (rng.random() * 2.0 - 1.0) * math.exp(-t * 7.8) * 1.05
        # Subtle crunchy retro bit-crush step feel
        crushed = round(nz * 6.0) / 6.0
        att = min(1.0, t / 0.004)
        boom_buf[i] = math.tanh((sub + 0.55 * nz + 0.45 * crushed) * 1.5) * att
    boom_buf = lp_filter(boom_buf, 680.0)
    add_at(out, boom_buf, boom_start, gain=0.95)

    # Layer C (0.24 - 0.96s): Funny descending electronic cartoon wobble ("bwoo-wo-wo-womp!")
    wob_start = int(SR * 0.24)
    wob_len = int(SR * 0.74)
    wob_buf = [0.0] * wob_len
    w_ph = 0.0
    for i in range(wob_len):
        t = i / SR
        p = t / 0.74
        base_f = 790.0 * ((58.0 / 790.0) ** (p ** 0.78))
        lfo_rate = 11.0 + 18.0 * p
        lfo = 1.0 + (0.24 + 0.14 * p) * math.sin(TWO_PI * lfo_rate * t)
        w_ph += TWO_PI * max(32.0, base_f * lfo) / SR
        sig = 0.52 * osc_saw(w_ph) + 0.48 * osc_square(w_ph, 0.32)
        env = min(1.0, t / 0.015) * (1.0 - p ** 2.2)
        # Warbly vowel-ish amplitude pulse
        am = 0.72 + 0.28 * math.sin(TWO_PI * lfo_rate * t)
        wob_buf[i] = sig * env * am
    wob_buf = lp_filter(wob_buf, 1650.0)
    add_at(out, wob_buf, wob_start, gain=0.72)

    # Layer D (0.91 - 1.18s): Satisfying final comedic PUNCH + tiny micro-boing!
    punch_start = int(SR * 0.91)
    punch_len = n - punch_start
    p_ph = 0.0
    bo_ph = 0.0
    for i in range(punch_len):
        t = i / SR
        # Boxing-glove thwack
        f = 220.0 * math.exp(-t * 28.0) + 52.0
        p_ph += TWO_PI * f / SR
        thud = math.sin(p_ph) * math.exp(-t * 14.0) * 1.4
        slap = (rng.random() * 2.0 - 1.0) * math.exp(-t * 48.0) * 0.85
        # Tiny cheeky boing tail
        bf = 250.0 + 95.0 * math.sin(TWO_PI * 26.0 * t) * math.exp(-t * 8.0)
        bo_ph += TWO_PI * max(60.0, bf) / SR
        boing = math.sin(bo_ph) * math.exp(-t * 15.0) * 0.38
        # Smooth end fade so zero click
        fade = max(0.0, (punch_len - i) / (SR * 0.04)) if i > punch_len - int(SR * 0.04) else 1.0
        out[punch_start + i] += math.tanh((thud + slap + boing) * 1.35) * fade

    out = soft_limit(out, drive=1.35)
    # Guarantee clean zero endpoints
    for i in range(min(32, n)):
        out[i] *= i / 32.0
        out[n - 1 - i] *= i / 32.0
    write_wav_mono(os.path.join(OUT_DIR, "death-pop.wav"), out, peak_target=0.94)


if __name__ == "__main__":
    generate_bgm()
    generate_death()
    print("Done! Both original audio files created separately in public/assets/sounds/.")
