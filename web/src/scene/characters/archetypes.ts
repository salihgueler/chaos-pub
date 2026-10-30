import type { Hat } from "@chaos-pub/shared";

/** Kept from the primitive rig for the archetype table; the pack heads carry their own hair mesh. */
export type HairStyle = "crop" | "sidepart" | "bob" | "tiedback" | "bald";

export type Prop =
  | "pearls"
  | "newspaper"
  | "hoops"
  | "glasses"
  | "stick"
  | "watch"
  | "brooch"
  | "handbag"
  | "headphones"
  | "sleeve"
  | "rednose"
  | "phone"
  | "scarf"
  | "lanyard"
  | "garters"
  | "freckles";

export interface Archetype {
  readonly torsoR: number;
  readonly height: number;
  readonly skin: string;
  readonly hair: HairStyle;
  readonly hairColor: string;
  readonly hat: Hat;
  readonly hatColor: string;
  readonly coat: string;
  readonly props: readonly Prop[];
}

export const SKINS = ["#f1d2b6", "#e0b48f", "#c48d63", "#a66a42", "#7f4b2d", "#5a3420"] as const;
export const HAIR_COLORS = ["#1a1210", "#3b2a1e", "#6b4a2a", "#a8743a", "#b9b1a6", "#e8e2d2"] as const;
const GREY = "#b9b1a6";
const WHITE = "#e8e2d2";
const BLACK = "#1a1210";
const AUBURN = "#a8743a";

/** Section 5 of docs/character-design.md: a fixed look per regular. */
export const ARCHETYPES: Readonly<Record<string, Archetype>> = {
  Maggie: { torsoR: 0.17, height: 1.64, skin: "#f1d2b6", hair: "bob", hairColor: GREY, hat: "none", hatColor: "", coat: "#8a3b4a", props: ["pearls"] },
  Des: { torsoR: 0.19, height: 1.72, skin: "#e0b48f", hair: "crop", hairColor: GREY, hat: "flatcap", hatColor: "#3a2f26", coat: "#7a4b2a", props: ["newspaper"] },
  Priya: { torsoR: 0.16, height: 1.66, skin: "#c48d63", hair: "tiedback", hairColor: BLACK, hat: "none", hatColor: "", coat: "#2f4a6b", props: ["hoops"] },
  Len: { torsoR: 0.17, height: 1.68, skin: "#f1d2b6", hair: "sidepart", hairColor: WHITE, hat: "flatcap", hatColor: "#5a4a3a", coat: "#5c6b3a", props: ["glasses", "stick"] },
  Ade: { torsoR: 0.19, height: 1.78, skin: "#7f4b2d", hair: "crop", hairColor: BLACK, hat: "none", hatColor: "", coat: "#3f3f5c", props: ["watch"] },
  Florence: { torsoR: 0.16, height: 1.62, skin: "#f1d2b6", hair: "bob", hairColor: WHITE, hat: "none", hatColor: "", coat: "#6b4a7a", props: ["glasses", "brooch", "handbag"] },
  Tariq: { torsoR: 0.17, height: 1.74, skin: "#a66a42", hair: "crop", hairColor: BLACK, hat: "beanie", hatColor: "#6b2a3a", coat: "#4a6b63", props: ["headphones"] },
  Bea: { torsoR: 0.17, height: 1.68, skin: "#e0b48f", hair: "bob", hairColor: AUBURN, hat: "none", hatColor: "", coat: "#a0763a", props: ["sleeve"] },
  Gordon: { torsoR: 0.19, height: 1.7, skin: "#f1d2b6", hair: "bald", hairColor: GREY, hat: "none", hatColor: "", coat: "#7a4b2a", props: ["rednose"] },
  Ivy: { torsoR: 0.16, height: 1.64, skin: "#c48d63", hair: "bob", hairColor: BLACK, hat: "beanie", hatColor: "#2f4a2e", coat: "#8a3b4a", props: ["phone"] },
  Kwame: { torsoR: 0.19, height: 1.76, skin: "#5a3420", hair: "crop", hairColor: BLACK, hat: "flatcap", hatColor: "#2b2520", coat: "#5c6b3a", props: ["scarf"] },
  Sheila: { torsoR: 0.18, height: 1.66, skin: "#e0b48f", hair: "tiedback", hairColor: "#6b4a2a", hat: "none", hatColor: "", coat: "#2f4a6b", props: ["lanyard"] },
  Ronnie: { torsoR: 0.18, height: 1.72, skin: "#a66a42", hair: "sidepart", hairColor: "#3b2a1e", hat: "none", hatColor: "", coat: "#3f3f5c", props: ["garters"] },
  Nell: { torsoR: 0.16, height: 1.62, skin: "#f1d2b6", hair: "tiedback", hairColor: AUBURN, hat: "beanie", hatColor: "#3a2f26", coat: "#4a6b63", props: ["freckles"] },
};

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const HAIR_STYLES: readonly HairStyle[] = ["crop", "sidepart", "bob", "tiedback"];
const HAT_COLORS = ["#3a2f26", "#6b2a3a", "#2f4a2e", "#2b2520"] as const;

/** A known regular's look, or a seeded one for any other name (the server's coat and hat are kept). */
export function archetypeFor(name: string, coat: string, hat: Hat): Archetype {
  const known = ARCHETYPES[name];
  if (known) return known;
  const h = hash(name);
  return {
    torsoR: [0.16, 0.17, 0.18, 0.19][h % 4] ?? 0.17,
    height: 1.62 + ((h >> 3) % 17) / 100,
    skin: SKINS[(h >> 7) % SKINS.length] ?? "#e0b48f",
    hair: HAIR_STYLES[(h >> 11) % HAIR_STYLES.length] ?? "crop",
    hairColor: HAIR_COLORS[(h >> 14) % HAIR_COLORS.length] ?? "#3b2a1e",
    hat,
    hatColor: HAT_COLORS[(h >> 18) % HAT_COLORS.length] ?? "#3a2f26",
    coat,
    props: [],
  };
}
