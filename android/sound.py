# Звуки сповіщень Hodynka «Дерево»: новий запис (ноти вгору) і скасування (ті самі ноти вниз).
# Синтезовано тут, чужих семплів немає. python3 android/sound.py, потрібні numpy і ffmpeg.
import os, subprocess, tempfile, wave
import numpy as np
SR, OUT = 44100, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'res', 'raw')
WOOD = [(1, 1, 9), (3.93, .28, 26), (9.2, .08, 60)]                     # тон, гучність, згасання
D5, G5, D6 = 587.33, 783.99, 1174.66

def note(f, d):
    t = np.arange(int(SR * d)) / SR
    return sum(a * np.sin(2 * np.pi * f * k * t) * np.exp(-t * q) for k, a, q in WOOD) * np.minimum(1, t / .002)

def save(name, notes):
    x = np.zeros(SR)
    for i, f in enumerate(notes):
        at, s = int(i * .11 * SR), note(f, .7 if i == 2 else .6); s = s[:len(x) - at]; x[at:at + len(s)] += s
    for delay, g in [(.061, .16), (.097, .11), (.149, .07)]:            # трохи простору
        k = int(SR * delay); x[k:] += g * x[:-k]
    n = int(SR * .3); x[-n:] *= np.linspace(1, 0, n) ** 2; x *= .82 / np.abs(x).max()
    with tempfile.NamedTemporaryFile(suffix='.wav') as f:
        with wave.open(f.name, 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32767).astype('<i2').tobytes())
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f.name, '-af', 'loudnorm=I=-17:TP=-1.5', '-ar', str(SR), '-c:a', 'libvorbis', '-q:a', '5', '-map_metadata', '-1', os.path.join(OUT, name + '.ogg')], check=True)

os.makedirs(OUT, exist_ok=True)
save('hodynka', [D5, G5, D6])
save('hodynka_off', [D6, G5, D5])
