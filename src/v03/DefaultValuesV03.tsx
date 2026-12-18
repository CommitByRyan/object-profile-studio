import React, {type CSSProperties, type ReactNode} from "react";
import {
  AbsoluteFill,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {useMuseFonts} from "../useMuseFonts";
import {Atmosphere, EditorialChrome} from "./Atmosphere";
import {
  BEATS,
  DEFAULTS,
  DEFAULT_STRIDE,
  clamp,
  mix,
  mixPose,
  pulse,
  segment,
  smooth,
  type DefaultItem,
  type ObjectPose,
} from "./story";

const SANS = '"Muse Sans", "Noto Sans SC", "PingFang SC", sans-serif';
const SERIF = '"Muse Serif", "Noto Serif SC", "STSong", serif';
const GOLD = "#DFB36A";
const GOLD_BRIGHT = "#F0CC91";
const CREAM = "#F2E8D6";
const INK = "#121310";
const RED = "#D45543";
const RED_BRIGHT = "#FF7764";

const CARD_W = 760;
const CARD_H = 330;
const DEVICE_W = 780;
const DEVICE_H = 480;

const fadeWindow = (frame: number, start: number, end: number, fade = 12) =>
  clamp((frame - start) / fade) * clamp((end - frame) / fade);

const Reveal: React.FC<{
  readonly progress: number;
  readonly children: ReactNode;
  readonly style?: CSSProperties;
}> = ({progress, children, style}) => (
  <div style={{overflow: "hidden", paddingBottom: 8, ...style}}>
    <div
      style={{
        opacity: clamp(progress * 1.6),
        transform: `translateY(${(1 - smooth(progress)) * 112}%)`,
      }}
    >
      {children}
    </div>
  </div>
);

type SlabProps = {
  readonly front: ReactNode;
  readonly back: ReactNode;
  readonly pose: ObjectPose;
  readonly extraRotY?: number;
  readonly width: number;
  readonly height: number;
  readonly thickness: number;
  readonly shadow?: string;
  readonly activeGlow?: number;
  readonly blur?: number;
};

const Slab3D: React.FC<SlabProps> = ({
  front,
  back,
  pose,
  extraRotY = 0,
  width,
  height,
  thickness,
  shadow = "rgba(0,0,0,.55)",
  activeGlow = 0,
  blur = 0,
}) => {
  const sideStyle: CSSProperties = {
    background:
      "linear-gradient(180deg, rgba(222,177,103,.5), rgba(44,38,27,.92) 22%, #0B0D0B 100%)",
    boxShadow: "inset 0 0 0 1px rgba(234,196,134,.16)",
    position: "absolute",
  };

  return (
    <div
      style={{
        filter: blur > 0 ? `blur(${blur}px)` : undefined,
        left: pose.x,
        opacity: pose.opacity,
        position: "absolute",
        top: pose.y,
      }}
    >
      <div
        style={{
          background: shadow,
          borderRadius: "24%",
          filter: "blur(38px)",
          height: height * 0.86,
          left: -width / 2,
          position: "absolute",
          top: -height * 0.42 + 44,
          transform: `scale(${pose.scale})`,
          width: width * 0.92,
        }}
      />
      <div
        style={{
          height,
          left: -width / 2,
          position: "absolute",
          top: -height / 2,
          transform: `translate3d(0,0,${pose.z}px) scale(${pose.scale})`,
          transformStyle: "preserve-3d",
          width,
        }}
      >
        <div
          style={{
            inset: 0,
            position: "absolute",
            transform: `rotateX(${pose.rx}deg) rotateY(${
              pose.ry + extraRotY
            }deg) rotateZ(${pose.rz}deg)`,
            transformStyle: "preserve-3d",
          }}
        >
          <div
            style={{
              backfaceVisibility: "hidden",
              boxShadow: activeGlow
                ? `0 0 ${44 * activeGlow}px rgba(223,179,106,${0.28 * activeGlow})`
                : undefined,
              height,
              left: 0,
              overflow: "hidden",
              position: "absolute",
              top: 0,
              transform: "translateZ(0px)",
              width,
            }}
          >
            {front}
          </div>
          <div
            style={{
              backfaceVisibility: "hidden",
              height,
              left: 0,
              overflow: "hidden",
              position: "absolute",
              top: 0,
              transform: `translateZ(-${thickness}px) rotateY(180deg)`,
              width,
            }}
          >
            {back}
          </div>
          <div
            style={{
              ...sideStyle,
              height: thickness,
              left: 0,
              top: height,
              transform: "rotateX(-90deg)",
              transformOrigin: "top center",
              width,
            }}
          />
          <div
            style={{
              ...sideStyle,
              height: thickness,
              left: 0,
              top: 0,
              transform: "rotateX(-90deg)",
              transformOrigin: "top center",
              width,
            }}
          />
          <div
            style={{
              ...sideStyle,
              height,
              left: width,
              top: 0,
              transform: "rotateY(90deg)",
              transformOrigin: "top left",
              width: thickness,
            }}
          />
          <div
            style={{
              ...sideStyle,
              height,
              left: 0,
              top: 0,
              transform: "rotateY(90deg)",
              transformOrigin: "top left",
              width: thickness,
            }}
          />
        </div>
      </div>
    </div>
  );
};

const hotspotStyle = (
  active: boolean,
  controlled: boolean,
  frame: number,
): CSSProperties => {
  const breathe = 0.5 + Math.sin(frame / 6.5) * 0.5;
  if (active) {
    return {
      borderColor: controlled ? "rgba(177,89,49,.8)" : "rgba(227,166,71,.9)",
      boxShadow: `0 0 0 3px ${
        controlled ? "rgba(189,99,56,.15)" : "rgba(227,166,71,.16)"
      }, 0 0 ${28 + breathe * 12}px ${
        controlled ? "rgba(189,99,56,.28)" : "rgba(227,166,71,.32)"
      }`,
    };
  }
  return {
    borderColor: controlled
      ? "rgba(154,77,47,.28)"
      : "rgba(21,22,18,.16)",
    boxShadow: "none",
  };
};

const DeviceFront: React.FC<{
  readonly frame: number;
  readonly activeIndex: number;
  readonly controlled: boolean;
}> = ({frame, activeIndex, controlled}) => {
  const isActive = (index: number) => activeIndex === index;
  const chapterFrame = Math.max(0, frame - BEATS.defaults);
  const savePulse =
    isActive(2) && !controlled
      ? 0.9 + Math.sin((chapterFrame - DEFAULT_STRIDE * 2) / 4) * 0.1
      : 1;
  const ruleSweep =
    isActive(3) && !controlled
      ? Math.max(0, Math.sin((chapterFrame - DEFAULT_STRIDE * 3) / 7) * 0.5 + 0.5)
      : 0;
  const roleLabel = controlled ? "角色可换" : "子女代管";
  const storageLabel = controlled ? "数据可带" : "仅存本机";
  const doneLabel = controlled ? "保存后可验" : "保存完成";
  const ruleLabel = controlled ? "规则可改" : "自动分类";

  return (
    <div
      style={{
        background:
          "linear-gradient(145deg, #F7F0E3 0%, #EFE4D1 56%, #E5D8C3 100%)",
        border: "1px solid rgba(255,255,255,.62)",
        boxSizing: "border-box",
        color: INK,
        fontFamily: SANS,
        height: "100%",
        overflow: "hidden",
        padding: "34px 38px 32px",
        position: "relative",
        width: "100%",
      }}
    >
      <div
        style={{
          background: controlled
            ? "radial-gradient(circle at 80% 0%, rgba(205,129,69,.22), transparent 38%)"
            : "radial-gradient(circle at 88% 2%, rgba(235,186,99,.2), transparent 36%)",
          inset: 0,
          position: "absolute",
        }}
      />
      <div style={{position: "relative", zIndex: 1}}>
        <div
          style={{
            alignItems: "center",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <div style={{alignItems: "center", display: "flex", gap: 15}}>
            <div
              style={{
                alignItems: "center",
                background: INK,
                borderRadius: 12,
                color: GOLD_BRIGHT,
                display: "flex",
                fontSize: 24,
                fontWeight: 850,
                height: 46,
                justifyContent: "center",
                width: 46,
              }}
            >
              家
            </div>
            <div>
              <div style={{fontSize: 35, fontWeight: 850, letterSpacing: 1.2}}>
                家用账本
              </div>
              <div
                style={{
                  color: "rgba(18,19,16,.45)",
                  fontSize: 17,
                  fontWeight: 650,
                  letterSpacing: 1.3,
                  marginTop: 3,
                }}
              >
                {controlled ? "可设置的极简界面" : "概念界面 · 非真实数据"}
              </div>
            </div>
          </div>
          <div
            style={{
              ...hotspotStyle(isActive(0), controlled, frame),
              alignItems: "center",
              background: controlled ? "#E9CAA8" : "#E6D8BF",
              border: "2px solid",
              borderRadius: 99,
              display: "flex",
              fontSize: 22,
              fontWeight: 800,
              gap: 10,
              padding: "11px 17px",
            }}
          >
            <span
              style={{
                background: controlled ? RED : GOLD,
                borderRadius: "50%",
                height: 14,
                width: 14,
              }}
            />
            {roleLabel}
          </div>
        </div>

        <div style={{display: "flex", gap: 18, marginTop: 25}}>
          <div
            style={{
              background: INK,
              borderRadius: 22,
              boxShadow: "0 18px 40px rgba(18,19,16,.2)",
              color: CREAM,
              flex: 1,
              height: 208,
              overflow: "hidden",
              padding: "26px 28px",
              position: "relative",
            }}
          >
            <div
              style={{
                color: "rgba(242,232,214,.56)",
                fontSize: 19,
                fontWeight: 650,
                letterSpacing: 2,
              }}
            >
              本月支出
            </div>
            <div
              style={{
                alignItems: "baseline",
                display: "flex",
                fontFamily: SERIF,
                marginTop: 12,
              }}
            >
              <span style={{fontSize: 42, fontWeight: 700}}>¥</span>
              <span
                style={{
                  fontSize: 88,
                  fontWeight: 850,
                  letterSpacing: -3,
                  lineHeight: 1,
                  marginLeft: 9,
                }}
              >
                1,280
              </span>
            </div>
            <div
              style={{
                alignItems: "flex-end",
                bottom: 25,
                display: "flex",
                gap: 8,
                left: 28,
                position: "absolute",
              }}
            >
              {[34, 54, 40, 73, 58, 88, 66].map((height, index) => (
                <div
                  key={index}
                  style={{
                    background:
                      index === 5
                        ? GOLD_BRIGHT
                        : "rgba(242,232,214,.2)",
                    borderRadius: 3,
                    height: height * 0.52,
                    width: 17,
                  }}
                />
              ))}
            </div>
            <div
              style={{
                background:
                  "radial-gradient(circle, rgba(223,179,106,.18), transparent 68%)",
                height: 210,
                position: "absolute",
                right: -45,
                top: -35,
                width: 210,
              }}
            />
          </div>
          <div style={{display: "flex", flexDirection: "column", gap: 14, width: 228}}>
            <div
              style={{
                background: "#E7D8BE",
                border: "2px solid rgba(18,19,16,.12)",
                borderRadius: 18,
                fontSize: 25,
                fontWeight: 820,
                padding: "21px 0",
                textAlign: "center",
              }}
            >
              ＋ 记一笔
            </div>
            <div
              style={{
                ...hotspotStyle(isActive(2), controlled, frame),
                background: controlled ? "#A94937" : INK,
                border: "2px solid",
                borderRadius: 18,
                color: controlled ? "#FFF7E9" : GOLD_BRIGHT,
                fontSize: 26,
                fontWeight: 850,
                padding: "23px 0",
                scale: savePulse,
                textAlign: "center",
              }}
            >
              {doneLabel}
            </div>
            <div
              style={{
                alignItems: "center",
                color: "rgba(18,19,16,.54)",
                display: "flex",
                fontFamily: SERIF,
                fontSize: 20,
                fontWeight: 650,
                gap: 12,
                justifyContent: "center",
                paddingTop: 2,
              }}
            >
              <span>家庭共享</span>
              <span style={{color: GOLD}}>●</span>
              <span>2 人</span>
            </div>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gap: 12,
            gridTemplateColumns: "1fr 1fr 1fr",
            marginTop: 20,
          }}
        >
          {[
            ["菜市场", "− 32.00", "#D0A85E"],
            ["公交", "− 2.00", "#7AA08F"],
            ["水电", "− 128.00", "#AA7A71"],
          ].map(([label, value, color], index) => (
            <div
              key={label}
              style={{
                alignItems: "center",
                background: "rgba(255,255,255,.38)",
                border: "1px solid rgba(18,19,16,.09)",
                borderRadius: 15,
                display: "flex",
                height: 80,
                justifyContent: "space-between",
                padding: "0 16px",
              }}
            >
              <div style={{alignItems: "center", display: "flex", gap: 10}}>
                <span
                  style={{
                    background: color,
                    borderRadius: "50%",
                    height: 13,
                    width: 13,
                  }}
                />
                <span style={{fontSize: 21, fontWeight: 760}}>{label}</span>
              </div>
              <span
                style={{
                  fontFamily: SERIF,
                  fontSize: 23,
                  fontWeight: 700,
                }}
              >
                {value}
              </span>
            </div>
          ))}
        </div>

        <div
          style={{
            alignItems: "center",
            display: "flex",
            justifyContent: "space-between",
            marginTop: 15,
          }}
        >
          <div
            style={{
              ...hotspotStyle(isActive(3), controlled, frame),
              background: controlled
                ? `rgba(224,172,96,${0.2 + ruleSweep * 0.2})`
                : "rgba(18,19,16,.06)",
              border: "1.5px solid",
              borderRadius: 99,
              fontSize: 19,
              fontWeight: 760,
              padding: "9px 16px",
            }}
          >
            分类 · {ruleLabel}
          </div>
          <div
            style={{
              ...hotspotStyle(isActive(1), controlled, frame),
              background: "rgba(255,255,255,.42)",
              border: "1.5px solid",
              borderRadius: 99,
              fontSize: 19,
              fontWeight: 760,
              padding: "9px 16px",
            }}
          >
            数据 · {storageLabel}
          </div>
        </div>
      </div>
    </div>
  );
};

const DeviceBack: React.FC<{readonly frame: number}> = ({frame}) => {
  const scan = (frame - 1160) * 3.2;
  const rows = [
    ["谁成为管理员？", "角色默认未经确认"],
    ["数据能否带走？", "迁移出口未经确认"],
    ["保存后能否核对？", "纠错与回退未经确认"],
    ["规则能否修改？", "自动判断未经确认"],
  ] as const;
  return (
    <div
      style={{
        background:
          "linear-gradient(145deg, #191C17 0%, #0C0E0C 52%, #1A1210 100%)",
        border: "1px solid rgba(221,92,70,.46)",
        boxSizing: "border-box",
        color: CREAM,
        fontFamily: SANS,
        height: "100%",
        overflow: "hidden",
        padding: "34px 40px",
        position: "relative",
        width: "100%",
      }}
    >
      <div
        style={{
          background:
            "radial-gradient(circle at 78% 10%, rgba(212,85,67,.22), transparent 42%)",
          inset: 0,
          position: "absolute",
        }}
      />
      <div style={{position: "relative", zIndex: 1}}>
        <div
          style={{
            alignItems: "center",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <div>
            <div
              style={{
                color: RED_BRIGHT,
                fontSize: 20,
                fontWeight: 750,
                letterSpacing: 3,
              }}
            >
              产品背面的验收单
            </div>
            <div
              style={{
                fontFamily: SERIF,
                fontSize: 50,
                fontWeight: 800,
                marginTop: 10,
              }}
            >
              它没有问过你的四件事
            </div>
          </div>
          <div
            style={{
              border: "1px solid rgba(221,92,70,.52)",
              borderRadius: 12,
              color: RED_BRIGHT,
              fontSize: 22,
              fontWeight: 780,
              padding: "12px 16px",
            }}
          >
            未确认 × 4
          </div>
        </div>

        <div style={{marginTop: 24}}>
          {rows.map(([label, detail], index) => (
            <div
              key={label}
              style={{
                alignItems: "center",
                borderBottom: "1px solid rgba(242,232,214,.1)",
                display: "flex",
                gap: 18,
                height: 71,
              }}
            >
              <div
                style={{
                  border: "2px solid rgba(255,119,100,.78)",
                  borderRadius: 5,
                  height: 27,
                  position: "relative",
                  width: 27,
                }}
              >
                <div
                  style={{
                    background: RED_BRIGHT,
                    height: 2,
                    left: 4,
                    position: "absolute",
                    top: 11,
                    transform: "rotate(-42deg)",
                    width: 19,
                  }}
                />
                <div
                  style={{
                    background: RED_BRIGHT,
                    height: 2,
                    left: 4,
                    position: "absolute",
                    top: 11,
                    transform: "rotate(42deg)",
                    width: 19,
                  }}
                />
              </div>
              <span
                style={{
                  color: "rgba(242,232,214,.38)",
                  fontSize: 20,
                  fontWeight: 700,
                  width: 42,
                }}
              >
                0{index + 1}
              </span>
              <span style={{flex: 1, fontSize: 26, fontWeight: 760}}>
                {label}
              </span>
              <span
                style={{
                  color: "rgba(255,119,100,.72)",
                  fontSize: 19,
                  fontWeight: 650,
                }}
              >
                {detail}
              </span>
            </div>
          ))}
        </div>

        <div
          style={{
            alignItems: "center",
            bottom: 30,
            display: "flex",
            justifyContent: "space-between",
            left: 40,
            position: "absolute",
            right: 40,
          }}
        >
          <span
            style={{
              color: "rgba(242,232,214,.42)",
              fontSize: 20,
              fontWeight: 650,
              letterSpacing: 2.4,
            }}
          >
            COMPLETE ≠ CONSENT
          </span>
          <span style={{color: RED_BRIGHT, fontSize: 24, fontWeight: 850}}>
            四个默认值，仍未被选择
          </span>
        </div>
      </div>
      <div
        style={{
          background:
            "linear-gradient(180deg, transparent, rgba(255,119,100,.22), transparent)",
          height: 2,
          left: 0,
          position: "absolute",
          right: 0,
          top: `${((scan % 520) + 520) % 520}px`,
        }}
      />
    </div>
  );
};

const DeviceSlab: React.FC<{
  readonly frame: number;
  readonly pose: ObjectPose;
  readonly activeIndex: number;
  readonly controlled: boolean;
  readonly extraRotY: number;
}> = ({frame, pose, activeIndex, controlled, extraRotY}) => (
  <Slab3D
    activeGlow={activeIndex >= 0 ? 0.72 : controlled ? 0.5 : 0.18}
    back={<DeviceBack frame={frame} />}
    extraRotY={extraRotY}
    front={
      <DeviceFront
        activeIndex={activeIndex}
        controlled={controlled}
        frame={frame}
      />
    }
    height={DEVICE_H}
    pose={pose}
    shadow="rgba(0,0,0,.62)"
    thickness={28}
    width={DEVICE_W}
  />
);

const CardFront: React.FC<{
  readonly item: DefaultItem;
  readonly frame: number;
  readonly active: boolean;
  readonly burden: number;
  readonly unconfirmed: number;
}> = ({item, frame, active, burden, unconfirmed}) => {
  const base: CSSProperties = {
    background:
      "linear-gradient(145deg, #1B1E18 0%, #0D100D 62%, #151210 100%)",
    border: active
      ? "1px solid rgba(240,204,145,.68)"
      : "1px solid rgba(223,179,106,.24)",
    boxSizing: "border-box",
    color: CREAM,
    fontFamily: SANS,
    height: "100%",
    overflow: "hidden",
    padding: "31px 38px",
    position: "relative",
    width: "100%",
  };
  const glow =
    active ? 0.68 + Math.sin(frame / 7) * 0.12 : unconfirmed > 0.5 ? 0.7 : 0.22;
  const accent = unconfirmed > 0.5 ? RED_BRIGHT : GOLD_BRIGHT;

  return (
    <div style={base}>
      <div
        style={{
          background: `radial-gradient(circle at 84% 18%, ${
            unconfirmed > 0.5
              ? "rgba(212,85,67,.22)"
              : "rgba(223,179,106,.16)"
          }, transparent 43%)`,
          inset: 0,
          opacity: glow,
          position: "absolute",
        }}
      />
      <div
        style={{
          color: "rgba(242,232,214,.035)",
          fontFamily: SERIF,
          fontSize: 265,
          fontWeight: 900,
          lineHeight: 1,
          position: "absolute",
          right: 5,
          top: -32,
        }}
      >
        {item.code}
      </div>
      <div style={{position: "relative", zIndex: 1}}>
        <div
          style={{
            alignItems: "center",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <div style={{alignItems: "center", display: "flex", gap: 14}}>
            <span
              style={{
                color: accent,
                fontFamily: SERIF,
                fontSize: 36,
                fontWeight: 800,
              }}
            >
              {item.code}
            </span>
            <span
              style={{
                background: "rgba(242,232,214,.16)",
                height: 20,
                width: 1,
              }}
            />
            <span
              style={{
                fontSize: 22,
                fontWeight: 760,
                letterSpacing: 4,
              }}
            >
              {item.role} / {item.roleEn}
            </span>
          </div>
          <span
            style={{
              border: `1px solid ${
                unconfirmed > 0.5
                  ? "rgba(255,119,100,.56)"
                  : "rgba(223,179,106,.42)"
              }`,
              borderRadius: 99,
              color: accent,
              fontSize: 18,
              fontWeight: 760,
              letterSpacing: 1.8,
              padding: "8px 14px",
            }}
          >
            {unconfirmed > 0.5 ? "未确认" : "系统默认"}
          </span>
        </div>

        <div style={{height: 186, marginTop: 19, position: "relative"}}>
          <div
            style={{
              opacity: 1 - burden,
              position: "absolute",
              width: "100%",
            }}
          >
            <div
              style={{
                fontFamily: SERIF,
                fontSize: 74,
                fontWeight: 820,
                letterSpacing: 1,
                lineHeight: 1.12,
              }}
            >
              {item.value}
            </div>
            <div
              style={{
                alignItems: "center",
                color: unconfirmed > 0.5 ? RED_BRIGHT : "rgba(242,232,214,.62)",
                display: "flex",
                fontSize: 29,
                fontWeight: 650,
                gap: 13,
                marginTop: 15,
              }}
            >
              <span
                style={{
                  background: unconfirmed > 0.5 ? RED_BRIGHT : GOLD,
                  borderRadius: "50%",
                  height: 11,
                  width: 11,
                }}
              />
              {unconfirmed > 0.5 ? "这项同意，并不存在" : item.consequence}
            </div>
          </div>
          <div
            style={{
              opacity: burden,
              position: "absolute",
              width: "100%",
            }}
          >
            <div
              style={{
                color: RED_BRIGHT,
                fontSize: 20,
                fontWeight: 760,
                letterSpacing: 2.5,
              }}
            >
              转嫁给人的工作
            </div>
            <div
              style={{
                fontFamily: SERIF,
                fontSize: 74,
                fontWeight: 820,
                letterSpacing: 1,
                lineHeight: 1.16,
                marginTop: 9,
              }}
            >
              {item.burden}
            </div>
            <div
              style={{
                color: "rgba(242,232,214,.58)",
                fontSize: 28,
                fontWeight: 620,
                marginTop: 10,
              }}
            >
              {item.burdenDetail}
            </div>
          </div>
        </div>
      </div>
      <div
        style={{
          background: `linear-gradient(90deg, ${accent}, transparent)`,
          bottom: 0,
          height: 3,
          left: 0,
          opacity: active ? 0.85 : 0.28,
          position: "absolute",
          width: "100%",
        }}
      />
    </div>
  );
};

const CardBack: React.FC<{
  readonly item: DefaultItem;
  readonly frame: number;
  readonly flipStart: number;
}> = ({item, frame, flipStart}) => {
  const local = clamp((frame - flipStart) / 42);
  const knob = segment(local * 42, 16, 34);
  return (
    <div
      style={{
        background:
          "linear-gradient(145deg, #F8F1E4 0%, #EEE2CE 58%, #E7D8BF 100%)",
        border: "1px solid rgba(255,255,255,.68)",
        boxSizing: "border-box",
        color: INK,
        fontFamily: SANS,
        height: "100%",
        overflow: "hidden",
        padding: "31px 38px",
        position: "relative",
        width: "100%",
      }}
    >
      <div
        style={{
          background:
            "radial-gradient(circle at 86% 10%, rgba(213,146,83,.26), transparent 42%)",
          inset: 0,
          position: "absolute",
        }}
      />
      <div
        style={{
          color: "rgba(18,19,16,.045)",
          fontFamily: SERIF,
          fontSize: 265,
          fontWeight: 900,
          lineHeight: 1,
          position: "absolute",
          right: 5,
          top: -32,
        }}
      >
        {item.code}
      </div>
      <div style={{position: "relative", zIndex: 1}}>
        <div
          style={{
            alignItems: "center",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <div style={{alignItems: "center", display: "flex", gap: 14}}>
            <span
              style={{
                color: "#A34B38",
                fontFamily: SERIF,
                fontSize: 36,
                fontWeight: 820,
              }}
            >
              {item.code}
            </span>
            <span
              style={{
                background: "rgba(18,19,16,.18)",
                height: 20,
                width: 1,
              }}
            />
            <span
              style={{
                fontSize: 22,
                fontWeight: 780,
                letterSpacing: 3.4,
              }}
            >
              {item.role} / 由你决定
            </span>
          </div>
          <span
            style={{
              alignItems: "center",
              background: "rgba(18,19,16,.08)",
              border: "1px solid rgba(18,19,16,.16)",
              borderRadius: 99,
              display: "flex",
              gap: 9,
              padding: "8px 14px",
            }}
          >
            <span
              style={{
                background: "#A34B38",
                borderRadius: "50%",
                height: 10,
                width: 10,
              }}
            />
            <span style={{fontSize: 18, fontWeight: 780, letterSpacing: 1.5}}>
              可设置
            </span>
          </span>
        </div>

        <div style={{marginTop: 24}}>
          <div
            style={{
              fontFamily: SERIF,
              fontSize: 70,
              fontWeight: 840,
              letterSpacing: 1,
              lineHeight: 1.1,
            }}
          >
            {item.control}
          </div>
          <div
            style={{
              color: "rgba(18,19,16,.62)",
              fontSize: 29,
              fontWeight: 650,
              marginTop: 14,
            }}
          >
            {item.controlDetail}
          </div>
        </div>

        <div
          style={{
            alignItems: "center",
            bottom: 0,
            display: "flex",
            gap: 17,
            position: "absolute",
          }}
        >
          <div
            style={{
              background: "rgba(18,19,16,.12)",
              borderRadius: 99,
              height: 36,
              position: "relative",
              width: 80,
            }}
          >
            <div
              style={{
                alignItems: "center",
                background: "#A34B38",
                borderRadius: "50%",
                color: "#FFF8EA",
                display: "flex",
                fontSize: 17,
                fontWeight: 900,
                height: 30,
                justifyContent: "center",
                left: mix(3, 47, knob),
                position: "absolute",
                top: 3,
                width: 30,
              }}
            >
              ✓
            </div>
          </div>
          <span
            style={{
              color: "rgba(18,19,16,.56)",
              fontSize: 22,
              fontWeight: 720,
              letterSpacing: 1.5,
            }}
          >
            选择权，回到用户手里
          </span>
        </div>
      </div>
    </div>
  );
};

const DefaultCard: React.FC<{
  readonly item: DefaultItem;
  readonly frame: number;
  readonly pose: ObjectPose;
  readonly active: boolean;
  readonly burden: number;
  readonly unconfirmed: number;
  readonly flipAngle: number;
  readonly flipStart: number;
}> = ({
  item,
  frame,
  pose,
  active,
  burden,
  unconfirmed,
  flipAngle,
  flipStart,
}) => (
  <Slab3D
    activeGlow={active ? 1 : unconfirmed > 0.5 ? 0.5 : 0}
    back={<CardBack flipStart={flipStart} frame={frame} item={item} />}
    blur={active || pose.opacity > 0.72 ? 0 : 1.1}
    extraRotY={flipAngle}
    front={
      <CardFront
        active={active}
        burden={burden}
        frame={frame}
        item={item}
        unconfirmed={unconfirmed}
      />
    }
    height={CARD_H}
    pose={pose}
    shadow="rgba(0,0,0,.58)"
    thickness={18}
    width={CARD_W}
  />
);

const gridPose = (
  index: number,
  scale = 0.58,
  opacity = 1,
  z = 0,
): ObjectPose => ({
  x: index % 2 === 0 ? 294 : 786,
  y: index < 2 ? 1092 : 1338,
  z,
  scale,
  rx: 10,
  ry: index % 2 === 0 ? -7 : 7,
  rz: index < 2 ? -1.2 : 1.2,
  opacity,
});

const focusPose = (index: number, active: number): ObjectPose => {
  const delta = index - active;
  if (delta === 0) {
    return {
      x: 540,
      y: 1210,
      z: 135,
      scale: 1,
      rx: 12,
      ry: -4,
      rz: -1.4,
      opacity: 1,
    };
  }
  return {
    x: 540 + delta * 430,
    y: 1165 + Math.abs(delta) * 18,
    z: -145 - Math.abs(delta) * 68,
    scale: 0.76 - Math.abs(delta) * 0.075,
    rx: 23,
    ry: delta < 0 ? 19 : -19,
    rz: delta < 0 ? -4 : 4,
    opacity: 0.28,
  };
};

type ScaleLayout = {
  readonly tilt: number;
  readonly leftX: number;
  readonly rightX: number;
  readonly leftY: number;
  readonly rightY: number;
  readonly leftPanY: number;
  readonly rightPanY: number;
};

const getScaleLayout = (frame: number, fps: number): ScaleLayout => {
  const settle = spring({
    frame: Math.max(0, frame - (BEATS.transfer + 24)),
    fps,
    config: {damping: 13, mass: 0.95, stiffness: 68},
  });
  const tilt = -1.5 + settle * 14.5;
  const radians = (tilt * Math.PI) / 180;
  const half = 350;
  const pivotY = 700;
  const leftX = 540 - half * Math.cos(radians);
  const rightX = 540 + half * Math.cos(radians);
  const leftY = pivotY - half * Math.sin(radians);
  const rightY = pivotY + half * Math.sin(radians);
  return {
    tilt,
    leftX,
    rightX,
    leftY,
    rightY,
    leftPanY: leftY + 190,
    rightPanY: rightY + 190,
  };
};

const ScaleMechanism: React.FC<{
  readonly frame: number;
  readonly layout: ScaleLayout;
}> = ({frame, layout}) => {
  const opacity =
    segment(frame, BEATS.transfer - 8, BEATS.transfer + 20) *
    (1 - segment(frame, BEATS.verdict - 25, BEATS.verdict + 4));
  if (opacity <= 0.001) {
    return null;
  }
  const pivotX = 540;
  const pivotY = 640;
  const labelIn = segment(frame, BEATS.transfer + 115, BEATS.transfer + 145);
  const leftScale = mix(
    0.38,
    0.58,
    segment(frame, BEATS.transfer + 70, BEATS.transfer + 150),
  );
  const deviceOpacity = 1 - segment(frame, BEATS.transfer + 8, BEATS.transfer + 46);
  return (
    <div
      style={{
        inset: 0,
        opacity,
        position: "absolute",
        zIndex: 2,
      }}
    >
      <svg
        height="1920"
        style={{left: 0, overflow: "visible", position: "absolute", top: 0}}
        viewBox="0 0 1080 1920"
        width="1080"
      >
        <defs>
          <linearGradient id="beam" x1="0" x2="1">
            <stop offset="0%" stopColor="#6D5734" />
            <stop offset="42%" stopColor="#E6C387" />
            <stop offset="65%" stopColor="#8D6D3B" />
            <stop offset="100%" stopColor="#D65B49" />
          </linearGradient>
          <radialGradient id="panLeft">
            <stop offset="0%" stopColor="rgba(244,227,192,.2)" />
            <stop offset="100%" stopColor="rgba(223,179,106,.02)" />
          </radialGradient>
          <radialGradient id="panRight">
            <stop offset="0%" stopColor="rgba(213,87,68,.22)" />
            <stop offset="100%" stopColor="rgba(213,87,68,.02)" />
          </radialGradient>
          <filter id="beamGlow">
            <feGaussianBlur result="blur" stdDeviation="7" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <path
          d={`M 540 ${pivotY + 5} L 468 ${pivotY + 158} L 612 ${
            pivotY + 158
          } Z`}
          fill="rgba(8,10,8,.8)"
          stroke="rgba(223,179,106,.26)"
          strokeWidth="2"
        />
        <line
          filter="url(#beamGlow)"
          stroke="url(#beam)"
          strokeLinecap="round"
          strokeWidth="11"
          x1={layout.leftX}
          x2={layout.rightX}
          y1={layout.leftY}
          y2={layout.rightY}
        />
        <circle
          cx={pivotX}
          cy={pivotY}
          fill="#11140F"
          r="18"
          stroke={GOLD}
          strokeWidth="4"
        />
        <circle cx={pivotX} cy={pivotY} fill={GOLD_BRIGHT} r="5" />
        {[
          [layout.leftX, layout.leftY, layout.leftPanY],
          [layout.rightX, layout.rightY, layout.rightPanY],
        ].map(([x, y, panY], index) => (
          <g key={index}>
            <line
              stroke={
                index === 0
                  ? "rgba(223,179,106,.48)"
                  : "rgba(213,87,68,.54)"
              }
              strokeWidth="2"
              x1={x}
              x2={x}
              y1={y}
              y2={panY}
            />
            <ellipse
              cx={x}
              cy={panY}
              fill={index === 0 ? "url(#panLeft)" : "url(#panRight)"}
              rx="154"
              ry="36"
              stroke={
                index === 0
                  ? "rgba(223,179,106,.7)"
                  : "rgba(213,87,68,.72)"
              }
              strokeWidth="2.5"
            />
            <ellipse
              cx={x}
              cy={panY + 6}
              fill="none"
              opacity={0.38}
              rx="126"
              ry="26"
              stroke={index === 0 ? GOLD : RED}
              strokeWidth="1"
            />
          </g>
        ))}
        <foreignObject
          height={600}
          style={{pointerEvents: "none"}}
          width={440}
          x={layout.leftX - 220}
          y={layout.leftY - 56}
        >
          <div
            style={{
              alignItems: "center",
              display: "flex",
              height: "100%",
              justifyContent: "center",
              margin: 0,
              padding: 0,
            }}
          >
            <div
              style={{
                background:
                  "linear-gradient(145deg, #F8F0DF 0%, #EDE1CB 58%, #E4D5BE 100%)",
                border: "1px solid rgba(223,179,106,.42)",
                borderRadius: 26,
                boxShadow: "0 34px 60px rgba(0,0,0,.5)",
                height: 282,
                transform: `scale(${leftScale})`,
                transformOrigin: "center center",
                width: 458,
              }}
            >
              <div
                style={{
                  color: "#5D5344",
                  display: "flex",
                  fontFamily: SANS,
                  fontSize: 15,
                  fontWeight: 760,
                  justifyContent: "space-between",
                  letterSpacing: 2.6,
                  padding: "24px 26px 10px",
                }}
              >
                <span>家用账本</span>
                <span>极简界面</span>
              </div>
              <div
                style={{
                  color: "#141411",
                  fontFamily: SERIF,
                  fontSize: 64,
                  fontWeight: 830,
                  letterSpacing: 1,
                  marginTop: 12,
                  textAlign: "center",
                }}
              >
                ¥ 1,280
              </div>
              <div
                style={{
                  color: "rgba(20,20,17,.56)",
                  fontFamily: SANS,
                  fontSize: 18,
                  fontWeight: 620,
                  letterSpacing: 2,
                  marginTop: 8,
                  textAlign: "center",
                }}
              >
                本月支出 · 一切看起来都很好
              </div>
              <div
                style={{
                  background: "#171813",
                  borderRadius: 999,
                  color: "#F2E8D6",
                  fontFamily: SANS,
                  fontSize: 21,
                  fontWeight: 760,
                  letterSpacing: 2,
                  margin: "30px auto 0",
                  padding: "12px 0",
                  textAlign: "center",
                  width: 272,
                }}
              >
                保存完成
              </div>
            </div>
          </div>
        </foreignObject>
        <path
          d={`M ${layout.leftX + 30} ${
            layout.leftPanY + 40
          } C ${layout.leftX + 170} ${layout.leftPanY + 112}, ${
            layout.rightX - 190
          } ${layout.rightPanY + 110}, ${layout.rightX - 30} ${
            layout.rightPanY + 40
          }`}
          fill="none"
          stroke="rgba(213,87,68,.5)"
          strokeDasharray="3 13"
          strokeLinecap="round"
          strokeWidth="2"
        />
      </svg>

      <div
        style={{
          color: GOLD,
          fontFamily: SANS,
          fontSize: 24,
          fontWeight: 760,
          left: layout.leftX - 120,
          letterSpacing: 2,
          opacity: labelIn,
          position: "absolute",
          textAlign: "center",
          top: layout.leftPanY + 96,
          width: 240,
        }}
      >
        界面：更轻
      </div>
      <div
        style={{
          color: RED_BRIGHT,
          fontFamily: SANS,
          fontSize: 24,
          fontWeight: 780,
          left: layout.rightX - 120,
          letterSpacing: 2,
          opacity: labelIn,
          position: "absolute",
          textAlign: "center",
          top: layout.rightPanY + 96,
          width: 240,
        }}
      >
        人：更重
      </div>
    </div>
  );
};

const ConnectionLines: React.FC<{
  readonly frame: number;
  readonly cardPose: ObjectPose;
  readonly activeIndex: number;
}> = ({frame, cardPose, activeIndex}) => {
  const show =
    fadeWindow(frame, BEATS.reveal + 85, BEATS.defaults + 18, 18) *
    (0.32 + (activeIndex >= 0 ? 0.68 : 0));
  if (show <= 0.001) {
    return null;
  }
  const startX = 540;
  const startY = mix(880, 788, segment(frame, BEATS.defaults - 20, BEATS.defaults + 20));
  const endX = cardPose.x;
  const endY = cardPose.y - CARD_H * cardPose.scale * 0.36;
  const path = `M ${startX} ${startY} C ${startX - 90} ${
    startY + 80
  }, ${endX - 80} ${endY - 70}, ${endX} ${endY}`;
  return (
    <svg
      height="1920"
      style={{left: 0, opacity: show, position: "absolute", top: 0, zIndex: 3}}
      viewBox="0 0 1080 1920"
      width="1080"
    >
      <path
        d={path}
        fill="none"
        stroke="rgba(223,179,106,.2)"
        strokeWidth="10"
      />
      <path
        d={path}
        fill="none"
        stroke={GOLD}
        strokeDasharray="8 12"
        strokeLinecap="round"
        strokeWidth="2.3"
      />
      <circle cx={startX} cy={startY} fill={GOLD_BRIGHT} r="5" />
      <circle
        cx={endX}
        cy={endY}
        fill="#0B0D0B"
        r="8"
        stroke={GOLD_BRIGHT}
        strokeWidth="3"
      />
    </svg>
  );
};

const Stamp: React.FC<{readonly frame: number}> = ({frame}) => {
  if (frame < 1080 || frame > 1188) {
    return null;
  }
  const drop = spring({
    frame: frame - 1091,
    fps: 30,
    config: {damping: 13, mass: 0.7, stiffness: 170},
  });
  const press = pulse(frame, 1127, 1142, 5);
  const out = 1 - segment(frame, 1155, 1188);
  const y = mix(250, 1112, drop);
  const scale = mix(2.15, 1, drop) * (1 - press * 0.045);
  return (
    <div
      style={{
        left: 540,
        opacity: clamp((frame - 1086) / 10) * out,
        position: "absolute",
        top: y,
        transform: `translate(-50%,-50%) rotate(${mix(
          -31,
          -14,
          drop,
        )}deg) scale(${scale})`,
        zIndex: 18,
      }}
    >
      <div
        style={{
          alignItems: "center",
          background:
            "radial-gradient(circle at 38% 28%, rgba(247,218,165,.2), rgba(147,60,42,.16) 58%, rgba(65,24,19,.28))",
          border: "5px double #E28B6E",
          borderRadius: "50%",
          boxShadow:
            "0 0 0 4px rgba(228,110,84,.12), 0 26px 64px rgba(0,0,0,.45)",
          color: "#FFB09A",
          display: "flex",
          flexDirection: "column",
          fontFamily: SANS,
          height: 258,
          justifyContent: "center",
          position: "relative",
          width: 258,
        }}
      >
        <div
          style={{
            border: "1px solid rgba(255,176,154,.48)",
            borderRadius: "50%",
            inset: 13,
            position: "absolute",
          }}
        />
        <div
          style={{
            fontFamily: SERIF,
            fontSize: 68,
            fontWeight: 900,
            lineHeight: 1,
          }}
        >
          100%
        </div>
        <div
          style={{
            fontSize: 34,
            fontWeight: 850,
            letterSpacing: 8,
            marginLeft: 8,
            marginTop: 6,
          }}
        >
          完成
        </div>
        <div
          style={{
            fontSize: 15,
            fontWeight: 760,
            letterSpacing: 4,
            marginTop: 7,
            opacity: 0.8,
          }}
        >
          SHIPPED · PASSED
        </div>
      </div>
    </div>
  );
};

const Shockwave: React.FC<{readonly frame: number}> = ({frame}) => {
  const t = segment(frame, 1128, 1168, (value) => value);
  if (frame < 1128 || frame > 1172) {
    return null;
  }
  return (
    <>
      {[0, 1].map((index) => {
        const local = clamp((t - index * 0.14) / (1 - index * 0.14));
        return (
          <div
            key={index}
            style={{
              border: `2px solid rgba(255,129,106,${(1 - local) * 0.68})`,
              borderRadius: "50%",
              height: 250 + local * 1000,
              left: 540 - (250 + local * 1000) / 2,
              opacity: 1 - local,
              position: "absolute",
              top: 610 - (250 + local * 1000) / 2,
              width: 250 + local * 1000,
              zIndex: 9,
            }}
          />
        );
      })}
    </>
  );
};

const StoryCopy: React.FC<{
  readonly frame: number;
  readonly activeChapter: number;
}> = ({frame, activeChapter}) => {
  const introOut = 1 - segment(frame, 132, 165);
  const introLine1 = segment(frame, 14, 46);
  const introLine2 = segment(frame, 38, 76);
  const introLine3 = segment(frame, 64, 100);
  const introSlide = segment(frame, 122, 165);
  const revealOne = fadeWindow(frame, BEATS.reveal + 4, BEATS.reveal + 102, 16);
  const revealTwo = fadeWindow(frame, BEATS.reveal + 110, BEATS.defaults - 4, 16);
  const settleIn = fadeWindow(frame, 762, BEATS.transfer - 2, 12);
  const transferOne = fadeWindow(frame, BEATS.transfer + 6, BEATS.transfer + 108, 16);
  const transferTwo = fadeWindow(frame, BEATS.transfer + 115, BEATS.verdict - 2, 16);
  const verdictOne = fadeWindow(frame, BEATS.verdict + 4, 1124, 14);
  const verdictTwo = fadeWindow(frame, 1185, BEATS.flip - 2, 16);
  const flipCopy = fadeWindow(frame, BEATS.flip + 4, BEATS.insight - 6, 14);
  const chapter = DEFAULTS[activeChapter];
  const chapterCaptionIn = fadeWindow(
    frame,
    BEATS.defaults + activeChapter * DEFAULT_STRIDE + 12,
    BEATS.defaults + (activeChapter + 1) * DEFAULT_STRIDE - 5,
    12,
  );
  const captions = [
    "谁站在系统外面，谁就成了被系统安排的人。",
    "没有出口的数据，不叫安全，叫留下。",
    "保存是动作结束，不是责任结束。",
    "自动判断不是中立，它只是把偏好藏起来。",
  ] as const;

  return (
    <AbsoluteFill style={{pointerEvents: "none", zIndex: 30}}>
      {frame < 165 ? (
        <div
          style={{
            left: 86,
            opacity: introOut,
            position: "absolute",
            top: 268,
            transform: `translateY(${-introSlide * 80}px) scale(${
              1 - introSlide * 0.06
            })`,
            width: 908,
          }}
        >
          <div
            style={{
              color: GOLD,
              fontFamily: SANS,
              fontSize: 23,
              fontWeight: 740,
              letterSpacing: 5,
              marginBottom: 36,
              opacity: introLine1,
            }}
          >
            一句被省略的需求
          </div>
          <Reveal progress={introLine1}>
            <div
              style={{
                color: CREAM,
                fontFamily: SANS,
                fontSize: 65,
                fontWeight: 710,
                letterSpacing: 1.5,
              }}
            >
              给爸妈做一个
            </div>
          </Reveal>
          <Reveal progress={introLine2} style={{marginTop: 12}}>
            <div
              style={{
                color: CREAM,
                fontFamily: SERIF,
                fontSize: 128,
                fontWeight: 840,
                letterSpacing: 2,
                lineHeight: 1.2,
                position: "relative",
              }}
            >
              <span
                style={{
                  background: `linear-gradient(transparent 67%, rgba(223,179,106,${
                    0.44 * introLine2
                  }) 67%)`,
                  padding: "0 6px",
                }}
              >
                越简单越好
              </span>
            </div>
          </Reveal>
          <Reveal progress={introLine3} style={{marginTop: 5}}>
            <div
              style={{
                color: CREAM,
                fontFamily: SANS,
                fontSize: 65,
                fontWeight: 710,
                letterSpacing: 1.5,
              }}
            >
              的记账工具。
            </div>
          </Reveal>
          <div
            style={{
              background: `linear-gradient(90deg, ${GOLD}, transparent)`,
              height: 2,
              marginTop: 46,
              opacity: introLine3,
              width: `${introLine3 * 100}%`,
            }}
          />
        </div>
      ) : null}

      {revealOne > 0 ? (
        <div
          style={{
            left: 82,
            opacity: revealOne,
            position: "absolute",
            top: 196,
            transform: `translateY(${(1 - revealOne) * 18}px)`,
            width: 916,
          }}
        >
          <div
            style={{
              color: GOLD,
              fontFamily: SANS,
              fontSize: 22,
              fontWeight: 760,
              letterSpacing: 4.5,
              marginBottom: 22,
            }}
          >
            01 / 极简的表面
          </div>
          <div
            style={{
              color: CREAM,
              fontFamily: SERIF,
              fontSize: 73,
              fontWeight: 800,
              letterSpacing: 1.2,
              lineHeight: 1.34,
            }}
          >
            界面越轻，
            <br />
            替它承重的东西，
            <span style={{color: GOLD_BRIGHT}}>越看不见。</span>
          </div>
        </div>
      ) : null}

      {revealTwo > 0 ? (
        <div
          style={{
            left: 82,
            opacity: revealTwo,
            position: "absolute",
            top: 214,
            transform: `translateY(${(1 - revealTwo) * 20}px)`,
            width: 916,
          }}
        >
          <div
            style={{
              color: GOLD,
              fontFamily: SANS,
              fontSize: 22,
              fontWeight: 760,
              letterSpacing: 4.5,
              marginBottom: 22,
            }}
          >
            02 / 没有出现在界面上的决定
          </div>
          <div
            style={{
              color: CREAM,
              fontFamily: SERIF,
              fontSize: 74,
              fontWeight: 800,
              letterSpacing: 1.2,
              lineHeight: 1.34,
            }}
          >
            四个没被问过的决定，
            <br />
            正压在<span style={{color: GOLD_BRIGHT}}>下面。</span>
          </div>
        </div>
      ) : null}

      {frame >= BEATS.defaults && frame < 762 ? (
        <>
          <div
            style={{
              left: 82,
              opacity: segment(frame, BEATS.defaults, BEATS.defaults + 20),
              position: "absolute",
              top: 190,
              width: 916,
            }}
          >
            <div
              style={{
                alignItems: "center",
                color: GOLD,
                display: "flex",
                fontFamily: SANS,
                fontSize: 21,
                fontWeight: 760,
                justifyContent: "space-between",
                letterSpacing: 3.4,
              }}
            >
              <span>拆开默认值</span>
              <span>
                {String(activeChapter + 1).padStart(2, "0")} / 04
              </span>
            </div>
            <div
              style={{
                alignItems: "baseline",
                display: "flex",
                gap: 22,
                marginTop: 12,
              }}
            >
              <span
                style={{
                  color: CREAM,
                  fontFamily: SERIF,
                  fontSize: 103,
                  fontWeight: 840,
                  lineHeight: 1,
                }}
              >
                {chapter.role}
              </span>
              <span
                style={{
                  color: "rgba(242,232,214,.44)",
                  fontFamily: SANS,
                  fontSize: 22,
                  fontWeight: 700,
                  letterSpacing: 4,
                }}
              >
                {chapter.roleEn}
              </span>
            </div>
          </div>
          <div
            style={{
              bottom: 126,
              color: "rgba(242,232,214,.7)",
              fontFamily: SERIF,
              fontSize: 36,
              fontWeight: 620,
              left: 82,
              letterSpacing: 0.6,
              opacity: chapterCaptionIn,
              position: "absolute",
              textAlign: "center",
              transform: `translateY(${(1 - chapterCaptionIn) * 18}px)`,
              width: 916,
            }}
          >
            {captions[activeChapter]}
          </div>
        </>
      ) : null}

      {settleIn > 0 ? (
        <div
          style={{
            left: 82,
            opacity: settleIn,
            position: "absolute",
            top: 196,
            transform: `translateY(${(1 - settleIn) * 18}px)`,
            width: 916,
          }}
        >
          <div
            style={{
              color: RED_BRIGHT,
              fontFamily: SANS,
              fontSize: 23,
              fontWeight: 780,
              letterSpacing: 4,
            }}
          >
            最隐蔽的地方
          </div>
          <div
            style={{
              color: CREAM,
              fontFamily: SERIF,
              fontSize: 72,
              fontWeight: 810,
              letterSpacing: 1,
              lineHeight: 1.32,
              marginTop: 16,
            }}
          >
            它们都不报错。
            <br />
            因为它们已被<span style={{color: GOLD_BRIGHT}}>默认勾选。</span>
          </div>
        </div>
      ) : null}

      {transferOne > 0 ? (
        <div
          style={{
            left: 82,
            opacity: transferOne,
            position: "absolute",
            top: 180,
            transform: `translateY(${(1 - transferOne) * 18}px)`,
            width: 916,
          }}
        >
          <div
            style={{
              color: GOLD,
              fontFamily: SANS,
              fontSize: 22,
              fontWeight: 760,
              letterSpacing: 4,
              marginBottom: 18,
            }}
          >
            复杂度守恒
          </div>
          <div
            style={{
              color: CREAM,
              fontFamily: SERIF,
              fontSize: 62,
              fontWeight: 780,
              letterSpacing: 1,
              lineHeight: 1.36,
            }}
          >
            所谓简单，不是把复杂度删掉。
          </div>
        </div>
      ) : null}

      {transferTwo > 0 ? (
        <div
          style={{
            left: 82,
            opacity: transferTwo,
            position: "absolute",
            top: 176,
            transform: `translateY(${(1 - transferTwo) * 18}px)`,
            width: 916,
          }}
        >
          <div
            style={{
              color: RED_BRIGHT,
              fontFamily: SANS,
              fontSize: 22,
              fontWeight: 780,
              letterSpacing: 4,
              marginBottom: 15,
            }}
          >
            它只是换了一个人承担
          </div>
          <div
            style={{
              color: CREAM,
              fontFamily: SERIF,
              fontSize: 71,
              fontWeight: 820,
              letterSpacing: 1,
              lineHeight: 1.34,
            }}
          >
            界面的轻，
            <br />
            是从<span style={{color: RED_BRIGHT}}>人的负担</span>里省出来的。
          </div>
        </div>
      ) : null}

      {verdictOne > 0 ? (
        <div
          style={{
            left: 82,
            opacity: verdictOne,
            position: "absolute",
            top: 180,
            transform: `translateY(${(1 - verdictOne) * 16}px)`,
            width: 916,
          }}
        >
          <div
            style={{
              color: GOLD,
              fontFamily: SANS,
              fontSize: 22,
              fontWeight: 760,
              letterSpacing: 4,
              marginBottom: 15,
            }}
          >
            交卷时刻
          </div>
          <div
            style={{
              color: CREAM,
              fontFamily: SERIF,
              fontSize: 74,
              fontWeight: 820,
              letterSpacing: 1,
              lineHeight: 1.3,
            }}
          >
            它看起来，
            <br />
            已经完成了。
          </div>
        </div>
      ) : null}

      {verdictTwo > 0 ? (
        <div
          style={{
            left: 82,
            opacity: verdictTwo,
            position: "absolute",
            top: 166,
            transform: `translateY(${(1 - verdictTwo) * 16}px)`,
            width: 916,
          }}
        >
          <div
            style={{
              color: RED_BRIGHT,
              fontFamily: SANS,
              fontSize: 22,
              fontWeight: 780,
              letterSpacing: 4,
              marginBottom: 15,
            }}
          >
            完整 ≠ 同意
          </div>
          <div
            style={{
              color: CREAM,
              fontFamily: SERIF,
              fontSize: 59,
              fontWeight: 800,
              letterSpacing: 0.6,
              lineHeight: 1.43,
            }}
          >
            完整，只说明它能交卷。
            <br />
            不说明，问题经过了<span style={{color: RED_BRIGHT}}>你的同意。</span>
          </div>
        </div>
      ) : null}

      {flipCopy > 0 ? (
        <div
          style={{
            left: 82,
            opacity: flipCopy,
            position: "absolute",
            top: 188,
            transform: `translateY(${(1 - flipCopy) * 16}px)`,
            width: 916,
          }}
        >
          <div
            style={{
              color: GOLD,
              fontFamily: SANS,
              fontSize: 22,
              fontWeight: 760,
              letterSpacing: 4,
              marginBottom: 14,
            }}
          >
            把默认值翻出来
          </div>
          <div
            style={{
              color: CREAM,
              fontFamily: SERIF,
              fontSize: 74,
              fontWeight: 820,
              letterSpacing: 1,
              lineHeight: 1.3,
            }}
          >
            把这些默认值，
            <span style={{color: GOLD_BRIGHT}}>翻出来。</span>
          </div>
          <div
            style={{
              color: "rgba(242,232,214,.56)",
              fontFamily: SANS,
              fontSize: 25,
              fontWeight: 700,
              letterSpacing: 4,
              marginTop: 19,
            }}
          >
            可见　·　可改　·　可撤回
          </div>
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

const InsightPanel: React.FC<{readonly frame: number}> = ({frame}) => {
  const reveal = segment(frame, BEATS.insight - 8, BEATS.insight + 18);
  if (reveal <= 0) {
    return null;
  }
  const insightOut = 1 - segment(frame, BEATS.lockup - 8, BEATS.lockup + 6);
  const lockupIn = segment(frame, BEATS.lockup + 2, BEATS.lockup + 22);
  const line1 = segment(frame, BEATS.insight + 10, BEATS.insight + 32);
  const line2 = segment(frame, BEATS.insight + 23, BEATS.insight + 47);
  const line3 = segment(frame, BEATS.insight + 39, BEATS.insight + 67);
  const rule = segment(frame, BEATS.insight + 54, BEATS.insight + 88);
  return (
    <div
      style={{
        background:
          "radial-gradient(ellipse at 84% 12%, rgba(222,175,102,.24), transparent 38%), linear-gradient(155deg, #F7F0E3 0%, #EEE4D2 55%, #E7DCC9 100%)",
        clipPath: `inset(${(1 - reveal) * 100}% 0 0 0)`,
        inset: 0,
        overflow: "hidden",
        position: "absolute",
        zIndex: 50,
      }}
    >
      <div
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.72' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.28'/%3E%3C/svg%3E\")`,
          inset: 0,
          mixBlendMode: "multiply",
          opacity: 0.42,
          position: "absolute",
        }}
      />
      <div
        style={{
          border: "1px solid rgba(34,31,24,.1)",
          borderRadius: "50%",
          height: 1040,
          left: 500,
          position: "absolute",
          top: 350,
          transform: `rotate(${frame / 9}deg)`,
          width: 1040,
        }}
      />
      <div
        style={{
          border: "1px solid rgba(163,75,56,.18)",
          borderRadius: "50%",
          height: 730,
          left: 650,
          position: "absolute",
          top: 500,
          width: 730,
        }}
      />
      <div
        style={{
          background: `linear-gradient(90deg, #A34B38, rgba(163,75,56,0))`,
          height: 4,
          left: 84,
          position: "absolute",
          top: 1038,
          transformOrigin: "left center",
          scale: `${rule} 1`,
          width: 650,
        }}
      />
      <div
        style={{
          alignItems: "center",
          color: "rgba(22,22,18,.62)",
          display: "flex",
          fontFamily: SANS,
          fontSize: 22,
          fontWeight: 720,
          justifyContent: "space-between",
          left: 78,
          letterSpacing: 2.5,
          opacity: lockupIn > 0.2 ? 0 : 1,
          position: "absolute",
          right: 78,
          top: 78,
        }}
      >
        <span>默认值 / DEFAULT VALUES</span>
        <span>EP.001</span>
      </div>

      {insightOut > 0 ? (
        <div
          style={{
            left: 84,
            opacity: insightOut,
            position: "absolute",
            top: 330,
            width: 912,
          }}
        >
          <div
            style={{
              color: "#9D4937",
              fontFamily: SANS,
              fontSize: 23,
              fontWeight: 780,
              letterSpacing: 5,
              marginBottom: 30,
            }}
          >
            真正该留下的东西
          </div>
          <Reveal progress={line1}>
            <div
              style={{
                color: INK,
                fontFamily: SERIF,
                fontSize: 80,
                fontWeight: 810,
                letterSpacing: 1,
                lineHeight: 1.35,
              }}
            >
              真正的简单，
            </div>
          </Reveal>
          <Reveal progress={line2}>
            <div
              style={{
                color: INK,
                fontFamily: SERIF,
                fontSize: 82,
                fontWeight: 820,
                letterSpacing: 1,
                lineHeight: 1.35,
              }}
            >
              不是替人删掉问题，
            </div>
          </Reveal>
          <Reveal progress={line3}>
            <div
              style={{
                color: INK,
                fontFamily: SERIF,
                fontSize: 88,
                fontWeight: 850,
                letterSpacing: 1,
                lineHeight: 1.35,
              }}
            >
              是把<span style={{color: "#A34B38"}}>选择</span>留在人手里。
            </div>
          </Reveal>
          <div
            style={{
              alignItems: "center",
              color: "rgba(22,22,18,.58)",
              display: "flex",
              fontFamily: SANS,
              fontSize: 25,
              fontWeight: 710,
              gap: 26,
              letterSpacing: 3.2,
              marginTop: 68,
              opacity: segment(frame, BEATS.insight + 70, BEATS.insight + 96),
            }}
          >
            <span>可见</span>
            <span style={{color: GOLD}}>→</span>
            <span>可改</span>
            <span style={{color: GOLD}}>→</span>
            <span>可撤回</span>
          </div>
        </div>
      ) : null}

      {lockupIn > 0 ? (
        <div
          style={{
            left: 84,
            opacity: lockupIn,
            position: "absolute",
            top: 440,
            transform: `translateY(${(1 - lockupIn) * 24}px)`,
            width: 912,
          }}
        >
          <div
            style={{
              color: "#9D4937",
              fontFamily: SANS,
              fontSize: 23,
              fontWeight: 780,
              letterSpacing: 5,
              marginBottom: 34,
            }}
          >
            验收顺序
          </div>
          <div
            style={{
              color: INK,
              fontFamily: SERIF,
              fontSize: 92,
              fontWeight: 850,
              letterSpacing: 1,
              lineHeight: 1.38,
            }}
          >
            先验收<span style={{color: "#A34B38"}}>默认值</span>，
            <br />
            再验收成品。
          </div>
          <div
            style={{
              background: "rgba(22,22,18,.12)",
              height: 1,
              marginTop: 74,
              width: 100,
            }}
          />
          <div
            style={{
              alignItems: "center",
              color: "rgba(22,22,18,.7)",
              display: "flex",
              fontFamily: SANS,
              fontSize: 31,
              fontWeight: 790,
              gap: 16,
              letterSpacing: 1.8,
              marginTop: 31,
            }}
          >
            <span style={{color: "#A34B38"}}>默认值</span>
            <span>DEFAULT VALUES</span>
            <span>·</span>
            <span>EP.001</span>
          </div>
        </div>
      ) : null}

      <div
        style={{
          alignItems: "center",
          bottom: 92,
          color: "rgba(22,22,18,.46)",
          display: "flex",
          fontFamily: SANS,
          fontSize: 18,
          fontWeight: 650,
          justifyContent: "space-between",
          left: 84,
          letterSpacing: 2,
          position: "absolute",
          right: 84,
        }}
      >
        <span>概念动画 · 非真实产品实测</span>
        <span>无配音样片 0.3</span>
      </div>
    </div>
  );
};

export const DefaultValuesV03: React.FC = () => {
  useMuseFonts();
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const layout = getScaleLayout(frame, fps);

  const rawDefaultFrame = Math.max(0, frame - BEATS.defaults);
  const chapterFloat = Math.min(3, rawDefaultFrame / DEFAULT_STRIDE);
  const activeChapter = Math.floor(chapterFloat);
  const withinChapter = rawDefaultFrame - activeChapter * DEFAULT_STRIDE;
  const nextBlend =
    activeChapter < 3 && withinChapter > 76
      ? smooth((withinChapter - 76) / 20)
      : 0;
  const defaultEnd = BEATS.defaults + DEFAULTS.length * DEFAULT_STRIDE;
  const gridPoses = DEFAULTS.map((_, index) => gridPose(index));
  const visibleGridPoses = DEFAULTS.map((_, index) => gridPose(index, 0.565));
  const topPose: ObjectPose = {
    x: 540,
    y: 754,
    z: 0,
    scale: 1,
    rx: 57,
    ry: -12,
    rz: -24,
    opacity: 1,
  };
  const secondPose: ObjectPose = {
    x: 540,
    y: 620,
    z: 0,
    scale: 0.72,
    rx: 56,
    ry: -10,
    rz: -22,
    opacity: 1,
  };
  const verdictPose: ObjectPose = {
    x: 540,
    y: 790,
    z: 20,
    scale: 0.91,
    rx: 55,
    ry: -10,
    rz: -21,
    opacity: 1,
  };
  const hiddenPose: ObjectPose = {
    x: 540,
    y: 1420,
    z: -320,
    scale: 0.56,
    rx: 28,
    ry: -12,
    rz: -3,
    opacity: 0,
  };

  let devicePose = hiddenPose;
  if (frame >= 145) {
    const enter = spring({
      frame: frame - 150,
      fps,
      config: {damping: 18, mass: 0.9, stiffness: 78},
    });
    if (frame < BEATS.reveal) {
      devicePose = {
        ...topPose,
        opacity: clamp((frame - 145) / 20),
        scale: mix(0.12, 1, enter),
        rz: mix(-3, -24, enter),
        ry: mix(0, -12, enter),
      };
    } else if (frame < BEATS.defaults) {
      devicePose = mixPose(
        mixPose(topPose, secondPose, segment(frame, 332, 390)),
        secondPose,
        segment(frame, 390, BEATS.defaults),
      );
    } else if (frame < BEATS.transfer) {
      devicePose = secondPose;
    } else if (frame < BEATS.verdict) {
      const leftPose: ObjectPose = {
        x: layout.leftX,
        y: layout.leftPanY - 78,
        z: 30,
        scale: 0.38,
        rx: 55,
        ry: -18,
        rz: -25,
        opacity: 1,
      };
      const inTransfer = mixPose(
        secondPose,
        leftPose,
        segment(frame, BEATS.transfer, BEATS.transfer + 46),
      );
      devicePose = mixPose(
        inTransfer,
        verdictPose,
        segment(frame, BEATS.verdict - 28, BEATS.verdict + 2),
      );
      devicePose = {
        ...devicePose,
        opacity:
          (1 - segment(frame, BEATS.transfer + 8, BEATS.transfer + 46)) *
          segment(frame, BEATS.verdict - 28, BEATS.verdict - 6),
      };
    } else if (frame < BEATS.flip) {
      const out = segment(frame, 1158, 1206);
      const back = segment(frame, 1240, 1288);
      devicePose = {
        ...verdictPose,
        y: verdictPose.y - out * 14,
        scale: verdictPose.scale + out * 0.03 - back * 0.03,
        rx: mix(verdictPose.rx, 43, out),
        ry: mix(verdictPose.ry, 170, out) - back * 180,
        rz: mix(verdictPose.rz, 12, out) - back * 34,
        opacity: 1,
      };
    } else if (frame < BEATS.insight) {
      devicePose = mixPose(
        verdictPose,
        secondPose,
        segment(frame, BEATS.flip, BEATS.flip + 36),
      );
    } else {
      devicePose = hiddenPose;
    }
  }

  const cardPoses = DEFAULTS.map((_, index): ObjectPose => {
    if (frame < BEATS.defaults || frame >= BEATS.insight) {
      return hiddenPose;
    }
    if (frame < defaultEnd) {
      const poseA = focusPose(index, activeChapter);
      const poseB = focusPose(index, Math.min(3, activeChapter + 1));
      const blended = mixPose(poseA, poseB, nextBlend);
      const enter = segment(frame, BEATS.defaults + index * 8, BEATS.defaults + 34 + index * 8);
      return {
        ...blended,
        opacity: blended.opacity * enter,
      };
    }
    if (frame < BEATS.transfer) {
      const start = focusPose(index, 3);
      const t = segment(frame, defaultEnd, BEATS.transfer);
      const pose = mixPose(start, gridPoses[index], t);
      return {...pose, opacity: Math.max(pose.opacity, t * 0.96)};
    }
    if (frame < BEATS.verdict) {
      const target: ObjectPose = {
        x: layout.rightX,
        y: layout.rightPanY - 150 + index * 96,
        z: 60 - index * 5,
        scale: 0.4,
        rx: 16,
        ry: -20,
        rz: 0,
        opacity: 1,
      };
      const t = segment(
        frame,
        BEATS.transfer + 10 + index * 7,
        BEATS.transfer + 82 + index * 7,
      );
      const pose = mixPose(gridPoses[index], target, t);
      return {
        ...pose,
        opacity: 1 - segment(frame, BEATS.verdict - 18, BEATS.verdict) * 0.85,
      };
    }
    if (frame < BEATS.flip) {
      const movedIn = segment(
        frame,
        BEATS.verdict,
        BEATS.verdict + 44 + index * 3,
      );
      const smallGrid = gridPose(index, 0.34, 0.22, -80);
      const pose = mixPose(
        {
          x: layout.rightX,
          y: layout.rightPanY - 150 + index * 96,
          z: 60,
          scale: 0.4,
          rx: 16,
          ry: -20,
          rz: 0,
          opacity: 0.15,
        },
        smallGrid,
        movedIn,
      );
      return pose;
    }
    if (frame < BEATS.insight) {
      const enter = segment(frame, BEATS.flip - 6, BEATS.flip + 24);
      const small = gridPose(index, 0.34, 0.22, -80);
      const pose = mixPose(small, visibleGridPoses[index], enter);
      return {...pose, opacity: mix(0.22, 1, enter)};
    }
    return hiddenPose;
  });

  const impactFrame = frame - 1129;
  const impact =
    impactFrame >= 0 && impactFrame < 19
      ? (1 - impactFrame / 19) ** 1.5
      : 0;
  const shakeX = Math.sin(impactFrame * 2.7) * 14 * impact;
  const shakeY = Math.cos(impactFrame * 3.2) * 9 * impact;
  const globalBreath = Math.sin(frame / 58) * 5;

  const activeHotspot =
    frame >= BEATS.defaults && frame < defaultEnd
      ? activeChapter
      : frame >= BEATS.defaults && frame < BEATS.transfer
        ? 3
        : -1;
  const controlled = frame >= BEATS.flip + 18;
  const unconfirmed =
    frame >= BEATS.verdict + 50 && frame < BEATS.flip ? 1 : 0;
  const burden = segment(frame, BEATS.transfer + 15, BEATS.transfer + 68);
  const flipAngles = DEFAULTS.map((_, index) =>
    frame < BEATS.flip
      ? 0
      : segment(frame, BEATS.flip + index * 7, BEATS.flip + 30 + index * 7) *
        180,
  );

  return (
    <AbsoluteFill style={{backgroundColor: "#070908", overflow: "hidden"}}>
      <Atmosphere />
      <div
        style={{
          inset: 0,
          perspective: 1550,
          perspectiveOrigin: "50% 43%",
          position: "absolute",
          transform: `translate3d(${shakeX}px, ${globalBreath + shakeY}px, 0)`,
          transformStyle: "preserve-3d",
          zIndex: 8,
        }}
      >
        <ScaleMechanism frame={frame} layout={layout} />
        <DeviceSlab
          activeIndex={activeHotspot}
          controlled={controlled}
          extraRotY={0}
          frame={frame}
          pose={devicePose}
        />
        {frame >= BEATS.defaults && frame < BEATS.transfer ? (
          <ConnectionLines
            activeIndex={activeChapter}
            cardPose={cardPoses[activeChapter]}
            frame={frame}
          />
        ) : null}
        {DEFAULTS.map((item, index) => (
          <DefaultCard
            active={
              frame >= BEATS.defaults &&
              frame < defaultEnd &&
              activeChapter === index
            }
            burden={burden}
            flipAngle={flipAngles[index]}
            flipStart={BEATS.flip + index * 7}
            frame={frame}
            item={item}
            key={item.code}
            pose={cardPoses[index]}
            unconfirmed={unconfirmed}
          />
        ))}
        <Stamp frame={frame} />
        <Shockwave frame={frame} />
      </div>
      <StoryCopy activeChapter={activeChapter} frame={frame} />
      <EditorialChrome />
      <InsightPanel frame={frame} />
    </AbsoluteFill>
  );
};
