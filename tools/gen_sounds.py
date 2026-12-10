"""Synthesizes the RPG Editor sample sound pack (all original, no samples used).
Writes WAVs to ./out/<folder>/<slug>.wav and a manifest listing display names."""
import json, os
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile

SR = 44100
rng = np.random.default_rng(7)
OUT = os.path.join(os.path.dirname(__file__), 'out')
MANIFEST = []


# ---------------------------------------------------------------- building blocks
def T(d): return np.arange(int(d * SR)) / SR
def noise(d, seed=None):
    r = np.random.default_rng(seed) if seed is not None else rng
    return r.standard_normal(int(d * SR))
def filt(x, kind, f, order=2):
    nyq = SR / 2
    w = [min(max(v / nyq, 1e-4), 0.999) for v in f] if isinstance(f, (list, tuple)) else min(max(f / nyq, 1e-4), 0.999)
    return sosfilt(butter(order, w, btype=kind, output='sos'), x)
def dec(d, tau, attack=0.002):
    t = T(d); e = np.exp(-t / tau)
    a = int(attack * SR)
    if a > 0: e[:a] *= np.linspace(0, 1, a)
    return e
def adsr(d, a=0.01, dcy=0.08, s=0.6, r=0.15):
    n = int(d * SR); e = np.ones(n) * s
    ai, di, ri = int(a * SR), int(dcy * SR), int(r * SR)
    e[:ai] = np.linspace(0, 1, ai)
    e[ai:ai + di] = np.linspace(1, s, len(e[ai:ai + di]))
    if ri: e[-ri:] *= np.linspace(1, 0, ri)
    return e
def phase(freq, d):
    f = np.broadcast_to(np.asarray(freq, float), (int(d * SR),)) if np.ndim(freq) == 0 else freq
    return 2 * np.pi * np.cumsum(f) / SR
def sine(f, d): return np.sin(phase(f, d))
def additive(f, d, amps):
    p = phase(f, d); return sum(a * np.sin((k + 1) * p) for k, a in enumerate(amps))
