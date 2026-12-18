import {loadFont} from "@remotion/fonts";
import {staticFile} from "remotion";

let fontsPromise: Promise<void> | null = null;

export const ensureFonts = () => {
  fontsPromise ??= Promise.all([
    loadFont({
      family: "Muse Sans",
      url: staticFile("fonts/NotoSansSC-VF.ttf"),
      weight: "100 900",
      format: "truetype",
    }),
    loadFont({
      family: "Muse Serif",
      url: staticFile("fonts/NotoSerifSC-VF.ttf"),
      weight: "100 900",
      format: "truetype",
    }),
  ]).then(() => undefined);

  return fontsPromise;
};
