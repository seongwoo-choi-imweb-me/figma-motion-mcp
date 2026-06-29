// WebSocket bridge: MCP server process <-> Figma plugin UI (iframe).
//
// Figma plugins can only do network I/O from the UI (iframe). So the relay is:
//   MCP server (this WS server) <-ws-> plugin ui.html <-postMessage-> plugin main thread (figma.*)
//
// IMPORTANT: stdout is reserved for MCP JSON-RPC. All logging goes to stderr.

import { WebSocketServer } from "ws";

const log = (...args) => console.error("[figma-motion-bridge]", ...args);

export class PluginBridge {
  /** @param {number} port */
  constructor(port = 3055) {
    this.port = port;
    /** @type {import("ws").WebSocket | null} single-client MVP */
    this.client = null;
    this.seq = 0;
    /** @type {Map<number, { resolve: Function, reject: Function, timer: NodeJS.Timeout }>} */
    this.pending = new Map();
    this.wss = null;
  }

  start() {
    this.wss = new WebSocketServer({ port: this.port });
    this.wss.on("listening", () => log(`WS listening on ws://localhost:${this.port}`));
    this.wss.on("error", (err) => log("WS server error:", err.message));

    this.wss.on("connection", (ws) => {
      log("plugin connected");
      // Single-client MVP: newest connection wins.
      if (this.client && this.client.readyState === 1) {
        log("replacing previous plugin connection");
      }
      this.client = ws;

      ws.on("message", (data) => {
        let msg;
        try {
          msg = JSON.parse(data.toString());
        } catch {
          log("bad message from plugin (not JSON)");
          return;
        }
        const entry = this.pending.get(msg.id);
        if (!entry) return; // stale / unknown id
        clearTimeout(entry.timer);
        this.pending.delete(msg.id);
        if (msg.ok) entry.resolve(msg.result);
        else entry.reject(new Error(msg.error || "plugin command failed"));
      });

      ws.on("close", () => {
        log("plugin disconnected");
        if (this.client === ws) this.client = null;
      });
      ws.on("error", (err) => log("plugin socket error:", err.message));
    });
  }

  isConnected() {
    return !!this.client && this.client.readyState === 1;
  }

  /**
   * Send a command to the plugin and await its response.
   * @param {string} command
   * @param {Record<string, any>} [params]
   * @param {number} [timeoutMs]
   * @returns {Promise<any>}
   */
  send(command, params = {}, timeoutMs = 15000) {
    if (!this.isConnected()) {
      return Promise.reject(
        new Error(
          "Figma plugin not connected. Open the 'Figma Motion MCP' plugin in Figma so it connects to " +
            `ws://localhost:${this.port}, then retry.`,
        ),
      );
    }
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for plugin command "${command}"`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.client.send(JSON.stringify({ id, command, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }
}
