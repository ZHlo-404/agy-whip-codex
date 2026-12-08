import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  boardKey, boardPinFields, boardPostFields, boardReadFields,
  postBoardMessage, readBoard, upsertBoardPin,
} from "../src/board-store.mjs";

function launchOptions(args) {
  const flags = new Set(["--data-dir", "--session-id", "--agent-name", "--job-id"]);
  const values = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const [flag, value] = [args[i], args[i + 1]];
    if (!flags.has(flag) || values.has(flag) || !value?.trim()) throw new Error("Invalid launch arguments");
    values.set(flag, value);
  }
  const dataDir = values.get("--data-dir");
  const sessionId = values.get("--session-id");
  const agentName = values.get("--agent-name");
  const jobId = values.get("--job-id");
  if (!dataDir || !sessionId || !agentName) {
    throw new Error("Required: --data-dir <dir> --session-id <id> --agent-name <name> [--job-id <id>]");
  }
  boardKey(sessionId);
  return { dataDir, sessionId, agentName, jobId };
}

function reply(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

try {
  const { dataDir, sessionId, agentName, jobId } = launchOptions(process.argv.slice(2));
  const server = new McpServer({ name: "overseer-board", version: "1.4.2" });

  server.registerTool("board_read", {
    description: "Read pinned contracts and messages from your conversation's blackboard. When paging, advance since_seq using the last returned message.",
    inputSchema: z.object({
      ...boardReadFields,
      limit: z.number().int().min(1).max(30).optional(),
      include_pins: z.boolean().optional(),
    }).strict(),
  }, ({ since_seq, limit = 12, include_pins = true }) => {
    const { seq, pins, messages } = readBoard(dataDir, sessionId, { sinceSeq: since_seq, limit });
    return reply({ seq, ...(include_pins ? { pins } : {}), messages });
  });

  server.registerTool("board_post", {
    description: "Post a message to your conversation's blackboard. Use a role name as the target.",
    inputSchema: z.object(boardPostFields).strict(),
  }, (args) => {
    const { seq } = postBoardMessage(dataDir, sessionId, { ...args, from: agentName, jobId });
    return reply({ seq });
  });

  server.registerTool("board_pin", {
    description: "Pin or update a contract or decision in your conversation.",
    inputSchema: z.object(boardPinFields).strict(),
  }, (pin) => {
    const { key } = upsertBoardPin(dataDir, sessionId, { ...pin, updatedBy: agentName });
    return reply({ key });
  });

  await server.connect(new StdioServerTransport());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