def square(f, d, n=9): return additive(f, d, [(1 / k if k % 2 else 0) for k in range(1, n + 1)])
def saw(f, d, n=12): return additive(f, d, [1 / k for k in range(1, n + 1)])
def tri(f, d, n=9): return additive(f, d, [((-1) ** ((k - 1) // 2)) / k ** 2 if k % 2 else 0 for k in range(1, n + 1)])
def bell(f, d, tau=0.9, bright=1.0):
    t = T(d); parts = [(1, 1, 1), (2.756, .5 * bright, .55), (5.404, .3 * bright, .3), (8.933, .15 * bright, .18), (2.0, .25, .8)]
    return sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / (tau * tf)) for r, a, tf in parts) * dec(d, 10, 0.001)
def glide(f0, f1, d, curve='exp'):
    t = np.linspace(0, 1, int(d * SR))
    return f0 * (f1 / f0) ** t if curve == 'exp' else f0 + (f1 - f0) * t
def place(dst, src, at):
    i = int(at * SR); j = min(len(dst), i + len(src)); dst[i:j] += src[:j - i]; return dst
def silence(d): return np.zeros(int(d * SR))
def reverb(x, size=1.2, wet=0.22, bright=5000, seed=3):
    ir = noise(size, seed) * np.exp(-T(size) / (size / 5))
    ir = filt(ir, 'low', bright)
    ir /= np.sqrt(np.sum(ir ** 2))
    y = fftconvolve(np.concatenate([x, silence(size)]), ir)[: len(x) + int(size * SR)]
    return np.concatenate([x, silence(size)]) * (1 - wet) + y * wet
def note_hz(n): return 440 * 2 ** ((n - 69) / 12)  # MIDI note -> Hz
def fade(x, a=0.003, r=0.02):
    x = x.copy(); ai, ri = int(a * SR), int(r * SR)
    if ai: x[:ai] *= np.linspace(0, 1, ai)
    if ri: x[-ri:] *= np.linspace(1, 0, ri)
    return x
def trim_tail(x, thresh=1e-3):
    idx = np.where(np.abs(x) > thresh * np.max(np.abs(x)))[0]
    return x[: idx[-1] + int(0.02 * SR)] if len(idx) else x
def loopable(x, xf=0.6):
    """Crossfade the end into the start so the clip loops without a seam."""
    n = int(xf * SR); head, body, tail = x[:n], x[n:-n] if n else x, x[-n:]
    w = np.linspace(0, 1, n)
    return np.concatenate([body, tail * (1 - w) + head * w]) if n else x
def soft_limit(x, knee=0.7, ceil=0.97):
    a = np.abs(x); over = a > knee
    y = x.copy(); y[over] = np.sign(x[over]) * (knee + (ceil - knee) * np.tanh((a[over] - knee) / (ceil - knee)))
    return y
def save(folder, slug, name, x, loop=False, peak=0.89, target=None):
    x = np.asarray(x, float)
    if not loop: x = fade(trim_tail(x))
    m = np.max(np.abs(x)) or 1
    x = x / m * peak
    # Even out loudness across the pack: aim for a similar average level, soft-limiting the peaks.
    tgt = target if target is not None else (0.07 if folder == 'Ambience' else 0.15)
    rms = np.sqrt(np.mean(x ** 2)) or 1
    x = soft_limit(x * min(tgt / rms, 2.6))
    d = os.path.join(OUT, folder); os.makedirs(d, exist_ok=True)
    wavfile.write(os.path.join(d, slug + '.wav'), SR, (x * 32767).astype(np.int16))
    MANIFEST.append({'folder': folder, 'file': f'{folder}/{slug}.mp3', 'name': name})


# ---------------------------------------------------------------- combat
def punch(seed, pitch=1.0, body=0.6):
    d = 0.35
    thump = sine(glide(150 * pitch, 50 * pitch, d), d) * dec(d, 0.07) * body
    crack = filt(noise(d, seed), 'band', [900 * pitch, 5000]) * dec(d, 0.018, 0.0005)
    slap = filt(noise(d, seed + 1), 'high', 2500) * dec(d, 0.006, 0.0002) * 0.6
    return thump + crack * 0.9 + slap
save('Combat', 'attack-hit', 'Attack hit', reverb(punch(1), 0.5, 0.12))
save('Combat', 'attack-hit-2', 'Attack hit 2', reverb(punch(11, 1.15, 0.5), 0.5, 0.12))
save('Combat', 'attack-hit-3', 'Attack hit 3', reverb(punch(21, 0.9, 0.7), 0.5, 0.12))

d = 0.45
swish = filt(noise(d, 31), 'band', [600, 7000]) * np.sin(np.linspace(0, np.pi, int(d * SR))) ** 2
sweep = filt(noise(d, 32), 'high', 3000) * dec(d, 0.12) * np.linspace(0.3, 1, int(d * SR))
ring = sum(np.sin(2 * np.pi * f * T(d)) * a for f, a in [(2650, .3), (3990, .2), (5210, .12)]) * dec(d, 0.18) * (T(d) > 0.18)
save('Combat', 'sword-slash', 'Sword slash', reverb(swish * 0.7 + sweep * 0.5 + ring * 0.35, 0.7, 0.15))

d = 0.9
boom = sine(glide(90, 32, d), d) * dec(d, 0.25)
crunch = filt(noise(d, 41), 'low', 1800) * dec(d, 0.09, 0.001)
debris = filt(noise(d, 42), 'band', [2000, 6000]) * dec(d, 0.2) * 0.25
save('Combat', 'heavy-hit', 'Heavy hit', reverb(boom * 1.2 + crunch + debris, 1.0, 0.18))

x = punch(51, 1.05, 0.7)
x = np.concatenate([x, silence(0.6)])
x = place(x, bell(1760, 0.6, 0.25, 0.6) * 0.35, 0.03)
x = place(x, bell(2637, 0.5, 0.2, 0.5) * 0.25, 0.08)
save('Combat', 'critical-hit', 'Critical hit', reverb(x, 0.8, 0.2))

d = 0.35
wh = filt(noise(d, 61), 'band', [400, 2500]) * np.sin(np.linspace(0, np.pi, int(d * SR))) ** 3
save('Combat', 'miss-whoosh', 'Miss (whoosh)', reverb(wh, 0.5, 0.1))

d = 1.2
clang = sum(a * np.sin(2 * np.pi * f * T(d)) * np.exp(-T(d) / tau) for f, a, tau in [(523, 1, .5), (1187, .7, .35), (1873, .5, .25), (2741, .35, .2), (3622, .25, .12)])
hitn = filt(noise(d, 71), 'band', [1500, 8000]) * dec(d, 0.01, 0.0003)
save('Combat', 'block-shield', 'Block / shield', reverb(clang * dec(d, 3, 0.0005) * 0.6 + hitn * 0.8, 1.0, 0.2))

d = 1.4
shimmer = sum(sine(glide(note_hz(n), note_hz(n) * 2, d), d) * a for n, a in [(60, .5), (64, .4), (67, .35), (72, .3)])
sparkle = silence(d)
r = np.random.default_rng(81)
for k in range(28):
    place(sparkle, bell(r.uniform(2000, 5000), 0.4, 0.08, 0.3) * r.uniform(0.05, 0.15), r.uniform(0.1, 1.2))
save('Combat', 'magic-cast', 'Magic cast', reverb(shimmer * adsr(d, 0.25, 0.3, 0.6, 0.5) * 0.5 + sparkle, 1.6, 0.3))

x = silence(1.6)
for k, n in enumerate([72, 76, 79, 84, 88]):
    place(x, (sine(note_hz(n), 1.0) + sine(note_hz(n) * 1.004, 1.0) * 0.6) * dec(1.0, 0.45, 0.01) * 0.35, k * 0.09)
save('Combat', 'heal', 'Heal', reverb(x, 1.6, 0.35))

d = 1.1
wob = saw(glide(330, 110, d) * (1 + 0.04 * np.sin(2 * np.pi * 7 * T(d))), d, 8)
bub = silence(d); r = np.random.default_rng(91)
for k in range(9): place(bub, sine(glide(r.uniform(300, 700), r.uniform(900, 1400), 0.05), 0.05) * dec(0.05, 0.02) * 0.3, r.uniform(0, 1.0))
save('Combat', 'poison-debuff', 'Poison / debuff', reverb(filt(wob, 'low', 1400) * adsr(d, 0.02, 0.2, 0.7, 0.4) * 0.5 + bub, 0.9, 0.2))

d = 1.5
growl = filt(noise(d, 101), 'band', [80, 700]) * (0.6 + 0.4 * np.sin(2 * np.pi * 23 * T(d)))
sub = saw(glide(70, 55, d) * (1 + 0.03 * np.sin(2 * np.pi * 9 * T(d))), d, 10)
save('Combat', 'enemy-roar', 'Enemy roar', reverb((growl * 1.4 + filt(sub, 'low', 900) * 0.6) * adsr(d, 0.08, 0.2, 0.8, 0.5), 1.2, 0.25))

def step(seed, soft=1.0, bright=1.0):
    d = 0.18
    body = filt(noise(d, seed), 'band', [150 * bright, 1600 * bright]) * dec(d, 0.035, 0.002)
    thud = sine(glide(110, 60, d), d) * dec(d, 0.03) * 0.8
    grit = silence(d); r = np.random.default_rng(seed + 500)
    for k in range(6): place(grit, filt(noise(0.006, seed + k), 'high', 2500) * 0.25, r.uniform(0.005, 0.06))
    return (body + thud + grit) * soft
x = silence(1.5)
for k in range(8): place(x, step(110 + k, 1 - k * 0.07), k * (0.17 - k * 0.006))
save('Combat', 'flee-run', 'Flee (running away)', reverb(x, 0.5, 0.1))

d = 2.2
rumble = filt(noise(d, 121), 'low', 200) * np.linspace(0.2, 1, int(d * SR)) ** 2
riser = saw(glide(80, 640, 1.8), 1.8, 10) * np.linspace(0, 1, int(1.8 * SR)) ** 2
x = rumble * 0.9; place(x, filt(riser, 'low', 2500) * 0.35, 0)
place(x, sine(glide(120, 35, 0.6), 0.6) * dec(0.6, 0.2) * 1.2 + filt(noise(0.6, 122), 'low', 2500) * dec(0.6, 0.08), 1.75)
save('Combat', 'phase-change', 'Phase change', reverb(x, 1.6, 0.25))

d = 3.2
brass = sum(filt(saw(note_hz(n) * (1 + 0.002 * np.sin(2 * np.pi * 5 * T(d))), d, 14), 'low', 1200) * a for n, a in [(36, .9), (43, .6), (48, .5), (51, .45)])
swell = adsr(d, 1.2, 0.4, 0.85, 1.4)
drum = sine(glide(70, 40, 0.8), 0.8) * dec(0.8, 0.3)
x = brass * swell * 0.5; place(x, drum * 1.1, 0.02); place(x, drum * 0.9, 1.25)
save('Combat', 'boss-appear', 'Boss appears', reverb(x, 2.0, 0.3), target=0.12)


# ---------------------------------------------------------------- jingles
def tone(n, d, kind='square', vol=0.35):
    f = note_hz(n)
    w = {'square': square(f, d, 7), 'tri': tri(f, d), 'saw': filt(saw(f, d, 10), 'low', 3000), 'sine': sine(f, d)}[kind]
    return w * adsr(d, 0.006, 0.06, 0.7, min(0.12, d * 0.4)) * vol
def seq(notes, kind='square', tempo=0.12, tail=0.8, vol=0.35):
    total = sum(dur for _, dur in notes) * tempo + tail
    x = silence(total); t = 0
    for n, dur in notes:
        if n is not None:
            for nn in (n if isinstance(n, (list, tuple)) else [n]): place(x, tone(nn, dur * tempo + 0.05, kind, vol), t)
        t += dur * tempo
    return x
fan = seq([(60, 1), (64, 1), (67, 1), (72, 2), (67, 1), (72, 4), ([60, 64, 67, 72], 6)], 'square', 0.11, 0.6, 0.28)
fan += seq([(48, 1), (48, 1), (48, 1), (48, 2), (43, 1), (48, 4), ([36, 48], 6)], 'tri', 0.11, 0.6, 0.45)
save('Jingles', 'victory-fanfare', 'Victory fanfare', reverb(fan, 1.4, 0.22))

x = silence(2.2)
for k, n in enumerate([72, 76, 79, 84]): place(x, bell(note_hz(n), 1.6, 0.8) * 0.3, k * 0.13)
save('Jingles', 'victory-chime', 'Victory chime', reverb(x, 1.6, 0.3))

x = seq([(67, 3), (63, 3), (60, 3), (55, 4), ([48, 51, 55], 10)], 'saw', 0.16, 1.0, 0.28)
save('Jingles', 'defeat-chime', 'Defeat chime', reverb(x, 2.0, 0.35))

x = seq([(60, 1), (64, 1), (67, 1), (72, 1), (76, 1), (79, 1), (84, 4)], 'square', 0.07, 0.6, 0.25)
sp = silence(len(x) / SR); r = np.random.default_rng(141)
for k in range(14): place(sp, bell(r.uniform(2500, 5000), 0.3, 0.07, 0.3) * 0.1, 0.45 + r.uniform(0, 0.5))
save('Jingles', 'level-up', 'Level up', reverb(x + sp, 1.2, 0.25))

save('Jingles', 'item-get', 'Item get', reverb(seq([(72, 1), (76, 1), (79, 1), (84, 3)], 'tri', 0.08, 0.5, 0.5), 1.0, 0.2))
save('Jingles', 'success', 'Success', reverb(seq([(67, 1), ([72, 76], 4)], 'square', 0.1, 0.5, 0.25), 1.0, 0.22))

d = 0.5
x = silence(0.55)
place(x, square(196, 0.16, 7) * adsr(0.16, 0.003, 0.03, 0.8, 0.04) * 0.35, 0)
place(x, square(147, 0.28, 7) * adsr(0.28, 0.003, 0.05, 0.8, 0.12) * 0.35, 0.15)
save('Jingles', 'failed-action', 'Failed action', reverb(filt(x, 'low', 2500), 0.4, 0.1))

x = silence(1.4)
for k in range(3):
    place(x, filt(saw(glide(880, 660, 0.18), 0.18, 10), 'low', 4000) * adsr(0.18, 0.005, 0.03, 0.8, 0.04) * 0.4, k * 0.22)
place(x, filt(saw(587, 0.6, 10), 'low', 3000) * dec(0.6, 0.25) * 0.4 + filt(saw(831, 0.6, 10), 'low', 3000) * dec(0.6, 0.25) * 0.3, 0.7)
save('Jingles', 'danger-alert', 'Danger alert', reverb(x, 0.9, 0.2))

x = seq([(57, 2), (62, 2), (64, 2), (69, 6)], 'tri', 0.18, 0.8, 0.45)
save('Jingles', 'quest-start', 'Quest start', reverb(x, 1.4, 0.28))


# ---------------------------------------------------------------- UI
d = 0.08
save('UI', 'menu-select', 'Menu select', target=0.11, x= reverb(sine(1320, d) * dec(d, 0.025, 0.001) * 0.6 + sine(2640, d) * dec(d, 0.012) * 0.2, 0.3, 0.08))
save('UI', 'menu-confirm', 'Menu confirm', reverb(seq([(81, 1), (88, 2)], 'sine', 0.06, 0.2, 0.6), 0.4, 0.12))
save('UI', 'menu-cancel', 'Menu cancel', reverb(seq([(81, 1), (74, 2)], 'sine', 0.06, 0.2, 0.6), 0.4, 0.12))

x = silence(0.55)
place(x, square(988, 0.08, 7) * 0.3, 0)
place(x, square(1319, 0.45, 7) * dec(0.45, 0.14) * 0.3, 0.075)
save('UI', 'coin', 'Coin', x)

x = silence(1.1); r = np.random.default_rng(151)
for k in range(7): place(x, bell(r.uniform(3200, 4800), 0.25, 0.05, 0.8) * 0.12, r.uniform(0, 0.25))
place(x, bell(1568, 0.9, 0.35) * 0.3 + bell(2093, 0.9, 0.3) * 0.25, 0.3)
save('UI', 'purchase', 'Purchase', reverb(x, 0.8, 0.2))

save('UI', 'text-blip', 'Text blip', square(880, 0.035, 5) * dec(0.035, 0.012, 0.0005) * 0.3, target=0.1)
d = 0.4
save('UI', 'page-turn', 'Page turn', reverb(filt(noise(d, 161), 'band', [1200, 7000]) * np.sin(np.linspace(0, np.pi, int(d * SR))) ** 4 * (0.6 + 0.4 * np.sin(2 * np.pi * 30 * T(d))), 0.3, 0.08))
save('UI', 'notification', 'Notification', reverb(bell(1568, 1.0, 0.45) * 0.4 + np.concatenate([silence(0.09), bell(2093, 0.91, 0.4) * 0.35]), 1.0, 0.25))
save('UI', 'error-buzz', 'Error buzz', filt(square(110, 0.35, 15) * adsr(0.35, 0.005, 0.05, 0.9, 0.05), 'low', 2200) * 0.5)


# ---------------------------------------------------------------- world
for k in range(4): save('World', f'footstep-{k + 1}', f'Footstep {k + 1}', reverb(step(200 + k * 7, 1, 1 + k * 0.08), 0.4, 0.08))
x = silence(2.6)
for k in range(8): place(x, step(260 + k, 0.85 + 0.15 * (k % 2), 1 + 0.06 * (k % 3)), 0.1 + k * 0.31)
save('World', 'footsteps-walk', 'Footsteps (walking)', reverb(x, 0.5, 0.1))
x = silence(1.4)
for k in range(8): place(x, step(300 + k, 0.8), 0.06 + k * 0.155)
save('World', 'footsteps-run', 'Footsteps (running)', reverb(x, 0.5, 0.1))

def knock(seed):
    d = 0.2
    return filt(noise(d, seed), 'band', [180, 1400]) * dec(d, 0.02, 0.0005) + sine(glide(220, 140, d), d) * dec(d, 0.03) * 0.8
x = silence(1.2)
for k, t0 in enumerate([0, 0.22, 0.44]): place(x, knock(171 + k), t0)
save('World', 'door-knock', 'Door knock', reverb(x, 0.6, 0.15))

d = 1.4
creak_f = 380 + 120 * np.sin(np.linspace(0, 3.2, int(d * SR))) + 25 * np.sin(2 * np.pi * 11 * T(d))
creak = filt(saw(creak_f, d, 14), 'band', [500, 3500]) * (0.5 + 0.5 * np.abs(np.sin(2 * np.pi * 9 * T(d)))) * adsr(d, 0.1, 0.2, 0.7, 0.3)
x = np.concatenate([creak * 0.4, silence(0.4)]); place(x, knock(181) * 1.4, d - 0.05)
save('World', 'door-open', 'Door open (creak)', reverb(x, 0.9, 0.25))

x = silence(3.4)
for k, n in enumerate([72, 76, 79, 76, 72, 67, 72]): place(x, (bell(note_hz(n), 1.4, 0.7, 0.4) * 0.25), k * 0.38)
save('World', 'rest-lullaby', 'Rest / lullaby', reverb(x, 2.0, 0.35))

x = silence(2.6)
for k, n in enumerate([84, 79, 76, 72, 67]): place(x, bell(note_hz(n), 1.4, 0.6, 0.5) * 0.25, k * 0.3)
save('World', 'go-to-sleep', 'Go to sleep', reverb(x, 2.0, 0.4))

def chirp(seed, base):
    r = np.random.default_rng(seed); d = r.uniform(0.06, 0.12)
    f = base * (1 + 0.25 * np.sin(np.linspace(0, np.pi * r.uniform(1, 3), int(d * SR))))
    return sine(f, d) * np.sin(np.linspace(0, np.pi, int(d * SR))) ** 2
x = silence(3.0)
pad = sum(sine(note_hz(n), 3.0) * a for n, a in [(60, .25), (64, .2), (67, .18), (72, .12)]) * adsr(3.0, 0.8, 0.5, 0.8, 1.0)
x += pad * 0.5; r = np.random.default_rng(191)
for k in range(14): place(x, chirp(191 + k, r.uniform(2800, 4200)) * 0.3, r.uniform(0.2, 2.5))
save('World', 'new-day', 'New day (morning)', reverb(x, 1.6, 0.3))

def beat():
    d = 0.25
    return sine(glide(70, 45, d), d) * dec(d, 0.06, 0.003) + filt(noise(d, 7), 'low', 300) * dec(d, 0.03) * 0.3
x = silence(2.5)
for k in range(3): place(x, beat(), k * 0.8); place(x, beat() * 0.7, k * 0.8 + 0.22)
save('World', 'heartbeat', 'Heartbeat', x)

d = 3.0
cr = filt(noise(d, 201), 'low', 6000) * 0.0
thunder = filt(noise(d, 202), 'low', 400) * np.exp(-T(d) / 0.9) * (1 + 0.6 * np.sin(2 * np.pi * 3 * T(d)))
crack = filt(noise(d, 203), 'band', [800, 6000]) * dec(d, 0.12, 0.002) * 0.6
save('World', 'thunder', 'Thunder', reverb(thunder * 1.5 + crack, 2.0, 0.3))

# ambience loops (6 s, seamless)
L = 6.6
wind = filt(noise(L, 211), 'band', [200, 1200]) * (0.55 + 0.45 * np.sin(2 * np.pi * 0.17 * T(L)) * np.sin(2 * np.pi * 0.07 * T(L) + 1))
wind += filt(noise(L, 212), 'band', [1500, 3500]) * 0.12 * (0.5 + 0.5 * np.sin(2 * np.pi * 0.23 * T(L)))
save('Ambience', 'wind-loop', 'Wind (loop)', loopable(wind), loop=True, peak=0.6)

fire = filt(noise(L, 221), 'low', 500) * 0.35
r = np.random.default_rng(222)
for k in range(140): place(fire, filt(noise(0.012, 300 + k), 'high', 1500) * r.uniform(0.2, 1.0) * dec(0.012, 0.004, 0.0003), r.uniform(0, L - 0.02))
for k in range(12): place(fire, filt(noise(0.05, 500 + k), 'band', [600, 4000]) * dec(0.05, 0.012) * 1.2, r.uniform(0, L - 0.06))
save('Ambience', 'campfire-loop', 'Campfire (loop)', loopable(fire), loop=True, peak=0.6)

rain = filt(noise(L, 231), 'band', [400, 8000]) * 0.35
r = np.random.default_rng(232)
for k in range(400): place(rain, filt(noise(0.008, 700 + k), 'band', [2000, 7000]) * r.uniform(0.05, 0.3) * dec(0.008, 0.003, 0.0002), r.uniform(0, L - 0.01))
save('Ambience', 'rain-loop', 'Rain (loop)', loopable(rain), loop=True, peak=0.6)

cave = filt(noise(L, 241), 'low', 180) * 0.6
r = np.random.default_rng(242)
for k in range(5): place(cave, reverb(sine(r.uniform(1400, 2400), 0.05) * dec(0.05, 0.015), 1.0, 0.6)[: int(1.05 * SR)] * 0.4, r.uniform(0.2, L - 1.2))
save('Ambience', 'cave-drips-loop', 'Cave drips (loop)', loopable(cave), loop=True, peak=0.6)

with open(os.path.join(OUT, 'index.json'), 'w') as f:
    json.dump(MANIFEST, f, indent=1)
print(len(MANIFEST), 'sounds')
