import {Composition} from "remotion";
import {DefaultValuesV03} from "./v03/DefaultValuesV03";

export const RemotionRoot = () => {
  return (
    <Composition
      id="DefaultValuesV03"
      component={DefaultValuesV03}
      durationInFrames={1560}
      fps={30}
      width={1080}
      height={1920}
    />
  );
};
