/** Downloads the free local model (1.3 GB) and the search model (0.1 GB). Safe to run again. */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from '../server/config.ts';
import { LocalEmbedder } from '../server/rag/embed.ts';
import { LocalLlm } from '../server/rag/llm/local.ts';

const MODEL_URL = 'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf';

mkdirSync(config.modelsDir, { recursive: true });
const target = LocalLlm.modelPath('qwen3.5-2b.gguf');

if (existsSync(target)) {
  console.info('Sprogmodellen er hentet i forvejen.');
} else {
  const response = await fetch(MODEL_URL);
  if (!response.ok || !response.body) throw new Error(`Kunne ikke hente modellen: ${response.status}`);
  const total = Number(response.headers.get('content-length'));
  let received = 0;
  let shown = -1;
  const progress = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length;
      const percent = Math.floor((received / total) * 20) * 5;
      if (percent !== shown) console.info(`Henter sprogmodel: ${(shown = percent)} %`);
      done(null, chunk);
    },
  });
  // Written under another name first, so an interrupted download is never mistaken for a finished one.
  await pipeline(Readable.fromWeb(response.body as never), progress, createWriteStream(`${target}.part`));
  renameSync(`${target}.part`, target);
}

const hash = createHash('sha256');
await pipeline(createReadStream(target), hash);
console.info(`SHA-256: ${hash.digest('hex')}`);

await new LocalEmbedder().query('klar');
console.info('Søgemodellen er klar. Start med "npm run build" og "npm start".');
