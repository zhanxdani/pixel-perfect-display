/** The places the rider passes, in turn: a palette each (docs/game.md). */
export type PlaceKey = "jailoo" | "issykKul" | "sonKul" | "pass";

export type Palette = {
  skyTop: string;
  skyLow: string;
  grassA: string;
  grassB: string;
  path: string;
  light: string;
  /** From the sky and from the ground. */
  sky: string;
  ground: string;
  ridge: string;
  /** What the models are multiplied by. */
  tint: string;
  sun: number;
  fill: number;
  /** 0…1: a lake to the right, stars, snow in the air. */
  lake: number;
  night: number;
  snow: number;
};

export const PLACE_LENGTH = 900;

export const PLACES: { key: PlaceKey; palette: Palette }[] = [
  {
    key: "jailoo",
    palette: {
      skyTop: "#1d84d8",
      skyLow: "#cfeef5",
      grassA: "#7dbb45",
      grassB: "#a3cf58",
      path: "#d3b37c",
      light: "#fff0cf",
      sky: "#cfeaff",
      ground: "#8ea654",
      ridge: "#ffffff",
      tint: "#ffffff",
      sun: 2.7,
      fill: 1.5,
      lake: 0,
      night: 0,
      snow: 0,
    },
  },
  {
    key: "issykKul",
    palette: {
      skyTop: "#1b74cf",
      skyLow: "#ffdcb0",
      grassA: "#a9b85a",
      grassB: "#d2c477",
      path: "#ecd3a0",
      light: "#ffe2b4",
      sky: "#d7ecff",
      ground: "#c2a66a",
      ridge: "#ffe9dc",
      tint: "#fff4e4",
      sun: 2.8,
      fill: 1.45,
      lake: 1,
      night: 0,
      snow: 0,
    },
  },
  {
    key: "sonKul",
    palette: {
      skyTop: "#0a1230",
      skyLow: "#3f4f83",
      grassA: "#4c6a58",
      grassB: "#6d8a68",
      path: "#9a958f",
      light: "#c9d6ff",
      sky: "#9db0e6",
      ground: "#4a5670",
      ridge: "#8796c2",
      tint: "#dbe3ff",
      sun: 1.5,
      fill: 1.5,
      lake: 0,
      night: 1,
      snow: 0,
    },
  },
  {
    key: "pass",
    palette: {
      skyTop: "#4a98d4",
      skyLow: "#eef5fa",
      grassA: "#e9f1f7",
      grassB: "#ffffff",
      path: "#c5cfd8",
      light: "#fff6ea",
      sky: "#e6f2ff",
      ground: "#b7c8d8",
      ridge: "#ffffff",
      tint: "#eef5ff",
      sun: 2.1,
      fill: 1.55,
      lake: 0,
      night: 0,
      snow: 1,
    },
  },
];

export const placeAt = (metres: number) => Math.floor(metres / PLACE_LENGTH) % PLACES.length;
