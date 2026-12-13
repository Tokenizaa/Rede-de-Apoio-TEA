const MAX_TEXT_LENGTH = 2400;
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;

export const PIPER_VOICE_BY_AGENT: Record<string, string> = {
  stella: 'pt_BR-faber-medium',
  'direitos-legislacao': 'pt_BR-faber-medium',
  'educacao-inclusiva': 'pt_BR-cadu-medium',
  'comunicacao-caa': 'pt_BR-faber-medium',
  'desenvolvimento-aprendizagem': 'pt_BR-cadu-medium',
  'saude-terapias': 'pt_BR-jeff-medium',
  'assistencia-social': 'pt_BR-jeff-medium',
  'acolhimento-familiar': 'pt_BR-faber-medium',
  'conhecimento-cientifico': 'pt_BR-cadu-medium',
  'rede-servicos': 'pt_BR-jeff-medium',
  'seguranca-protecao': 'pt_BR-cadu-medium',
};

export class PiperTtsUnavailableError extends Error {
  readonly statusCode = 503;
  constructor(message: string) {
    super(message);
    this.name = 'PiperTtsUnavailableError';
  }
}

export interface PiperSynthesisResult {
  audio: Buffer;
  voice: string;
}

export async function synthesizeAgentSpeech(
  params: { text: string; agentId: string },
  fetcher: typeof fetch = fetch,
): Promise<PiperSynthesisResult> {
  const text = params.text.trim();
  if (!text || text.length > MAX_TEXT_LENGTH) {
    throw new Error(`O texto para gerar voz deve ter entre 1 e ${MAX_TEXT_LENGTH} caracteres.`);
  }

  const baseUrl = process.env.PIPER_TTS_URL?.trim().replace(/\/+$/, '');
  const apiKey = process.env.PIPER_TTS_API_KEY?.trim();
  if (!baseUrl || !apiKey) {
    throw new PiperTtsUnavailableError('O serviço de voz Piper ainda não está configurado.');
  }

  const voice = PIPER_VOICE_BY_AGENT[params.agentId] || PIPER_VOICE_BY_AGENT.stella;
  let response: Response;
  try {
    response = await fetcher(`${baseUrl}/synthesize`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'audio/wav',
      },
      body: JSON.stringify({ text, voice }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new PiperTtsUnavailableError(
      error instanceof Error ? `Não foi possível acessar o serviço Piper: ${error.message}` : 'Não foi possível acessar o serviço Piper.',
    );
  }

  if (!response.ok) {
    throw new PiperTtsUnavailableError(`O Piper respondeu com HTTP ${response.status}.`);
  }

  const mimeType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (mimeType !== 'audio/wav' && mimeType !== 'audio/x-wav') {
    throw new PiperTtsUnavailableError('O serviço Piper retornou um formato de áudio inesperado.');
  }

  const audio = Buffer.from(await response.arrayBuffer());
  if (
    audio.length < 44
    || audio.length > MAX_AUDIO_BYTES
    || audio.subarray(0, 4).toString('ascii') !== 'RIFF'
    || audio.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    throw new PiperTtsUnavailableError('O arquivo de áudio gerado pelo Piper está vazio, inválido ou excede 5 MB.');
  }

  return { audio, voice };
}
