import type { Archetype } from "./archetypes";

/**
 * Which Quaternius outfit a character wears and how its materials are retinted.
 * Material names come from the glTF files (see docs/character-design.md, pack
 * section). `hide` removes a material's triangles.
 */
export interface Outfit {
  readonly file: string; // under /models/quaternius/
  /** Material name -> colour. Unlisted materials keep the pack's colour. */
  readonly tint: Readonly<Record<string, string>>;
  readonly hide?: readonly string[];
  /** Node names to drop entirely (a pistol, a backpack). */
  readonly dropNodes?: readonly string[];
  /** Height of the model in rest pose, metres; used to scale to the archetype height. */
  readonly modelHeight: number;
  /** The head mesh already has a hat or hood, so the archetype hat is not attached. */
  readonly hasHeadwear?: boolean;
}

const MEN = "men/";
const WOMEN = "women/";

/** Regulars by name. Tints use the archetype's coat, hair and skin so the two stay in step. */
export function outfitFor(name: string, a: Archetype): Outfit {
  const skin = { Skin: a.skin, Skin_Darker: a.skin };
  const hair = { Hair: a.hairColor, Hair_Brown: a.hairColor, Hair_Blond: a.hairColor, Hair_Black: a.hairColor, Eyebrows: a.hairColor };
  switch (name) {
    case "Des":
      return { file: MEN + "Worker.gltf", modelHeight: 1.87, tint: { ...skin, ...hair, LightBrown: a.coat, Worker_Vest: "#4a3324", Worker_Yellow: a.hatColor, Moustache: a.hairColor, Brown: "#3a2f2a" }, hasHeadwear: true };
    case "Len":
      return { file: MEN + "Farmer.gltf", modelHeight: 1.87, tint: { ...skin, ...hair, Brown: a.coat, LightBlue: "#4a4a52", Beige: a.hatColor, Red: "#8a3b2a" }, hasHeadwear: true };
    case "Ade":
      return { file: MEN + "Casual_2.gltf", modelHeight: 1.87, tint: { ...skin, ...hair, LightBrown: a.coat, LightBlue: "#2a2e3a", Red_Dark: "#1a1a1a" } };
    case "Tariq":
      return { file: MEN + "Casual_Hoodie.gltf", modelHeight: 1.87, tint: { ...skin, ...hair, Purple: a.coat, LightBlue: "#2f3a4a", White: "#e8e2d2" }, hasHeadwear: true };
    case "Gordon":
      return { file: MEN + "Casual_2.gltf", modelHeight: 1.87, tint: { ...skin, Hair: a.skin, Eyebrows: a.hairColor, LightBrown: a.coat, LightBlue: "#3a3a40", Red_Dark: "#2a2622" } }; // bald: the Hair material is the scalp
    case "Kwame":
      return { file: MEN + "Suit.gltf", modelHeight: 1.87, tint: { ...skin, ...hair, Suit: a.coat, Tie: "#b8413a", White: "#e8e2d2" }, dropNodes: ["Pistol"] };
    case "Ronnie":
      return { file: MEN + "Suit.gltf", modelHeight: 1.87, tint: { ...skin, ...hair, Suit: a.coat, Tie: "#1a1a1a", White: "#f1ece2" }, dropNodes: ["Pistol"] };
    case "Maggie":
      return { file: WOMEN + "Casual.gltf", modelHeight: 1.84, tint: { ...skin, ...hair, White: a.coat, Orange: "#3a3a44", Grey: "#2a2622" } };
    case "Priya":
      return { file: WOMEN + "Suit.gltf", modelHeight: 1.84, tint: { ...skin, ...hair, Black: a.coat, White: "#f1ece2" } };
    case "Florence":
      return { file: WOMEN + "Formal.gltf", modelHeight: 1.84, tint: { ...skin, Red: a.hairColor, LimeGreen: a.coat, Gold: "#b8893a" } };
    case "Bea":
      return { file: WOMEN + "Punk.gltf", modelHeight: 1.96, tint: { ...skin, ...hair, Pink: "#8a2f5a", Black: "#1e1a1e", Grey: "#2a2622" } }; // the top is the Black material: keep it dark, the tan coat read as bare skin
    case "Ivy":
      return { file: WOMEN + "Casual.gltf", modelHeight: 1.84, tint: { ...skin, ...hair, White: a.coat, Orange: "#2f3a4a", Grey: "#1a1a1a" } };
    case "Sheila":
      return { file: WOMEN + "Worker.gltf", modelHeight: 1.86, tint: { ...skin, DarkBrown: a.hairColor, White: "#e8e2d2", Worker_Vest: a.coat, Worker_Yellow: a.hatColor, Brown_02: "#3a3a44" }, hasHeadwear: true }; // Worker_Yellow is the hard hat and the body trim, so it is tinted, not hidden
    case "Nell":
      return { file: WOMEN + "Adventurer.gltf", modelHeight: 1.83, tint: { ...skin, ...hair, LightGreen: a.coat, Green: "#2f3a4a", Gold: "#b8893a", White: "#e8e2d2" } };
    default: {
      // Unknown names alternate between a men's and a women's casual outfit by hash.
      let h = 0;
      for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
      return h % 2 === 0
        ? { file: MEN + "Casual_2.gltf", modelHeight: 1.87, tint: { ...skin, ...hair, LightBrown: a.coat, LightBlue: "#2a2e3a" } }
        : { file: WOMEN + "Casual.gltf", modelHeight: 1.84, tint: { ...skin, ...hair, White: a.coat, Orange: "#3a3a44" } };
    }
  }
}

/** Black jacket over a white shirt reads as the waistcoat from behind; the towel is attached to the shoulder bone. */
export const BARTENDER_OUTFIT: Outfit = {
  file: MEN + "Suit.gltf",
  modelHeight: 1.87,
  tint: { Skin: "#c48d63", Skin_Darker: "#c48d63", Hair: "#3b2a1e", Eyebrows: "#3b2a1e", Suit: "#141414", Tie: "#141414", White: "#ece4d6", Black: "#1a1a1a" },
  dropNodes: ["Pistol"],
};

export const INSPECTOR_OUTFIT: Outfit = {
  file: MEN + "Suit.gltf",
  modelHeight: 1.87,
  tint: { Skin: "#f1d2b6", Skin_Darker: "#f1d2b6", Hair: "#b9b1a6", Eyebrows: "#b9b1a6", Suit: "#5a6470", Tie: "#1a2a4a", White: "#f4efe6", Black: "#1a1a1a" },
  dropNodes: ["Pistol"],
};

/** Every file the game can ask for, so the loader can preload them. */
export const ALL_OUTFIT_FILES: readonly string[] = [
  MEN + "Worker.gltf", MEN + "Farmer.gltf", MEN + "Casual_2.gltf", MEN + "Casual_Hoodie.gltf", MEN + "Suit.gltf",
  WOMEN + "Casual.gltf", WOMEN + "Suit.gltf", WOMEN + "Formal.gltf", WOMEN + "Punk.gltf", WOMEN + "Worker.gltf", WOMEN + "Adventurer.gltf",
];
