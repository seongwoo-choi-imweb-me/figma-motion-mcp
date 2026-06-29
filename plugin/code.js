// Figma Motion MCP — plugin main thread.
//
// Runs in the Figma sandbox with access to `figma.*` (Plugin API).
// It cannot do network I/O — ui.html holds the WebSocket and relays commands
// to here via postMessage, then relays our responses back to the MCP server.
//
// Motion API is BETA (@figma/plugin-typings@1.130.0). Write calls are wrapped
// so a missing-API build fails with a clear message instead of a crash.

figma.showUI(__html__, { width: 320, height: 200 });

async function getNode(nodeId) {
  const node = await figma.getNodeByIdAsync(nodeId);
  if (!node) throw new Error("Node not found: " + nodeId);
  return node;
}

// Read the (single) timeline that contains this node, if any.
function firstTimeline(node) {
  const tls = node.timelines || [];
  return tls.length ? tls[0] : null;
}

async function handleCommand(command, params) {
  params = params || {};

  switch (command) {
    case "probe": {
      const sel = figma.currentPage.selection[0];
      return {
        apiVersion: figma.apiVersion,
        motion: figma.motion ? Object.keys(figma.motion) : null,
        selection: sel ? { id: sel.id, name: sel.name, type: sel.type } : null,
        applyManualKeyframeTrack: sel ? typeof sel.applyManualKeyframeTrack : "no-selection",
        applyAnimationStyle: sel ? typeof sel.applyAnimationStyle : "no-selection",
        animatedProperties: sel && sel.animations ? Object.keys(sel.animations) : [],
        timelines: sel && sel.timelines ? sel.timelines.map((t) => ({ id: t.id, duration: t.duration })) : [],
      };
    }

    case "get_selection":
      return figma.currentPage.selection.map((n) => ({ id: n.id, name: n.name, type: n.type }));

    case "read_motion": {
      const n = await getNode(params.nodeId);
      return {
        type: n.type,
        timelines: (n.timelines || []).map((t) => ({ id: t.id, duration: t.duration })),
        animatedProperties: n.animations ? Object.keys(n.animations) : [],
        manualKeyframeTracks: n.manualKeyframeTracks ? Object.keys(n.manualKeyframeTracks) : [],
        appliedAnimationStyles: (n.animationStyles || []).map((s) => ({ id: s.id, name: s.name })),
      };
    }

    case "apply_tracks": {
      const n = await getNode(params.nodeId);
      if (typeof n.applyManualKeyframeTrack !== "function") {
        throw new Error(
          "applyManualKeyframeTrack not exposed on this node — check figma.apiVersion / Motion (Beta) availability. Run `probe`.",
        );
      }
      const tracks = params.tracks || [];
      for (const op of tracks) {
        n.applyManualKeyframeTrack(op.field, op.track);
      }
      // Apply duration AFTER tracks (a timeline may only exist once motion is applied).
      let durationSet = false;
      if (typeof params.duration === "number") {
        const tl = firstTimeline(n);
        if (tl) {
          n.setTimelineDuration(tl.id, params.duration);
          durationSet = true;
        }
      }
      const tl = firstTimeline(n);
      return {
        nodeId: n.id,
        tracksApplied: tracks.length,
        durationSet,
        timeline: tl ? { id: tl.id, duration: tl.duration } : null,
      };
    }

    case "set_timeline_duration": {
      const n = await getNode(params.nodeId);
      const tl = firstTimeline(n);
      if (!tl) throw new Error("No timeline on node — apply motion first.");
      n.setTimelineDuration(tl.id, params.duration);
      return { ok: true, timeline: { id: tl.id, duration: params.duration } };
    }

    case "remove_motion": {
      const n = await getNode(params.nodeId);
      const removedFields = [];
      for (const name of params.fields || []) {
        n.removeManualKeyframeTrack({ type: "PROPERTY", name });
        removedFields.push(name);
      }
      const removedStyles = [];
      for (const id of params.animationStyleIds || []) {
        n.removeAnimationStyle(id);
        removedStyles.push(id);
      }
      return { nodeId: n.id, removedFields, removedStyles };
    }

    case "list_animation_styles": {
      if (!figma.motion || typeof figma.motion.figmaAnimationStyles !== "function") {
        throw new Error("figma.motion.figmaAnimationStyles not available. Run `probe`.");
      }
      return figma.motion
        .figmaAnimationStyles()
        .map((s) => ({ styleId: s.styleId, name: s.name, props: s.props || {} }));
    }

    case "apply_animation_style": {
      const n = await getNode(params.nodeId);
      if (typeof n.applyAnimationStyle !== "function") {
        throw new Error("applyAnimationStyle not exposed on this node. Run `probe`.");
      }
      const appliedId = n.applyAnimationStyle(params.styleId, params.config || undefined);
      return { appliedId };
    }

    default:
      throw new Error("Unknown command: " + command);
  }
}

figma.ui.onmessage = async (msg) => {
  if (!msg || msg.type !== "command") return;
  try {
    const result = await handleCommand(msg.command, msg.params);
    figma.ui.postMessage({ type: "response", id: msg.id, ok: true, result });
  } catch (err) {
    figma.ui.postMessage({ type: "response", id: msg.id, ok: false, error: String(err && err.message ? err.message : err) });
  }
};
