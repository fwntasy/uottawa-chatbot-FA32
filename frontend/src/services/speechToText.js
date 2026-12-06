
import { pipeline } from '@huggingface/transformers';
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';

/**
 * Service de reconnaissance vocale avec Whisper.
 */

let transcriptCallback = null;
let transcriber = null;
let ffmpeg = null;
let mediaRecorder = null;
let audioChunks = [];
let recognitionLanguage = 'french';

async function loadWhisper() {
  if (!transcriber) {
    transcriber = await pipeline(
      'automatic-speech-recognition',
      'Xenova/whisper-base'
    );
  }

  return transcriber;
}

export async function preloadWhisper() {
  return await loadWhisper();
}

async function loadFFmpeg() {
  if (!ffmpeg) {
    ffmpeg = new FFmpeg();

 const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm';
    console.log('Chargement de FFmpeg en cours...');
    
    try {
        console.log('Préparation du fichier JavaScript...');
const coreURL = await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript');

console.log('Préparation du fichier WebAssembly...');
const wasmResponse = await fetch(`${baseURL}/ffmpeg-core.wasm`);
const wasmURL = URL.createObjectURL(await wasmResponse.blob());

console.log('Fichiers préparés, chargement de FFmpeg...');
  await ffmpeg.load({
  coreURL,
  wasmURL
});
console.log('FFmpeg a terminé son initialisation !');

  console.log('Chargement de FFmpeg terminé !');
} catch (error) {
  console.error('Erreur pendant le chargement de FFmpeg :', error);
  throw error;
}

    console.log('Chargement de FFmpeg terminé !');

    console.log('FFmpeg est prêt !');
  }

  return ffmpeg;
}

async function transcribeAudio(audioBlob, language) {
    console.log('Entrée dans transcribeAudio()');
  const model = await loadWhisper();
  const converter = await loadFFmpeg();
  console.log('FFmpeg chargé, prêt pour la conversion !');

  console.log('Conversion audio en WAV...');

  await converter.writeFile('audio.webm', await fetchFile(audioBlob));

  await converter.exec([
    '-i', 'audio.webm',
    '-ar', '16000',
    '-ac', '1',
    'audio.wav'
  ]);

const wavData = await converter.readFile('audio.wav');

  const audioContext = new AudioContext({ sampleRate: 16000 });
  const audioBuffer = await audioContext.decodeAudioData(
    wavData.buffer.slice(
      wavData.byteOffset,
      wavData.byteOffset + wavData.byteLength
    )
  );

  console.log('Fréquence réelle du WAV après décodage :', audioBuffer.sampleRate);

  const audioData = audioBuffer.getChannelData(0);
  let maxVolume = 0;
let sumSquares = 0;

for (let i = 0; i < audioData.length; i++) {
  const value = Math.abs(audioData[i]);

  if (value > maxVolume) {
    maxVolume = value;
  }

  sumSquares += audioData[i] * audioData[i];
}



  console.log('Audio converti :', audioBuffer.duration, 'secondes');

  await audioContext.close();
    console.log('Langue envoyée à Whisper :', language);
    console.log('Nombre d’échantillons :', audioData.length);
console.log('Premiers échantillons :', Array.from(audioData.slice(0, 10)));
  const result = await model(audioData, {
  language,
  task: 'transcribe',
  chunk_length_s: 15
});

  return result.text;
}

export function isSpeechRecognitionSupported() {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof window !== 'undefined' &&
    !!window.MediaRecorder
  );
}

export async function startListening(options = {}) {
  transcriptCallback = options.onResult || null;
  recognitionLanguage = options.language || 'french';
  audioChunks = [];

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: true
  });

  const formats = [
  'audio/ogg;codecs=opus',
  'audio/webm;codecs=opus'
];

const supportedFormat = formats.find(format =>
  MediaRecorder.isTypeSupported(format)
);

console.log('Format audio choisi :', supportedFormat);

mediaRecorder = supportedFormat
  ? new MediaRecorder(stream, { mimeType: supportedFormat })
  : new MediaRecorder(stream);

  mediaRecorder.ondataavailable = (event) => {
  console.log('Morceau audio reçu :', event.data.size, 'octets');

  if (event.data.size > 0) {
    audioChunks.push(event.data);
  }
};

  mediaRecorder.start(250);
}

export async function stopListening() {
  if (!mediaRecorder) return;

  const recorder = mediaRecorder;

const audioBlob = await new Promise((resolve) => {
  recorder.onstop = () => {
    resolve(
      new Blob(audioChunks, { type: recorder.mimeType })
    );
  };

  recorder.stop();
});

console.log('Format audio :', audioBlob.type);
console.log('Taille audio :', audioBlob.size);

recorder.stream.getTracks().forEach((track) => track.stop());

  mediaRecorder = null;
  audioChunks = [];

  const language = recognitionLanguage;

  try {
    console.log('Début de la transcription...');
    const transcript = await transcribeAudio(audioBlob, language);
    console.log('Texte reconnu par Whisper :', transcript);
    sendTranscript(transcript);
  } catch (error) {
    console.error('Erreur de transcription Whisper :', error);
    throw error;
  }
}

export function sendTranscript(transcript) {
  if (typeof transcriptCallback === 'function') {
    transcriptCallback(transcript);
  }
}
