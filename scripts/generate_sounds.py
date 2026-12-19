"""
Original retro arcade & comedy sound effect synthesizer for Flappy Modi.
Pure Python standard library (wave, struct, math, random) -> zero dependencies.
Generates crisp 16-bit mono 44100 Hz WAV files into public/assets/sounds/.
"""
import math
import os
import random
import struct
import wave

SR = 44100
OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "public", "assets", "sounds")
os.makedirs(OUT_DIR, exist_ok=True)


def write_wav(name: str, samples: list[float], gain: float = 0.92):
    path = os.path.join(OUT_DIR, name)
    peak = max((abs(s) for s in samples), default=1.0) or 1.0
    scale = (32767.0 * gain) / max(peak, 1.0)
    data = bytearray()
    for s in samples:
        v = max(-32767, min(32767, int(s * scale)))
        data += struct.pack("<h", v)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(data)
    print(f"Wrote {name} ({len(samples)/SR:.2f}s, {len(data)} bytes)")


def one_pole_lp(samples: list[float], cutoff_hz: float) -> list[float]:
    rc = 1.0 / (2.0 * math.pi * max(cutoff_hz, 20.0))
    dt = 1.0 / SR
    a = dt / (rc + dt)
    out = []
    y = 0.0
    for x in samples:
        y = y + a * (x - y)
        out.append(y)
    return out


def env_ar(t: float, dur: float, a: float = 0.02, r: float = 0.08) -> float:
    if t < a:
        return t / max(a, 1e-5)
    if t > dur - r:
        return max(0.0, (dur - t) / max(r, 1e-5))
    return 1.0


def saw(phase: float) -> float:
    return 2.0 * ((phase / (2.0 * math.pi)) % 1.0) - 1.0


def sq(phase: float, duty: float = 0.5) -> float:
    return 1.0 if ((phase / (2.0 * math.pi)) % 1.0) < duty else -1.0


def make_fart(dur: float, f_start: float, f_end: float, flutter_hz: float,
              flutter_amt: float, noise_amt: float, lp_hz: float,
              seed: int = 1, harmonic_sq: float = 0.45) -> list[float]:
    rng = random.Random(seed)
    n = int(SR * dur)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        p = t / dur
        # Pitch curve with funny droop & slight lip flutter
        base_f = f_start + (f_end - f_start) * (p ** 0.85)
        wobble = 1.0 + flutter_amt * math.sin(2.0 * math.pi * flutter_hz * t)
        wobble += 0.14 * math.sin(2.0 * math.pi * (flutter_hz * 0.43 + 3.0) * t)
        inst_f = max(32.0, base_f * wobble)
        phase += 2.0 * math.pi * inst_f / SR

        # Raspy buzzy brassy lips oscillator
        osc = (1.0 - harmonic_sq) * saw(phase) + harmonic_sq * sq(phase, 0.28)
        # Sputtery puff modulation
        am = 0.65 + 0.35 * math.sin(2.0 * math.pi * flutter_hz * t)
        noise = (rng.random() * 2.0 - 1.0) * noise_amt * (0.5 + 0.5 * math.sin(2.0 * math.pi * flutter_hz * 1.15 * t))
        # Soft saturation for comic rasp
        raw = math.tanh((osc * am * 1.45 + noise * 0.9) * 1.6)
        e = env_ar(t, dur, a=0.015, r=min(0.09, dur * 0.35))
        out.append(raw * e)
    return one_pole_lp(out, lp_hz)


def make_double_fart() -> list[float]:
    a = make_fart(0.14, 155, 110, 26, 0.32, 0.38, 650, seed=41)
    gap = [0.0] * int(SR * 0.045)
    b = make_fart(0.24, 128, 72, 21, 0.40, 0.45, 520, seed=42)
    return a + gap + b


def make_pop() -> list[float]:
    dur = 0.36
    n = int(SR * dur)
    rng = random.Random(99)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        # Sharp cork-POP pitch burst
        if t < 0.085:
            p = t / 0.085
            f = 190.0 + 780.0 * (p ** 0.42)
            phase += 2.0 * math.pi * f / SR
            pop = math.sin(phase) * math.exp(-t * 14.0) * 1.25
        else:
            pop = 0.0
        # Cartoon impact slap / transient noise
        snap = (rng.random() * 2.0 - 1.0) * math.exp(-t * 52.0) * 0.85
        # Subtle comic boing tail
        boing_t = max(0.0, t - 0.06)
        bf = 280.0 * (1.0 + 0.18 * math.sin(2.0 * math.pi * 24.0 * boing_t)) * math.exp(-boing_t * 3.0)
        boing = math.sin(2.0 * math.pi * max(60.0, bf) * boing_t) * math.exp(-boing_t * 11.0) * 0.45 if t >= 0.05 else 0.0
        out.append(math.tanh((pop + snap + boing) * 1.35))
    return out


