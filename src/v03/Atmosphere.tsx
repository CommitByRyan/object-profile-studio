import React from "react";
import {AbsoluteFill, interpolate, useCurrentFrame} from "remotion";
import {BEATS, DURATION, clamp} from "./story";

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.72' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.42'/%3E%3C/svg%3E\")";

const DUST = Array.from({length: 24}, (_, index) => ({
  x: 95 + ((index * 173) % 890),
  y: 180 + ((index * 257) % 1500),
  size: 2 + (index % 5) * 0.8,
  phase: index * 1.87,
  speed: 0.008 + (index % 6) * 0.0017,
}));

export const Atmosphere: React.FC = () => {
  const frame = useCurrentFrame();
  const intro = interpolate(frame, [0, 55], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const transferHeat = interpolate(
    frame,
    [BEATS.transfer, BEATS.transfer + 90, BEATS.verdict],
    [0, 0.58, 0.28],
    {extrapolateLeft: "clamp", extrapolateRight: "clamp"},
  );
  const verdictPulse =
    frame >= 1128 && frame <= 1210
      ? Math.exp(-(frame - 1128) / 30)
      : 0;
  const warm = 0.18 + Math.sin(frame / 95) * 0.025;

  return (
    <AbsoluteFill style={{backgroundColor: "#070908", overflow: "hidden"}}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(ellipse at 76% 19%, rgba(224,170,88,${warm}) 0%, rgba(134,82,35,0.08) 29%, transparent 58%), radial-gradient(ellipse at 15% 76%, rgba(58,110,93,0.12) 0%, transparent 44%), radial-gradient(ellipse at 67% 88%, rgba(201,63,48,${0.11 + transferHeat * 0.16 + verdictPulse * 0.2}) 0%, transparent 46%), linear-gradient(155deg, #11130F 0%, #080A09 52%, #050605 100%)`,
          opacity: intro,
        }}
      />
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(112deg, rgba(255,255,255,.025) 0%, transparent 24%, transparent 72%, rgba(226,177,96,.03) 100%)",
        }}
      />
      <div
        style={{
          background:
            "linear-gradient(90deg, transparent, rgba(232,185,104,.34), transparent)",
          filter: "blur(34px)",
          height: 2,
          left: -40,
          position: "absolute",
          top: 340 + Math.sin(frame / 110) * 26,
          transform: `rotate(${-16 + Math.sin(frame / 170) * 1.6}deg)`,
          width: 1180,
        }}
      />
      <div
        style={{
          border: "1px solid rgba(238,220,190,.045)",
          borderRadius: "50%",
          height: 780,
          left: 510 + Math.sin(frame / 130) * 34,
          position: "absolute",
          top: 720 + Math.cos(frame / 145) * 30,
          width: 780,
        }}
      />
      {DUST.map((dust, index) => {
        const y = dust.y - frame * dust.speed * 28;
        const x = dust.x + Math.sin(frame * dust.speed + dust.phase) * 16;
        const opacity =
          (0.12 + (index % 4) * 0.045) *
          (0.65 + Math.sin(frame * 0.022 + dust.phase) * 0.35);
        return (
          <div
            key={index}
            style={{
              background: index % 5 === 0 ? "#D75845" : "#DFC090",
              borderRadius: "50%",
              boxShadow: "0 0 12px rgba(223,192,144,.34)",
              height: dust.size,
              left: x,
              opacity,
              position: "absolute",
              top: ((y - 120) % 1680) + 120,
              width: dust.size,
            }}
          />
        );
      })}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(ellipse at center, transparent 50%, rgba(0,0,0,.5) 100%)",
        }}
      />
      <AbsoluteFill
        style={{
          backgroundImage: GRAIN,
          mixBlendMode: "soft-light",
          opacity: 0.3,
        }}
      />
    </AbsoluteFill>
  );
};

export const EditorialChrome: React.FC = () => {
  const frame = useCurrentFrame();
  const progress = clamp(frame / (DURATION - 1));
  const section =
    frame < BEATS.reveal
      ? "00 / 请求"
      : frame < BEATS.defaults
        ? "01 / 承重"
        : frame < BEATS.transfer
          ? "02 / 默认值"
          : frame < BEATS.verdict
            ? "03 / 转移"
            : frame < BEATS.flip
              ? "04 / 验收"
              : frame < BEATS.lockup
                ? "05 / 交还"
                : "06 / 定版";
  const inverse = frame >= BEATS.insight;

  return (
    <AbsoluteFill style={{pointerEvents: "none", zIndex: 40}}>
      <div
        style={{
          alignItems: "center",
          color: inverse ? "rgba(20,20,17,.64)" : "rgba(242,232,212,.58)",
          display: "flex",
          fontFamily:
            '"Muse Sans", "Noto Sans SC", "PingFang SC", sans-serif',
          fontSize: 21,
          fontWeight: 650,
          justifyContent: "space-between",
          left: 72,
          letterSpacing: 3.2,
          position: "absolute",
          right: 72,
          top: 78,
        }}
      >
        <span style={{display: "flex", gap: 16}}>
          <span style={{color: inverse ? "#9E3A2D" : "#DFB36A"}}>默认值</span>
          <span>DEFAULT VALUES</span>
        </span>
        <span>{section}</span>
      </div>
      <div
        style={{
          background: inverse
            ? "rgba(20,20,17,.1)"
            : "rgba(242,232,212,.12)",
          height: 1,
          left: 72,
          position: "absolute",
          right: 72,
          top: 130,
        }}
      />
      <div
        style={{
          background: inverse
            ? "rgba(20,20,17,.12)"
            : "rgba(242,232,212,.12)",
          bottom: 60,
          height: 2,
          left: 72,
          position: "absolute",
          width: 936,
        }}
      >
        <div
          style={{
            background: inverse ? "#9E3A2D" : "#DFB36A",
            boxShadow: inverse ? "none" : "0 0 18px rgba(223,179,106,.48)",
            height: 2,
            width: `${progress * 100}%`,
          }}
        />
      </div>
      <div
        style={{
          bottom: 80,
          color: inverse
            ? "rgba(20,20,17,.46)"
            : "rgba(242,232,212,.42)",
          fontFamily:
            '"Muse Sans", "Noto Sans SC", "PingFang SC", sans-serif',
          fontSize: 17,
          fontWeight: 600,
          left: 72,
          letterSpacing: 2.4,
          position: "absolute",
        }}
      >
        EP.001 · 视觉样片 0.3 · 无配音
      </div>
      <div
        style={{
          bottom: 80,
          color: inverse
            ? "rgba(20,20,17,.46)"
            : "rgba(242,232,212,.42)",
          fontFamily:
            '"Muse Sans", "Noto Sans SC", "PingFang SC", sans-serif',
          fontSize: 17,
          fontWeight: 600,
          position: "absolute",
          right: 72,
          letterSpacing: 2.4,
        }}
      >
        {String(Math.floor(frame / 30)).padStart(2, "0")}s / 52s
      </div>
    </AbsoluteFill>
  );
};
