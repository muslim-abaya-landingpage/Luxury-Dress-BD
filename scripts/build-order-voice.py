#!/usr/bin/env python3
"""Makes audio/order-voice/*.mp3, the Bangla recordings used by admin-order-voice.js.

Run again only after changing the lists in admin-order-voice.js (needs python3, node and ffmpeg):
  pip install onnxruntime numpy
  curl -LO https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-coqui-bn-custom_female.tar.bz2
  tar xjf vits-coqui-bn-custom_female.tar.bz2
  python3 scripts/build-order-voice.py vits-coqui-bn-custom_female [--only id,id] [--all]
Voice: Coqui TTS "tts_models/bn/custom/vits-female" by @mobassir94 (Apache 2.0, free to use).
Existing files are kept unless --all or --only is given.
"""
import json, os, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "audio", "order-voice")
RATE = 22050


def clips():
    """{file id: text to say}, read from the same lists the website uses."""
    code = "require(process.argv[1]);console.log(JSON.stringify(globalThis.MaOrderVoice.recordings()))"
    return json.loads(subprocess.check_output(["node", "-e", code, os.path.join(ROOT, "admin-order-voice.js")]))


class Voice:
    def __init__(self, folder):
        import onnxruntime
        self.model = onnxruntime.InferenceSession(os.path.join(folder, "model.onnx"))
        self.tokens = {}
        for line in open(os.path.join(folder, "tokens.txt"), encoding="utf-8"):
            char, num = line.rstrip("\n").rsplit(" ", 1)
            self.tokens[char or " "] = int(num)

    def ids(self, text):
        blank, out, i = self.tokens["<BLNK>"], [], 0
        out.append(blank)
        while i < len(text):
            pair = text[i:i + 2]
            step = 2 if len(pair) == 2 and pair in self.tokens else 1
            unit = text[i:i + step]
            if unit not in self.tokens:
                raise ValueError("no sound for %r in %r" % (unit, text))
            out += [self.tokens[unit], blank]
            i += step
        return out

    def say(self, text, noise=0.3, pace=1.1):
        # A comma at the end keeps the last sound clean; a full stop adds a murmur after it.
        text = text.rstrip("।") + ", "
        ids = np.array([self.ids(text)], dtype=np.int64)
        return self.model.run(None, {"input": ids, "input_lengths": np.array([ids.shape[1]], dtype=np.int64),
                                     "scales": np.array([noise, pace, 0.3], np.float32)})[0].ravel()


def tidy(wave, tail):
    """Cut silence at both ends, same loudness for every clip, short fades, fixed pause after it."""
    frame = 220
    level = np.array([np.sqrt(np.mean(wave[i:i + frame] ** 2)) for i in range(0, len(wave) - frame, frame)])
    loud = np.where(level > max(level.max() * 0.03, 1e-4))[0]
    start, end = max(0, (loud[0] - 3) * frame), min(len(wave), (loud[-1] + 6) * frame)
    wave = wave[start:end].copy()
    voiced = level[level > level.max() * 0.2]
    wave *= min(0.16 / np.sqrt(np.mean(voiced ** 2)), 0.95 / np.abs(wave).max())
    fade = min(150, len(wave) // 4)
    wave[:fade] *= np.linspace(0, 1, fade)
    wave[-fade:] *= np.linspace(1, 0, fade)
    return np.concatenate([wave, np.zeros(int(RATE * tail), np.float32)])


def tail_for(name):
    return 0.28 if name in ("p-new", "p-many", "p-taka") or name[0] == "a" else 0.03 if name[0] in "dht" else 0.07


def save(name, wave):
    path = os.path.join(OUT, name + ".mp3")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-",
                    "-c:a", "libmp3lame", "-b:a", "48k", path], input=wave.astype(np.float32).tobytes(), check=True)


def main():
    voice, only = Voice(sys.argv[1]), None
    if "--only" in sys.argv:
        only = set(sys.argv[sys.argv.index("--only") + 1].split(","))
    os.makedirs(OUT, exist_ok=True)
    made = 0
    for name, text in clips().items():
        if only is not None and name not in only:
            continue
        if only is None and "--all" not in sys.argv and os.path.exists(os.path.join(OUT, name + ".mp3")):
            continue
        save(name, tidy(voice.say(text), tail_for(name)))
        made += 1
    print("order voice: %d recordings made in audio/order-voice" % made)


if __name__ == "__main__":
    main()
