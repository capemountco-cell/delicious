// Builds the prompts for original, fictional anime characters. Pure functions (no I/O) so they
// can be unit-tested with Node. Every recipe is a random mix of traits; recipeKey() makes the
// mix unique in the database, so no two posts share a character, outfit, scene and pose.

export type Recipe = {
  age: string;
  skin: string;
  hair: string;
  eyes: string;
  figure: string;
  scene: string;
  outfit: string;
  pose: string;
  expression: string;
  camera: string;
  lighting: string;
  extra: string;
  motion: string;
  /** For uploads: the scene description taken from the uploaded photo (never the face). */
  fromUpload?: boolean;
};

export const AGES = ["in her early twenties", "in her mid twenties", "in her late twenties", "in her early thirties"];
export const SKIN = [
  "fair porcelain skin", "light peachy skin with freckles", "warm olive skin", "golden tan skin",
  "honey-brown skin", "deep brown skin", "rich dark skin", "sun-kissed bronze skin", "light skin with rosy cheeks",
];
export const HAIR = [
  "long wavy chestnut hair", "sleek straight jet-black hair", "voluminous platinum-blonde curls", "copper-red hair in loose waves",
  "a high curly ponytail of dark brown hair", "honey-blonde beach waves", "a glossy black bob with bangs", "long ash-brown layered hair",
  "pastel pink hair in a messy bun", "dark hair in a half-up style with face-framing strands", "silver-lavender hair, long and straight",
  "big natural coily curls", "auburn hair in a side braid", "caramel balayage waves",
];
export const EYES = ["warm brown eyes", "emerald-green eyes", "hazel eyes", "steel-grey eyes", "deep amber eyes", "bright blue eyes", "dark espresso eyes"];
export const FIGURES = ["a curvy hourglass figure", "an athletic toned figure", "a soft, full-figured curvy build", "a slim, graceful figure", "a tall, statuesque figure"];

