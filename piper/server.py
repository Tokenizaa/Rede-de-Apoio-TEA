import hmac
import io
import os
import threading
import wave
from pathlib import Path

from flask import Flask, Response, jsonify, request
from piper_tts import PiperVoice, SynthesisConfig

VOICE_NAMES = (
    "pt_BR-cadu-medium",
    "pt_BR-jeff-medium",
    "pt_BR-faber-medium",
)
VOICE_DIR = Path(os.environ.get("PIPER_VOICE_DIR", "/voices"))
API_KEY = os.environ.get("PIPER_API_KEY", "").strip()
if not API_KEY:
    raise RuntimeError("PIPER_API_KEY must be configured")

voices = {}
voice_locks = {}
for voice_name in VOICE_NAMES:
    model_path = VOICE_DIR / f"{voice_name}.onnx"
    if not model_path.is_file():
        raise RuntimeError(f"Missing Piper model: {model_path}")
    voices[voice_name] = PiperVoice.load(str(model_path))
    voice_locks[voice_name] = threading.Lock()

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024


@app.get("/health")
def health():
    return jsonify({"status": "healthy", "voices": len(voices)})


@app.post("/synthesize")
def synthesize():
    supplied = request.headers.get("Authorization", "")
    expected = f"Bearer {API_KEY}"
    if not hmac.compare_digest(supplied, expected):
        return jsonify({"error": "Unauthorized"}), 401

    payload = request.get_json(silent=True) or {}
    text = payload.get("text")
    voice_name = payload.get("voice", VOICE_NAMES[0])
    if not isinstance(text, str) or not text.strip() or len(text) > 2400:
        return jsonify({"error": "Text must contain between 1 and 2400 characters"}), 400
    if voice_name not in voices:
        return jsonify({"error": "Unsupported voice"}), 400

    output = io.BytesIO()
    try:
        with voice_locks[voice_name]:
            with wave.open(output, "wb") as wav_file:
                voices[voice_name].synthesize_wav(
                    text.strip(),
                    wav_file,
                    syn_config=SynthesisConfig(
                        length_scale=1.0,
                        noise_scale=0.667,
                        noise_w_scale=0.8,
                        sentence_silence=0.12,
                    ),
                )
        return Response(output.getvalue(), mimetype="audio/wav", headers={
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        })
    except Exception:
        app.logger.exception("Piper synthesis failed")
        return jsonify({"error": "Speech synthesis failed"}), 503


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "5000")), threaded=True)
