import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition || w.webkitSpeechRecognition || null) as SpeechRecognitionCtor | null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function transcribeWithGemini(
  apiKey: string,
  audioBlob: Blob,
  lang: 'en-US' | 'id-ID',
): Promise<string> {
  const base64 = await blobToBase64(audioBlob);
  const mimeType = audioBlob.type || 'audio/webm';
  const langLabel = lang === 'id-ID' ? 'Indonesian or English' : 'English';
  const res = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey.trim(),
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Transcribe the spoken interview question in ${langLabel}. Output ONLY the exact transcribed question text with no preamble or quotes.`,
              },
              {
                inlineData: {
                  mimeType,
                  data: base64,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 250,
        },
      }),
    },
  );

  if (!res.ok) {
    throw new Error(`Audio transcription error (${res.status})`);
  }
  const json = await res.json();
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  return typeof text === 'string' ? text.trim() : '';
}

export interface UseSpeechOptions {
  preferRecorder?: boolean;
  geminiApiKey?: string;
}

export interface UseSpeechReturn {
  supported: boolean;
  listening: boolean;
  recordingAudio: boolean;
  recordingSource: 'mic' | 'system' | null;
  transcribing: boolean;
  transcript: string;
  interim: string;
  error: string | null;
  start: (source?: 'mic' | 'system') => void;
  stop: () => void;
  clear: () => void;
  finishAndTranscribe: () => Promise<string | null>;
}

export function useSpeech(
  lang: 'en-US' | 'id-ID',
  options: UseSpeechOptions = {},
): UseSpeechReturn {
  const { preferRecorder = false, geminiApiKey = '' } = options;
  const hasWebSpeech = typeof window !== 'undefined' && getSpeechCtor() !== null;
  const hasMediaRecorder =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  const supported = hasWebSpeech || hasMediaRecorder;

  const [listening, setListening] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [recordingSource, setRecordingSource] = useState<'mic' | 'system' | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const wantListeningRef = useRef(false);

  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const stopMediaRecorderOnly = useCallback(() => {
    try {
      if (mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
        mediaRecRef.current.stop();
      }
    } catch {
      // ignore
    }
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    mediaRecRef.current = null;
    streamRef.current = null;
    setRecordingAudio(false);
    setRecordingSource(null);
  }, []);

  const stop = useCallback(() => {
    wantListeningRef.current = false;
    setListening(false);
    setInterim('');
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    recRef.current = null;
    stopMediaRecorderOnly();
  }, [stopMediaRecorderOnly]);

  const startAudioRecorder = useCallback(async (source: 'mic' | 'system' = 'mic') => {
    if (!hasMediaRecorder) {
      setError('Perekam audio tidak didukung di environment ini.');
      return;
    }
    if (!geminiApiKey.trim()) {
      setError(
        'Audio transcription butuh Gemini API key di Control Center -> Google Gemini API (tetap aman dipakai bersama Moyra).',
      );
      return;
    }
    setError(null);
    try {
      let stream: MediaStream;
      if (source === 'system') {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        // Stop video immediately; keep only system loopback audio
        displayStream.getVideoTracks().forEach((t) => t.stop());
        const audioTracks = displayStream.getAudioTracks();
        if (audioTracks.length === 0) {
          throw new Error('Audio sistem Windows tidak tersedia.');
        }
        stream = new MediaStream(audioTracks);
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      streamRef.current = stream;
      chunksRef.current = [];
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };
      mr.start(250);
      mediaRecRef.current = mr;
      setRecordingAudio(true);
      setRecordingSource(source);
      setListening(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Izin audio ditolak.');
      setListening(false);
      setRecordingAudio(false);
      setRecordingSource(null);
    }
  }, [hasMediaRecorder, geminiApiKey]);

  const start = useCallback((source: 'mic' | 'system' = 'mic') => {
    if (preferRecorder || source === 'system') {
      startAudioRecorder(source);
      return;
    }

    const Ctor = getSpeechCtor();
    if (!Ctor) {
      startAudioRecorder();
      return;
    }

    setError(null);
    wantListeningRef.current = true;

    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = lang;

    rec.onresult = (event) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalChunk += text + ' ';
        } else {
          interimChunk += text;
        }
      }
      if (finalChunk) {
        setTranscript((prev) => (prev ? `${prev} ${finalChunk.trim()}` : finalChunk.trim()));
      }
      setInterim(interimChunk);
    };

    rec.onerror = (event) => {
      if (event.error === 'network') {
        // Electron lacks Google Speech API keys -> seamlessly switch to native audio recorder
        wantListeningRef.current = false;
        try {
          rec.abort();
        } catch {
          // ignore
        }
        startAudioRecorder();
        return;
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setError('Izin mikrofon ditolak di halaman ini.');
        wantListeningRef.current = false;
        setListening(false);
      } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
        setError(`Mic error: ${event.error}`);
      }
    };

    rec.onend = () => {
      if (wantListeningRef.current) {
        try {
          rec.start();
        } catch {
          wantListeningRef.current = false;
          setListening(false);
        }
      } else if (!mediaRecRef.current) {
        setListening(false);
      }
    };

    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyalakan mikrofon.');
      wantListeningRef.current = false;
      setListening(false);
    }
  }, [lang, preferRecorder, startAudioRecorder]);

  const finishAndTranscribe = useCallback(async (): Promise<string | null> => {
    if (!mediaRecRef.current) {
      const combined = `${transcript} ${interim}`.trim();
      return combined || null;
    }

    const mr = mediaRecRef.current;
    const blobPromise = new Promise<Blob>((resolve) => {
      mr.onstop = () => {
        resolve(new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' }));
      };
    });

    if (mr.state !== 'inactive') {
      mr.stop();
    } else {
      return null;
    }

    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    mediaRecRef.current = null;
    streamRef.current = null;
    setRecordingAudio(false);
    setRecordingSource(null);
    setListening(false);

    const blob = await blobPromise;
    if (blob.size < 800) {
      setError('Audio terlalu singkat. Coba rekam pertanyaan lebih lama.');
      return null;
    }

    if (!geminiApiKey.trim()) {
      setError('Gemini API key belum diisi untuk transkripsi audio.');
      return null;
    }

    setTranscribing(true);
    setError(null);
    try {
      const text = await transcribeWithGemini(geminiApiKey, blob, lang);
      if (!text) {
        setError('Tidak terdengar ucapan yang jelas.');
        return null;
      }
      setTranscript(text);
      return text;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mentranskripsi audio.');
      return null;
    } finally {
      setTranscribing(false);
    }
  }, [transcript, interim, geminiApiKey, lang]);

  const clear = useCallback(() => {
    setTranscript('');
    setInterim('');
    setError(null);
  }, []);

  useEffect(() => {
    return () => {
      wantListeningRef.current = false;
      try {
        recRef.current?.abort();
      } catch {
        // ignore
      }
      stopMediaRecorderOnly();
    };
  }, [stopMediaRecorderOnly]);

  return {
    supported,
    listening,
    recordingAudio,
    recordingSource,
    transcribing,
    transcript,
    interim,
    error,
    start,
    stop,
    clear,
    finishAndTranscribe,
  };
}