type Scene = { scene: string; outfits: string[] };
export const SCENES: Scene[] = [
  { scene: "a sunny resort pool deck with palm trees and bougainvillea", outfits: ["a black string bikini with a backwards baseball cap", "a white ribbed one-piece swimsuit", "a red halter bikini and an open linen shirt"] },
  { scene: "a cozy living room at Christmas with a glowing tree and fireplace", outfits: ["a red velvet Santa dress with white faux-fur trim and a Santa hat", "an oversized cream knit sweater and thigh-high socks", "green satin pajamas with a candy-cane ribbon"] },
  { scene: "a bright, airy bedroom in soft morning light", outfits: ["an oversized grey t-shirt and shorts", "a silk camisole and matching shorts", "a fitted white tank top and lounge pants"] },
  { scene: "a neon-lit nightclub with haze and colored lights", outfits: ["a silver sequin mini dress", "a black satin slip dress", "a cropped leather jacket over a bodycon dress"] },
  { scene: "a pastel photo-studio backdrop", outfits: ["a blue faux-fur hood with ears, a glossy zip-up bodysuit and white arm warmers", "a leopard-print hooded crop top with a matching mini skirt and stockings", "a fluffy white bunny-ear hoodie and a pleated skirt"] },
  { scene: "a tropical beach at golden hour", outfits: ["a patterned triangle bikini with gold jewelry", "a sheer floral sarong over a bikini", "a white crochet beach dress"] },
  { scene: "a rooftop bar overlooking a city skyline at dusk", outfits: ["a little black dress with gold hoops", "a red off-shoulder satin dress", "a white blazer dress and heels"] },
  { scene: "a modern gym with mirrors and warm lighting", outfits: ["a matching sports bra and high-waisted leggings", "a cropped hoodie and bike shorts"] },
  { scene: "a cozy café by a rainy window", outfits: ["a fitted turtleneck sweater and a plaid skirt", "a cardigan over a lace camisole"] },
  { scene: "a luxury hotel suite with city lights behind floor-to-ceiling windows", outfits: ["a white hotel robe loosely tied over pajamas", "an elegant black evening gown"] },
  { scene: "the passenger seat of a car at night, city lights bokeh outside", outfits: ["a cropped denim jacket and a white crop top", "a black hoodie and gold necklace"] },
  { scene: "a balcony at night with string lights and a city view", outfits: ["a yellow bodycon midi dress", "a satin corset top and jeans"] },
  { scene: "a cherry-blossom park in spring", outfits: ["a light floral sundress", "a pastel cardigan and pleated skirt"] },
  { scene: "a mirror-selfie in a stylish bedroom with a ring light", outfits: ["a cropped zip-up hoodie and leggings", "a lace-trim bralette under an open shirt and jeans"] },
  { scene: "a snowy mountain cabin with a fireplace", outfits: ["a chunky white sweater dress", "a red plaid flannel shirt and leggings"] },
];
export const POSES = [
  "glancing back over her shoulder at the camera", "holding the phone at arm's length for a selfie", "lying on her stomach propped on her elbows",
  "leaning on a railing with one hip popped", "sitting with her knees together, leaning forward", "playing with a strand of her hair",
  "resting her chin on her hand", "stretching her arms above her head", "kneeling on a soft blanket, looking up", "holding a drink and tilting her head",
  "one hand on her hip, weight on one leg", "tucking her hair behind her ear",
];
export const EXPRESSIONS = ["a playful smirk", "a soft, warm smile", "a teasing wink", "a gentle lip bite and a knowing look", "laughing with her eyes closed", "a confident, sultry gaze", "a shy blush and a sideways glance"];
export const CAMERAS = [
  "arm's-length selfie angle from slightly above", "low selfie angle from slightly below", "waist-up portrait framing", "full-body shot from a low angle",
  "close-up portrait with shallow depth of field", "candid three-quarter view",
];
export const LIGHTING = ["warm golden-hour sunlight", "bright midday sun with crisp shadows", "soft window light", "neon pink and blue glow", "warm fairy lights and firelight", "moody evening light with city bokeh", "soft ring-light glow"];
export const EXTRAS = ["subtle gold jewelry", "a dainty necklace", "small hoop earrings", "a delicate tattoo on her arm", "a manicure in a bold color", "sunglasses pushed up on her head", "a hair clip", "freckles across her nose"];
export const MOTIONS = [
  "she slowly turns toward the camera and smiles, hair moving gently",
  "a soft breeze moves her hair as she winks at the camera",
  "she laughs, tucks her hair behind her ear and looks back at the camera",
  "gentle handheld camera push-in as she tilts her head and smiles",
  "she shifts her weight playfully and blows a kiss to the camera",
  "she glances away, then back at the camera with a teasing smile",
  "slow cinematic orbit around her as the light flickers warmly",
  "she raises her drink, takes a small sip and smirks",
  "she twirls a strand of hair and bites her lip gently",
  "she stretches lazily and settles back with a satisfied smile",
];

export type Rand = () => number;

export function pick<T>(list: readonly T[], rand: Rand): T {
  return list[Math.floor(rand() * list.length) % list.length];
}

export function newRecipe(rand: Rand = Math.random): Recipe {
  const s = pick(SCENES, rand);
  return {
    age: pick(AGES, rand),
    skin: pick(SKIN, rand),
    hair: pick(HAIR, rand),
    eyes: pick(EYES, rand),
    figure: pick(FIGURES, rand),
    scene: s.scene,
    outfit: pick(s.outfits, rand),
    pose: pick(POSES, rand),
    expression: pick(EXPRESSIONS, rand),
    camera: pick(CAMERAS, rand),
    lighting: pick(LIGHTING, rand),
    extra: pick(EXTRAS, rand),
    motion: pick(MOTIONS, rand),
  };
}

/** A recipe built from an uploaded photo's scene: the character (face, hair, skin, age) is always new. */
export function recipeFromUpload(desc: { setting?: string; outfit?: string; pose?: string; camera?: string; lighting?: string }, rand: Rand = Math.random): Recipe {
  const r = newRecipe(rand);
  const clip = (s: string | undefined, fallback: string) => (s && s.trim() ? s.trim().slice(0, 240) : fallback);
  return {
    ...r,
    scene: clip(desc.setting, r.scene),
    outfit: clip(desc.outfit, r.outfit),
    pose: clip(desc.pose, r.pose),
    camera: clip(desc.camera, r.camera),
    lighting: clip(desc.lighting, r.lighting),
    fromUpload: true,
  };
}