def make_click() -> list[float]:
    dur = 0.075
    n = int(SR * dur)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        f = 780.0 + 520.0 * math.exp(-t * 48.0)
        phase += 2.0 * math.pi * f / SR
        s = (0.7 * sq(phase, 0.35) + 0.3 * math.sin(phase * 1.5)) * math.exp(-t * 52.0)
        out.append(s)
    return one_pole_lp(out, 2800.0)


def make_score() -> list[float]:
    notes = [(659.25, 0.065), (987.77, 0.13)]  # E5 -> B5 snappy arcade ding
    out = []
    for freq, dur in notes:
        n = int(SR * dur)
        for i in range(n):
            t = i / SR
            env = env_ar(t, dur, a=0.005, r=dur * 0.65)
            s = (0.55 * sq(2 * math.pi * freq * t, 0.5) + 0.45 * math.sin(2 * math.pi * freq * t)) * env
            out.append(s)
    return one_pole_lp(out, 3600.0)


def make_highscore() -> list[float]:
    # Bright cheerful triumphant arcade arpeggio (C5 E5 G5 C6 E6 G6)
    seq = [
        (523.25, 0.085), (659.25, 0.085), (783.99, 0.085),
        (1046.50, 0.13), (783.99, 0.075), (1046.50, 0.34),
    ]
    out = []
    for freq, dur in seq:
        n = int(SR * dur)
        for i in range(n):
            t = i / SR
            env = env_ar(t, dur, a=0.008, r=min(0.18, dur * 0.65))
            s = (
                0.5 * sq(2 * math.pi * freq * t, 0.35)
                + 0.35 * math.sin(2 * math.pi * freq * t)
                + 0.15 * saw(2 * math.pi * freq * 0.5 * t)
            ) * env
            out.append(s)
    return one_pole_lp(out, 3800.0)


def make_game_over() -> list[float]:
    """
    Original comedic retro arcade 'wah-wah-wah-WAAAH' + goofy rhythmic
    robot-synth cadence matching the timing of 'Law-re a bho-gam!'
    (Zero real-person voice cloning.)
    """
    # Part 1: 5-syllable bouncy retro vocal-formant cadence ("Law-re a bho-gam!")
    syllables = [
        # (pitch_start, pitch_end, dur, f1, f2)
        (240, 210, 0.16, 620, 980),   # Law
        (225, 195, 0.12, 480, 1850),  # re
        (205, 190, 0.10, 720, 1200),  # a
        (250, 185, 0.16, 460, 880),   # bho
        (190, 118, 0.38, 650, 1150),  # gam!
    ]
    out = []
    for idx, (f0a, f0b, dur, fm1, fm2) in enumerate(syllables):
        n = int(SR * dur)
        phase = 0.0
        for i in range(n):
            t = i / SR
            p = t / dur
            f0 = f0a + (f0b - f0a) * p
            if idx == 4:
                f0 *= 1.0 + 0.045 * math.sin(2.0 * math.pi * 11.0 * t)
            phase += 2.0 * math.pi * f0 / SR
            # Glottal-like pulse + dual resonant formant rings
            carrier = saw(phase)
            v1 = math.sin(2.0 * math.pi * fm1 * t) * (0.55 + 0.45 * math.sin(phase))
            v2 = math.sin(2.0 * math.pi * fm2 * t) * (0.55 + 0.45 * math.sin(phase))
            s = (0.35 * carrier + 0.42 * v1 + 0.23 * v2) * env_ar(t, dur, a=0.014, r=min(0.11, dur * 0.4))
            out.append(s)
        out.extend([0.0] * int(SR * (0.03 if idx < 4 else 0.06)))

    # Part 2: Classic comedic sad trombone slide
    trombone = [
        (311.13, 311.13, 0.21),  # Eb4
        (293.66, 293.66, 0.21),  # D4
        (277.18, 277.18, 0.21),  # Db4
        (261.63, 226.00, 0.56),  # C4 -> wobble down
    ]
    for idx, (fa, fb, dur) in enumerate(trombone):
        n = int(SR * dur)
        phase = 0.0
        for i in range(n):
            t = i / SR
            p = t / dur
            f = fa + (fb - fa) * p
            if idx == 3:
                f *= 1.0 + 0.04 * math.sin(2.0 * math.pi * 6.5 * t)
            phase += 2.0 * math.pi * f / SR
            s = (0.65 * saw(phase) + 0.35 * sq(phase, 0.42)) * env_ar(t, dur, a=0.018, r=0.07)
            out.append(s * 0.85)
        out.extend([0.0] * int(SR * 0.035))

    return one_pole_lp(out, 1900.0)


