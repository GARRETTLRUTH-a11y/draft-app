import type { Photo } from "./imageGallery";

const generated =
  /trainedAlgorithmicMedia|OpenAI (?:Image|Media|C2PA|ChatGPT)|DALL-E|ChatGPT Image|Stable Diffusion|Midjourney|Google Generative AI|AI-generated image|ComfyUI|Adobe Firefly|Gemini Generated Image|DigitalSourceType.{0,80}compositeWithTrainedAlgorithmicMedia|Image Creator from Microsoft|Mematic|Imgflip|Meme Generator|parameters\x00.{0,80}Steps: \d+, Sampler:/i;
const named =
  /chat[-_ ]?gpt|gemini[_ -]?(?:generated|image)|dall[-_ ]?e\b|midjourney|openai[_ -]?image|grok[_ -]?(?:image|imagine)|generated[_ -]?image|imagen[_ -]?\d|copilot[_ -]?image|(?:^|[\W_])(?:memes?|imgflip|mematic|memecreator|memegenerator|makeameme|memedroid|memes?[-_ ]?maker|memeatic|makeitmeme|ifunny|tenor|giphy)(?:[\W_0-9]|$)/i;

export async function gameArt(
  bytes: Buffer,
  name: string,
): Promise<Photo["evidence"]> {
  const header = bytes.subarray(0, 262144).toString("latin1");
  if (
    generated.test(header) ||
    (bytes.length > 262144 &&
      generated.test(bytes.subarray(-262144).toString("latin1")))
  )
    return "metadata";
  if (
    /Exif\x00\x00/.test(header) &&
    /iPhone|NIKON|Canon|SAMSUNG|Pixel \d|Sony|FUJIFILM/i.test(header)
  )
    return;
  if (
    /screenshot|scoreboard|box[-_ ]?score|game[-_ ]?stats|playstation|xbox[-_ ]?capture/i.test(
      name,
    )
  )
    return;
  if (named.test(name.normalize("NFKC"))) return "filename";
}