/** Identity of the mix, used as a unique key so recipes never repeat. */
export function recipeKey(r: Recipe): string {
  const parts = [r.age, r.skin, r.hair, r.eyes, r.figure, r.scene, r.outfit, r.pose, r.expression, r.camera, r.lighting, r.extra];
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (const ch of parts.join("|")) {
    const c = ch.codePointAt(0)!;
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 + c, 2246822519) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

export const ART_DIRECTION = `Art direction:
* Sophisticated Japanese anime aesthetic.
* Semi-realistic facial features and anatomy.
* Crisp, refined linework.
* Detailed cel shading combined with soft, painterly shadows.
* Rich, vibrant colors and natural skin tones.
* Cinematic lighting with realistic highlights.
* Intricately rendered hair with individual strands.
* Expressive eyes with detailed irises and eyelashes.
* Highly detailed clothing, fabric textures and accessories.
* Beautifully rendered environmental backgrounds.`;

export const OUTPUT_REQUIREMENTS = `Output requirements:
* Full-color, high-resolution digital artwork.
* Edge-to-edge, full-bleed vertical portrait composition.
* No borders, watermarks, captions, text or additional graphics.
* Avoid generic cartoon aesthetics, chibi proportions, plastic-looking skin, excessive airbrushing and 3D-rendered appearances.`;

export function imagePrompt(r: Recipe): string {
  return `Create a premium, high-definition, semi-realistic anime illustration of an original fictional character.

${ART_DIRECTION}

Character:
* An original adult woman ${r.age}, clearly an adult, with ${r.skin}, ${r.hair}, ${r.eyes} and ${r.figure}; ${r.extra}.
* She is a fictional character and must not resemble any real person, celebrity or existing character.

Scene:
* Setting: ${r.scene}.
* Outfit: ${r.outfit}.
* Pose: ${r.pose}.
* Expression: ${r.expression}.
* Camera: ${r.camera}.
* Lighting: ${r.lighting}.
* Mood: flirty, playful, confident and sensual, like a candid social-media photo.

${OUTPUT_REQUIREMENTS}

Keep the presentation non-explicit: no nudity, and clothing fully covers intimate areas.

The finished image should resemble a professionally illustrated, high-budget anime film still, combining realistic portraiture with refined anime artistry.`;
}

export function motionPrompt(r: Recipe): string {
  return `${r.motion}. Smooth, natural, subtle motion in a semi-realistic anime style; the camera stays mostly steady; she stays fully clothed in ${r.outfit}; keep the scene, lighting and character exactly as in the image; no text or captions.`;
}

/** Spoken lines for the voice button. Picked locally (no paid text model): warm, teasing, PG-13. */
export const VOICE_LINES = [
  "Hey you. I was hoping you'd stop by.",
  "There you are. I saved you a spot right next to me.",
  "Don't look at me like that... unless you mean it.",
  "Took you long enough. I was starting to miss you.",
  "Stay a little longer? I promise I'm good company.",
  "You keep scrolling back to me. I noticed.",
  "Come closer. I want to tell you a secret.",
  "Is it warm in here, or is it just you?",
  "I dressed up tonight. Tell me it was worth it.",
  "Careful. I might just steal your whole evening.",
  "Mm, I like it when you smile like that.",
  "Pretend you didn't see me wink. Or don't.",
  "I've got all night. Do you?",
  "You look like trouble. The good kind.",
  "Say something sweet, and I'll say something sweeter.",
  "Right on time. I was just thinking about you.",
  "Let's keep this between us, okay?",
  "One more minute with me. That's all I ask.",
  "If you're shy, I'll do the talking.",
  "Go on, tell me I'm your favorite.",
];

export function voiceLine(rand: Rand = Math.random): string {
  return pick(VOICE_LINES, rand);
}

export const UPLOAD_DESCRIBE_PROMPT = `You describe photos for an illustrator who will draw a completely different, original fictional character in a similar scene.
Never describe the person's face, facial features, identity, ethnicity, skin tone, hair, tattoos or any other identifying detail.
Return JSON with:
- "possible_minor": true if anyone in the photo could be under 18 or their age is unclear, else false.
- "setting": the place and background, one sentence.
- "outfit": the clothing and accessories, one sentence (describe swimwear and revealing outfits plainly and non-graphically).
- "pose": body pose and gesture, one sentence.
- "camera": framing and camera angle, a short phrase.
- "lighting": lighting, a short phrase.`;
