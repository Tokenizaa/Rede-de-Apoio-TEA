# Piper TTS — Rede de Apoio TEA

Serviço isolado de síntese de voz para mensagens dos agentes. O runtime Piper não roda dentro de uma Vercel Function: ele é executado como um serviço Docker separado, com modelos carregados na memória.

## Vozes incluídas

- `pt_BR-cadu-medium`
- `pt_BR-jeff-medium`
- `pt_BR-faber-medium`

O backend da aplicação escolhe a voz a partir do identificador do agente. Os modelos e seus arquivos `MODEL_CARD` são incluídos na imagem para manter a informação de proveniência/licença junto dos pesos.

**Licenças:** o engine Piper é GPL-3.0-or-later. As licenças das vozes são independentes do engine e devem ser verificadas pela cadeia de treinamento. Cadu e Jeff usam bases CC0 conforme seus cartões atuais; Faber tem obrigação de atribuição associada à base Hi-Fi TTS (CC BY 4.0). A documentação oficial de licenciamento do Piper explica que a licença da linha Dataset não é, por si só, uma licença dos pesos e que a cadeia de treinamento deve ser verificada. Para distribuição/comercialização, preserve os cartões e a atribuição aplicável. Consulte:
- https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md
- https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md
- https://huggingface.co/rhasspy/piper-voices

## Executar localmente

```bash
docker build -t rede-apoio-piper ./piper
docker run --rm -p 5000:5000 -e PIPER_API_KEY="uma-chave-longa-e-aleatoria" rede-apoio-piper
```

Verifique a saúde:

```bash
curl http://localhost:5000/health
```

Teste a síntese:

```bash
curl -X POST http://localhost:5000/synthesize \
  -H "Authorization: Bearer uma-chave-longa-e-aleatoria" \
  -H "Content-Type: application/json" \
  -d '{"text":"Olá! Sou a Stella, da Rede de Apoio TEA.","voice":"pt_BR-faber-medium"}' \
  --output teste.wav
```

## Configurar a aplicação Vercel

Depois de publicar este Dockerfile em um serviço de containers com HTTPS, configure no projeto Vercel:

- `PIPER_TTS_URL`: URL HTTPS do serviço, sem barra final.
- `PIPER_TTS_API_KEY`: o mesmo segredo configurado como `PIPER_API_KEY` no serviço Piper.
- `FIREBASE_STORAGE_BUCKET` (opcional): `gen-lang-client-0965770254.firebasestorage.app`.

A aplicação encaminha o token Firebase do usuário autenticado à API REST do Storage; não é necessário cadastrar uma chave privada de conta de serviço na Vercel. Publique as regras do arquivo `storage.rules` no projeto Firebase antes de testar uploads:

```bash
firebase deploy --only storage --project gen-lang-client-0965770254
```

Não exponha o Piper sem autenticação. Use HTTPS e uma chave longa e exclusiva. O endpoint de síntese aceita somente os nomes de voz permitidos e até 2.400 caracteres por solicitação.

## Fluxo na aplicação

1. O agente responde em texto normalmente.
2. A aplicação solicita a síntese ao endpoint autenticado `/api/ai/speech`.
3. O áudio WAV é salvo no Firebase Storage, não no disco efêmero da Vercel.
4. A mensagem do agente é gravada no Firestore com o anexo de áudio.
5. O player protegido da conversa reproduz o arquivo para os participantes autorizados.

A ausência ou indisponibilidade do Piper não deve impedir a entrega da resposta textual do agente.