def make_bgm_loop() -> list[float]:
    """
    Catchy bouncy 8-bit chiptune loop with playful Indian arcade rhythm
    (G major / pentatonic bounce, ~136 BPM, 4 bars = ~7.06s seamless loop).
    """
    bpm = 136.0
    step = 60.0 / bpm / 2.0  # 8th note
    # Melody (Hz, 0 = rest) - 32 eighth notes
    G4, A4, B4, D5, E5, G5, Fs5 = 392.0, 440.0, 493.88, 587.33, 659.25, 783.99, 739.99
    melody = [
        G4, 0, B4, D5, E5, 0, D5, B4,
        A4, 0, B4, D5, G5, 0, Fs5, D5,
        E5, 0, D5, B4, D5, 0, B4, A4,
        G4, A4, B4, 0, D5, 0, B4, 0,
    ]
    G2, D3, E3, C3, A2 = 98.0, 146.83, 164.81, 130.81, 110.0
    bass = [
        G2, 0, D3, 0, G2, 0, D3, 0,
        D3, 0, A2, 0, D3, 0, A2, 0,
        E3, 0, B4 * 0.5, 0, C3, 0, G2, 0,
        D3, 0, D3, 0, G2, 0, D3, 0,
    ]
    rng = random.Random(7)
    out = []
    m_phase = 0.0
    b_phase = 0.0
    total_steps = len(melody)
    n_step = int(SR * step)
    for si in range(total_steps):
        mf = melody[si]
        bf = bass[si]
        for i in range(n_step):
            t = i / SR
            m_env = env_ar(t, step, a=0.006, r=step * 0.45)
            b_env = env_ar(t, step, a=0.004, r=step * 0.55)
            m = 0.0
            if mf > 0:
                m_phase += 2.0 * math.pi * mf / SR
                m = sq(m_phase, 0.25) * m_env * 0.34
            b = 0.0
            if bf > 0:
                b_phase += 2.0 * math.pi * bf / SR
                b = (0.7 * saw(b_phase) + 0.3 * math.sin(b_phase)) * b_env * 0.28
            # Playful dhol-inspired light percussion tick
            perc = 0.0
            if si % 4 == 0:
                perc = math.sin(2 * math.pi * (150 - 90 * (t / step)) * t) * math.exp(-t * 28) * 0.28
            elif si % 4 == 2:
                perc = (rng.random() * 2 - 1) * math.exp(-t * 48) * 0.14
            out.append(m + b + perc)
    return one_pole_lp(out, 3200.0)


if __name__ == "__main__":
    # 5 hilariously distinct fart variations
    write_wav("fart-1.wav", make_fart(0.32, 145, 76, 22, 0.36, 0.42, 620, seed=11))
    write_wav("fart-2.wav", make_fart(0.20, 290, 175, 34, 0.22, 0.28, 1050, seed=22, harmonic_sq=0.6))
    write_wav("fart-3.wav", make_fart(0.56, 130, 58, 17, 0.44, 0.48, 490, seed=33))
    write_wav("fart-4.wav", make_double_fart())
    write_wav("fart-5.wav", make_fart(0.40, 108, 46, 15, 0.38, 0.55, 380, seed=55, harmonic_sq=0.35))
    # Core arcade SFX
    write_wav("pop.wav", make_pop())
    write_wav("click.wav", make_click(), gain=0.72)
    write_wav("score.wav", make_score(), gain=0.72)
    write_wav("highscore.wav", make_highscore(), gain=0.82)
    write_wav("game-over.wav", make_game_over(), gain=0.88)
    write_wav("bgm-loop.wav", make_bgm_loop(), gain=0.55)
    print("All audio assets generated successfully!")
