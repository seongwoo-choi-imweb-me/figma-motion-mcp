// Motion template registry (server side).
//
// Figma exposes NO API to create/publish native animation styles (apply-only),
// so reusable motion lives here as code. A template(params) -> { duration, tracks }.
// Each track is { field, track } in the exact shape Plugin API expects:
//   field: { type: "PROPERTY", name: <KeyframePropertyFieldName> }
//   track: { baseValue: KeyframeValue, keyframes: [{ timelinePosition, value }] }
//
// Valid PROPERTY names (verified against @figma/plugin-typings@1.130.0,
// type KeyframePropertyFieldName):
//   TRANSLATION_X | TRANSLATION_Y | TRANSLATION_XY | ROTATION
//   SCALE_X | SCALE_Y | SCALE_XY | OPACITY | WIDTH | HEIGHT
//   CORNER_RADIUS | STROKE_WEIGHT | STACK_SPACING | STACK_PADDING_(LEFT|TOP|RIGHT|BOTTOM)
//   STACK_COUNTER_SPACING | GRID_ROW_GAP | GRID_COLUMN_GAP
//   RECTANGLE_*_CORNER_RADIUS | BORDER_(TOP|BOTTOM|LEFT|RIGHT)_WEIGHT
//   PATH_TRIM_START | PATH_TRIM_END
// NOTE: there is no bare "SCALE" — use SCALE_XY.

const f = (v) => ({ type: "FLOAT", value: v });
const k = (t, v) => ({ timelinePosition: t, value: f(v) });
const prop = (name) => ({ type: "PROPERTY", name });

// SCALE_XY requires a VECTOR keyframe value ({ x, y }), NOT a FLOAT — the
// Plugin API rejects a bare scalar with "baseValue for SCALE_XY must be a
// VECTOR keyframe value". Use these helpers for any SCALE_XY track.
const vec = (x, y = x) => ({ type: "VECTOR", value: { x, y } });
const kv = (t, x, y = x) => ({ timelinePosition: t, value: vec(x, y) });

/** @typedef {{ field: any, track: { baseValue: any, keyframes: any[] } }} TrackOp */
/** @typedef {(params?: Record<string, number>) => { duration: number, tracks: TrackOp[] }} TemplateFn */

/** @type {Record<string, TemplateFn>} */
export const TEMPLATES = {
  fadeIn: ({ duration = 0.3 } = {}) => ({
    duration,
    tracks: [
      { field: prop("OPACITY"), track: { baseValue: f(0), keyframes: [k(0, 0), k(duration, 1)] } },
    ],
  }),

  fadeOut: ({ duration = 0.3 } = {}) => ({
    duration,
    tracks: [
      { field: prop("OPACITY"), track: { baseValue: f(1), keyframes: [k(0, 1), k(duration, 0)] } },
    ],
  }),

  fadeInUp: ({ duration = 0.4, distance = 24 } = {}) => ({
    duration,
    tracks: [
      { field: prop("OPACITY"), track: { baseValue: f(0), keyframes: [k(0, 0), k(duration, 1)] } },
      { field: prop("TRANSLATION_Y"), track: { baseValue: f(distance), keyframes: [k(0, distance), k(duration, 0)] } },
    ],
  }),

  fadeInDown: ({ duration = 0.4, distance = 24 } = {}) => ({
    duration,
    tracks: [
      { field: prop("OPACITY"), track: { baseValue: f(0), keyframes: [k(0, 0), k(duration, 1)] } },
      { field: prop("TRANSLATION_Y"), track: { baseValue: f(-distance), keyframes: [k(0, -distance), k(duration, 0)] } },
    ],
  }),

  slideInLeft: ({ duration = 0.5, distance = 120 } = {}) => ({
    duration,
    tracks: [
      { field: prop("TRANSLATION_X"), track: { baseValue: f(-distance), keyframes: [k(0, -distance), k(duration, 0)] } },
    ],
  }),

  slideInRight: ({ duration = 0.5, distance = 120 } = {}) => ({
    duration,
    tracks: [
      { field: prop("TRANSLATION_X"), track: { baseValue: f(distance), keyframes: [k(0, distance), k(duration, 0)] } },
    ],
  }),

  // SCALE_XY (NOT "SCALE") — corrected vs original spec draft. Uses VECTOR values.
  pop: ({ duration = 0.35 } = {}) => ({
    duration,
    tracks: [
      { field: prop("SCALE_XY"), track: { baseValue: vec(0.8), keyframes: [kv(0, 0.8), kv(duration * 0.6, 1.05), kv(duration, 1)] } },
    ],
  }),

  scaleIn: ({ duration = 0.3, from = 0.9 } = {}) => ({
    duration,
    tracks: [
      { field: prop("OPACITY"), track: { baseValue: f(0), keyframes: [k(0, 0), k(duration, 1)] } },
      { field: prop("SCALE_XY"), track: { baseValue: vec(from), keyframes: [kv(0, from), kv(duration, 1)] } },
    ],
  }),

  // Toss-style button press feedback. Center-anchored scale dip + hold + release.
  // Curve measured from a TDS button capture at 60fps: floor 0.96, down ~66ms
  // (ease-out via 0.975 midpoint), hold while pressed, release ~84ms, no overshoot.
  // Figma Motion (Beta) cannot animate fill color, so the press darken is omitted.
  // Tunables: depth (scale floor), hold (seconds held at the floor).
  press: ({ depth = 0.96, hold = 0.15 } = {}) => {
    const down = 0.066;
    const up = 0.084;
    const tFloor = down;
    const tHoldEnd = down + hold;
    const duration = down + hold + up;
    const downMid = 1 - (1 - depth) * 0.625; // 0.975 when depth = 0.96
    const upMid = 1 - (1 - depth) * 0.5; // 0.98 when depth = 0.96
    return {
      duration,
      tracks: [
        {
          field: prop("SCALE_XY"),
          track: {
            baseValue: vec(1),
            keyframes: [
              kv(0, 1),
              kv(down * 0.5, downMid),
              kv(tFloor, depth),
              kv(tHoldEnd, depth),
              kv(tHoldEnd + up * 0.4, upMid),
              kv(duration, 1),
            ],
          },
        },
      ],
    };
  },

  spin: ({ duration = 0.8, turns = 1 } = {}) => ({
    duration,
    tracks: [
      { field: prop("ROTATION"), track: { baseValue: f(0), keyframes: [k(0, 0), k(duration, 360 * turns)] } },
    ],
  }),
};

/** Param hints surfaced through list_motion_templates so the agent knows what's tunable. */
export const TEMPLATE_PARAMS = {
  fadeIn: { duration: 0.3 },
  fadeOut: { duration: 0.3 },
  fadeInUp: { duration: 0.4, distance: 24 },
  fadeInDown: { duration: 0.4, distance: 24 },
  slideInLeft: { duration: 0.5, distance: 120 },
  slideInRight: { duration: 0.5, distance: 120 },
  pop: { duration: 0.35 },
  scaleIn: { duration: 0.3, from: 0.9 },
  press: { depth: 0.96, hold: 0.15 },
  spin: { duration: 0.8, turns: 1 },
};

/** Resolve a template name + params into { duration, tracks }. Throws on unknown name. */
export function resolveTemplate(name, params) {
  const fn = TEMPLATES[name];
  if (!fn) {
    throw new Error(
      `Unknown template "${name}". Available: ${Object.keys(TEMPLATES).join(", ")}`,
    );
  }
  return fn(params || {});
}
