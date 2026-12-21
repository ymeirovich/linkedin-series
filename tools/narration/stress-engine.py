"""Kokoro engine bridge for per-word stress. Called by tools/narration/narrate.mjs; reads one JSON object on stdin.
  {"op": "phonemize", "texts": [...], "lang": "en-us"}  -> prints a JSON list of phoneme strings (the engine's own phonemizer)
  {"op": "synth", "phonemes": "...", "voice": "af_heart", "speed": 1, "out": "file.wav"} -> synthesizes with is_phonemes=True, prints {"seconds": s}
Model and voices come from ~/.cache/hyperframes/tts (the folder `hyperframes tts` downloads to); HYPERFRAMES_TTS_DIR overrides it."""
import json, os, sys

req = json.load(sys.stdin)
base = os.environ.get("HYPERFRAMES_TTS_DIR") or os.path.expanduser("~/.cache/hyperframes/tts")
from kokoro_onnx import Kokoro
model = Kokoro(os.path.join(base, "models", "kokoro-v1.0.onnx"), os.path.join(base, "voices", "voices-v1.0.bin"))

if req["op"] == "phonemize":
    lang = req.get("lang", "en-us")
    print(json.dumps([model.tokenizer.phonemize(t, lang) for t in req["texts"]]))
elif req["op"] == "synth":
    import soundfile as sf
    samples, rate = model.create(req["phonemes"], voice=req["voice"], speed=float(req["speed"]), lang=req.get("lang", "en-us"), is_phonemes=True)
    sf.write(req["out"], samples, rate)
    print(json.dumps({"seconds": len(samples) / rate}))
else:
    sys.exit("unknown op " + str(req["op"]))
