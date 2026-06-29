#!/usr/bin/env node
// Figma Motion MCP server (stdio).
//
// Exposes tools that let Claude Code author Figma Motion via a Figma plugin bridge.
// Template resolution happens HERE (server); the plugin only receives concrete tracks.
//
// stdout = MCP JSON-RPC ONLY. Everything else -> stderr.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { PluginBridge } from "./bridge.js";
import { TEMPLATES, TEMPLATE_PARAMS, resolveTemplate } from "./templates.js";

const PORT = Number(process.env.FIGMA_MOTION_WS_PORT || 3055);

const bridge = new PluginBridge(PORT);
bridge.start();

const server = new McpServer({ name: "figma-motion", version: "0.1.0" });

const ok = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const fail = (err) => ({
  isError: true,
  content: [{ type: "text", text: String(err?.message || err) }],
});

// --- get_selection -------------------------------------------------------
server.tool(
  "get_selection",
  "List the currently selected Figma nodes (id, name, type). Use this to obtain a nodeId before authoring motion.",
  {},
  async () => {
    try {
      return ok(await bridge.send("get_selection"));
    } catch (e) {
      return fail(e);
    }
  },
);

// --- probe ---------------------------------------------------------------
server.tool(
  "probe",
  "Check that the Motion (Beta) Plugin API is exposed in the connected Figma build. Returns apiVersion, figma.motion keys, and whether motion write methods exist on the first selected node.",
  {},
  async () => {
    try {
      return ok(await bridge.send("probe"));
    } catch (e) {
      return fail(e);
    }
  },
);

// --- read_motion ---------------------------------------------------------
server.tool(
  "read_motion",
  "Read the current motion state of a node: timelines, animated property keys, manual keyframe tracks, and applied animation styles. Run this after applying to confirm results and to discover the real property field names for this build.",
  { nodeId: z.string().describe("Figma node id, e.g. '12:34'") },
  async ({ nodeId }) => {
    try {
      return ok(await bridge.send("read_motion", { nodeId }));
    } catch (e) {
      return fail(e);
    }
  },
);

// --- list_motion_templates (server local) --------------------------------
server.tool(
  "list_motion_templates",
  "List the built-in motion templates and their tunable params. These are code-defined (Figma has no API to publish native styles).",
  {},
  async () => {
    const list = Object.keys(TEMPLATES).map((name) => ({
      name,
      params: TEMPLATE_PARAMS[name] || {},
    }));
    return ok(list);
  },
);

// --- apply_motion_template -----------------------------------------------
server.tool(
  "apply_motion_template",
  "Apply a named motion template to a node. The server resolves template+params into keyframe tracks and applies them, optionally setting the timeline duration.",
  {
    nodeId: z.string(),
    template: z.string().describe("Template name from list_motion_templates"),
    params: z
      .record(z.number())
      .optional()
      .describe("Numeric overrides, e.g. { duration: 0.5, distance: 32 }"),
  },
  async ({ nodeId, template, params }) => {
    try {
      const { duration, tracks } = resolveTemplate(template, params);
      const res = await bridge.send("apply_tracks", { nodeId, tracks, duration });
      return ok({ template, duration, ...res });
    } catch (e) {
      return fail(e);
    }
  },
);

// --- apply_keyframes (raw) -----------------------------------------------
const keyframeValue = z.object({
  type: z.enum(["FLOAT", "COLOR", "TEXT_DATA", "VECTOR", "BOOL"]).default("FLOAT"),
  value: z.any(),
});
const trackOp = z.object({
  field: z.object({
    type: z.literal("PROPERTY").default("PROPERTY"),
    name: z.string().describe("e.g. TRANSLATION_X, OPACITY, SCALE_XY, ROTATION"),
  }),
  track: z.object({
    baseValue: keyframeValue.optional(),
    keyframes: z
      .array(
        z.object({
          timelinePosition: z.number().describe("seconds"),
          value: keyframeValue,
        }),
      )
      .min(1),
  }),
});

server.tool(
  "apply_keyframes",
  "Apply raw keyframe tracks to a node (lower-level than templates). Provide one or more property tracks directly.",
  {
    nodeId: z.string(),
    tracks: z.array(trackOp).min(1),
    duration: z.number().optional().describe("Optional timeline duration in seconds"),
  },
  async ({ nodeId, tracks, duration }) => {
    try {
      return ok(await bridge.send("apply_tracks", { nodeId, tracks, duration }));
    } catch (e) {
      return fail(e);
    }
  },
);

// --- set_timeline_duration -----------------------------------------------
server.tool(
  "set_timeline_duration",
  "Set the duration (seconds) of the node's containing timeline.",
  { nodeId: z.string(), duration: z.number() },
  async ({ nodeId, duration }) => {
    try {
      return ok(await bridge.send("set_timeline_duration", { nodeId, duration }));
    } catch (e) {
      return fail(e);
    }
  },
);

// --- remove_motion (delete) ----------------------------------------------
server.tool(
  "remove_motion",
  "Delete motion from a node. Provide `fields` (property names) to remove manual keyframe tracks, and/or `animationStyleIds` to remove applied animation style instances.",
  {
    nodeId: z.string(),
    fields: z
      .array(z.string())
      .optional()
      .describe("Property field names to remove, e.g. ['OPACITY','TRANSLATION_Y']"),
    animationStyleIds: z.array(z.string()).optional(),
  },
  async ({ nodeId, fields, animationStyleIds }) => {
    try {
      return ok(
        await bridge.send("remove_motion", {
          nodeId,
          fields: fields || [],
          animationStyleIds: animationStyleIds || [],
        }),
      );
    } catch (e) {
      return fail(e);
    }
  },
);

// --- list_figma_animation_styles -----------------------------------------
server.tool(
  "list_figma_animation_styles",
  "List Figma's native (Beta) animation styles available to apply: styleId, name, props.",
  {},
  async () => {
    try {
      return ok(await bridge.send("list_animation_styles"));
    } catch (e) {
      return fail(e);
    }
  },
);

// --- apply_animation_style -----------------------------------------------
server.tool(
  "apply_animation_style",
  "Apply a Figma native animation style to a node. Returns the applied instance id.",
  {
    nodeId: z.string(),
    styleId: z.string(),
    config: z
      .object({
        duration: z.number().optional(),
        timelineOffset: z.number().optional(),
        props: z.record(z.any()).optional(),
      })
      .optional(),
  },
  async ({ nodeId, styleId, config }) => {
    try {
      return ok(await bridge.send("apply_animation_style", { nodeId, styleId, config }));
    } catch (e) {
      return fail(e);
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("[figma-motion-mcp] server ready (stdio). WS bridge on port", PORT);
