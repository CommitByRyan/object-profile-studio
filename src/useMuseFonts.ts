import {useEffect, useState} from "react";
import {useDelayRender} from "remotion";
import {ensureFonts} from "./fonts";

export const useMuseFonts = () => {
  const {delayRender, continueRender, cancelRender} = useDelayRender();
  const [handle] = useState(() => delayRender("Loading Muse fonts"));

  useEffect(() => {
    ensureFonts()
      .then(() => continueRender(handle))
      .catch((error: unknown) => cancelRender(error));
  }, [cancelRender, continueRender, handle]);
};
