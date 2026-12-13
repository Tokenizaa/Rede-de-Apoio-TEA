import { GoogleGenAI, type GenerateContentResponse } from '@google/genai';
import { sanitizeText } from '../moderation.ts';
import { normalizeUploadMimeType } from '../uploads.ts';

const GEMINI_AUDIO_MIME_MAP: Record<string, string> = {
  'audio/webm': 'audio/webm',
  'audio/ogg': 'audio/ogg',
  'audio/mp4': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/mpeg': 'audio/mp3',
  'audio/mp3': 'audio/mp3',
};

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;

let sharedGeminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!sharedGeminiClient) {
    sharedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedGeminiClient;
}

export class SpeechTranscriptionUnavailableError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'SpeechTranscriptionUnavailableError';
    this.statusCode = statusCode;
  }
}

export interface TranscribeAudioResult {
  transcript: string;
  modelUsed: string;
}

export type GenerateContentFn = (params: {
  model: string;
  contents: {
    parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }>;
  };
}) => Promise<Pick<GenerateContentResponse, 'text'>>;

export async function transcribeAudioBase64(
  params: {
    base64Data: string;
    mimeType: string;
    language?: string;
  },
  overrideGenerate?: GenerateContentFn,
): Promise<TranscribeAudioResult> {
  const baseMime = normalizeUploadMimeType(params.mimeType || '');
  const geminiMime = GEMINI_AUDIO_MIME_MAP[baseMime];
  if (!geminiMime) {
    throw new Error('Formato de áudio não suportado para transcrição.');
  }

  const cleanedBase64 = params.base64Data.replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanedBase64) {
    throw new Error('Nenhum áudio válido foi enviado para transcrição.');
  }

  const audioBuffer = Buffer.from(cleanedBase64, 'base64');
  if (audioBuffer.length === 0 || audioBuffer.length > MAX_AUDIO_BYTES) {
    throw new Error('Áudio vazio ou acima do limite permitido de 5 MB.');
  }

  let generateFn = overrideGenerate;
  if (!generateFn) {
    const client = getGeminiClient();
    if (!client) {
      throw new SpeechTranscriptionUnavailableError(
        'Serviço de transcrição por voz indisponível no servidor no momento.',
        503,
      );
    }
    generateFn = (req) => client.models.generateContent(req);
  }

  const language = params.language === 'pt-BR' || !params.language ? 'português do Brasil (pt-BR)' : params.language;
  const model = 'gemini-3.5-transcribe';

  try {
    const response = await generateFn({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: geminiMime,
              data: cleanedBase64,
            },
          },
          {
            text: `Transcreva com fidelidade o áudio falado em ${language}. Retorne apenas a transcrição limpa do que foi dito, com pontuação natural, sem comentários extras. Se houver apenas silêncio ou ruído sem fala inteligível, retorne exatamente uma string vazia.`,
          },
        ],
      },
    });

    const raw = typeof response.text === 'string' ? response.text.trim() : '';
    const transcript = sanitizeText(raw).slice(0, 2400);
    return {
      transcript,
      modelUsed: model,
    };
  } catch (err: unknown) {
    if (err instanceof SpeechTranscriptionUnavailableError) {
      throw err;
    }
    const detail = err instanceof Error ? err.message : 'Falha ao transcrever o áudio enviado.';
    throw new SpeechTranscriptionUnavailableError(detail, 503);
  }
}
