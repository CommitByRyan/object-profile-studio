export const FPS = 30;

export const DURATION = 52 * FPS;

export const BEATS = {
  request: 0,
  reveal: 5.5 * FPS,
  defaults: 12.5 * FPS,
  transfer: 27 * FPS,
  verdict: 35 * FPS,
  flip: 43 * FPS,
  insight: 47 * FPS,
  lockup: 50 * FPS,
  end: 52 * FPS,
} as const;

export const DEFAULT_STRIDE = 96;

export type DefaultItem = {
  readonly index: number;
  readonly code: string;
  readonly role: string;
  readonly roleEn: string;
  readonly value: string;
  readonly consequence: string;
  readonly burden: string;
  readonly burdenDetail: string;
  readonly control: string;
  readonly controlDetail: string;
};

export const DEFAULTS: readonly DefaultItem[] = [
  {
    index: 1,
    code: "01",
    role: "角色",
    roleEn: "ROLE",
    value: "子女代管",
    consequence: "爸妈成了被照看的人",
    burden: "管理关系",
    burdenDetail: "谁拥有最高权限",
    control: "角色可换",
    controlDetail: "谁能看、能改，由你选",
  },
  {
    index: 2,
    code: "02",
    role: "存储",
    roleEn: "STORAGE",
    value: "只留本机",
    consequence: "没有迁移，也没有备份出口",
    burden: "找回数据",
    burdenDetail: "换手机、丢设备怎么办",
    control: "数据可带",
    controlDetail: "导出、备份、迁移都能选",
  },
  {
    index: 3,
    code: "03",
    role: "完成",
    roleEn: "DONE",
    value: "保存即完成",
    consequence: "核对、纠错、回退留给以后",
    burden: "反复核对",
    burdenDetail: "错了谁发现、怎么改",
    control: "完成可验",
    controlDetail: "保存之后，还能核对与回退",
  },
  {
    index: 4,
    code: "04",
    role: "规则",
    roleEn: "RULES",
    value: "自动分类",
    consequence: "谁还能改它的判断？",
    burden: "申诉修改",
    burdenDetail: "系统判错时听谁的",
    control: "规则可改",
    controlDetail: "系统怎么判断，由你决定",
  },
] as const;

export type Vec3 = readonly [number, number, number];

export type ObjectPose = {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  readonly opacity: number;
};

export const clamp = (value: number, min = 0, max = 1) =>
  Math.min(max, Math.max(min, value));

export const smooth = (value: number) => {
  const x = clamp(value);
  return x * x * (3 - 2 * x);
};

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export const mixPose = (a: ObjectPose, b: ObjectPose, t: number): ObjectPose => {
  const eased = smooth(t);
  return {
    x: mix(a.x, b.x, eased),
    y: mix(a.y, b.y, eased),
    z: mix(a.z, b.z, eased),
    scale: mix(a.scale, b.scale, eased),
    rx: mix(a.rx, b.rx, eased),
    ry: mix(a.ry, b.ry, eased),
    rz: mix(a.rz, b.rz, eased),
    opacity: mix(a.opacity, b.opacity, eased),
  };
};

export const keyedPose = (
  frame: number,
  keys: readonly (readonly [number, ObjectPose])[],
): ObjectPose => {
  if (frame <= keys[0][0]) {
    return keys[0][1];
  }
  for (let index = 1; index < keys.length; index += 1) {
    const [endFrame, endPose] = keys[index];
    const [startFrame, startPose] = keys[index - 1];
    if (frame <= endFrame) {
      return mixPose(startPose, endPose, (frame - startFrame) / (endFrame - startFrame));
    }
  }
  return keys[keys.length - 1][1];
};

export const segment = (
  frame: number,
  start: number,
  end: number,
  easing: (value: number) => number = smooth,
) => easing(clamp((frame - start) / Math.max(1, end - start)));

export const pulse = (
  frame: number,
  inAt: number,
  outAt: number,
  fade = 12,
) =>
  clamp((frame - inAt) / fade) * clamp((outAt - frame) / fade);

