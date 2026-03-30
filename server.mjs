import { createServer } from "node:http";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "public");
const teamsFile = path.join(__dirname, "data", "teams.json");
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, "data");
const scoresFile = process.env.SCORES_FILE
  ? path.resolve(process.env.SCORES_FILE)
  : path.join(dataDir, "scores.json");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon"
};

function sendJson(response, statusCode, data) {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

function normalizeName(value) {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

async function readJson(filePath, fallback) {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch (error) {
    return fallback;
  }
}

async function saveScores(scores) {
  await writeFile(scoresFile, JSON.stringify(scores, null, 2));
}

async function ensureScoreStorage() {
  await mkdir(path.dirname(scoresFile), { recursive: true });
  try {
    await stat(scoresFile);
  } catch (error) {
    await saveScores({ players: [] });
  }
}

function sanitizeFilePath(urlPath) {
  const safePath = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, "");
  return path.join(publicDir, safePath === "/" ? "index.html" : safePath);
}

async function serveStatic(urlPath, response) {
  const filePath = sanitizeFilePath(urlPath);
  try {
    const fileStats = await stat(filePath);
    const finalPath = fileStats.isDirectory() ? path.join(filePath, "index.html") : filePath;
    const content = await readFile(finalPath);
    const extension = path.extname(finalPath);
    response.writeHead(200, { "Content-Type": MIME_TYPES[extension] || "application/octet-stream" });
    response.end(content);
  } catch (error) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }
}

async function handleSubmitScore(request, response) {
  let body = "";
  request.on("data", (chunk) => {
    body += chunk;
    if (body.length > 1_000_000) {
      request.destroy();
    }
  });

  request.on("end", async () => {
    try {
      const payload = JSON.parse(body || "{}");
      const playerName = String(payload.playerName || "").trim();
      const season = String(payload.season || "").trim();
      const roundScore = Number(payload.roundScore || 0);

      if (!playerName || !season || Number.isNaN(roundScore)) {
        sendJson(response, 400, { error: "Missing required score fields." });
        return;
      }

      const scores = await readJson(scoresFile, { players: [] });
      const normalizedName = normalizeName(playerName);
      const existingPlayer = scores.players.find(
        (player) => normalizeName(player.name) === normalizedName
      );

      if (!existingPlayer && scores.players.length >= 6) {
        sendJson(response, 409, { error: "Scoreboard is full. Maximum 6 players allowed." });
        return;
      }

      const timestamp = new Date().toISOString();
      const playerRecord = existingPlayer || {
        name: playerName,
        totalScore: 0,
        bestRound: 0,
        gamesPlayed: 0,
        lastSeason: season,
        updatedAt: timestamp
      };

      playerRecord.name = playerName;
      playerRecord.totalScore += roundScore;
      playerRecord.bestRound = Math.max(playerRecord.bestRound, roundScore);
      playerRecord.gamesPlayed += 1;
      playerRecord.lastSeason = season;
      playerRecord.updatedAt = timestamp;

      if (!existingPlayer) {
        scores.players.push(playerRecord);
      }

      scores.players.sort((left, right) => {
        if (right.totalScore !== left.totalScore) {
          return right.totalScore - left.totalScore;
        }
        if (right.bestRound !== left.bestRound) {
          return right.bestRound - left.bestRound;
        }
        return left.name.localeCompare(right.name);
      });

      await saveScores(scores);
      sendJson(response, 200, scores);
    } catch (error) {
      sendJson(response, 500, { error: "Could not save the score." });
    }
  });
}

const server = createServer(async (request, response) => {
  const requestUrl = new URL(request.url, "http://localhost");

  if (request.method === "GET" && requestUrl.pathname === "/api/health") {
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/game-data") {
    const teams = await readJson(teamsFile, {});
    sendJson(response, 200, { teams });
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/scores") {
    const scores = await readJson(scoresFile, { players: [] });
    sendJson(response, 200, scores);
    return;
  }

  if (request.method === "POST" && requestUrl.pathname === "/api/scores") {
    await handleSubmitScore(request, response);
    return;
  }

  if (request.method === "GET") {
    await serveStatic(requestUrl.pathname, response);
    return;
  }

  response.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
  response.end("Method not allowed");
});

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");

await ensureScoreStorage();

server.listen(port, host, () => {
  console.log(`Manchester United XI game running at http://${host}:${port}`);
  console.log(`Using score file: ${scoresFile}`);
});
