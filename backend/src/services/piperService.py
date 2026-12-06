
import sys
import json
import base64
import io
import wave
from pathlib import Path
from piper import PiperVoice

PROJECT_ROOT = Path(__file__).resolve().parents[3]
VOICES_DIR = PROJECT_ROOT / "voices"

VOICES = {
    "fr": PiperVoice.load(str(VOICES_DIR / "fr_FR-siwis-medium.onnx")),
    "en": PiperVoice.load(str(VOICES_DIR / "en_US-lessac-medium.onnx"))
}

def generate_audio(text, language):
    voice = VOICES.get(language, VOICES["fr"])
    chunks = list(voice.synthesize(text))

    if not chunks:
        raise ValueError("Aucun audio généré.")

    audio = io.BytesIO()

    with wave.open(audio, "wb") as wav:
        wav.setnchannels(chunks[0].sample_channels)
        wav.setsampwidth(chunks[0].sample_width)
        wav.setframerate(chunks[0].sample_rate)

        for chunk in chunks:
            wav.writeframes(chunk.audio_int16_bytes)

    return base64.b64encode(audio.getvalue()).decode("ascii")


for line in sys.stdin:
    try:
        request = json.loads(line)

        audio_base64 = generate_audio(
            request["text"],
            request.get("language", "fr")
        )

        response = {
            "id": request.get("id"),
            "audio": audio_base64
        }

    except Exception as error:
        response = {
            "id": request.get("id") if "request" in locals() else None,
            "error": str(error)
        }

    print(json.dumps(response), flush=True)
