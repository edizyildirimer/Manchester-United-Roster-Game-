import { createServer } from "node:http";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;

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
const databaseUrl = process.env.DATABASE_URL || "";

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

let scoreStore = null;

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

async function saveScoresToFile(scores) {
  await writeFile(scoresFile, JSON.stringify(scores, null, 2));
}

async function ensureFileScoreStorage() {
  await mkdir(path.dirname(scoresFile), { recursive: true });
  try {
    await stat(scoresFile);
  } catch (error) {
    await saveScoresToFile({ players: [] });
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

function sortPlayers(players) {
  return [...players].sort((left, right) => {
    if (right.totalScore !== left.totalScore) {
      return right.totalScore - left.totalScore;
    }
    if (right.bestRound !== left.bestRound) {
      return right.bestRound - left.bestRound;
    }
    return left.name.localeCompare(right.name);
  });
}

function toApiPlayer(row) {
  return {
    name: row.name,
    totalScore: Number(row.totalScore),
    bestRound: Number(row.bestRound),
    gamesPlayed: Number(row.gamesPlayed),
    lastSeason: row.lastSeason,
    updatedAt: row.updatedAt
  };
}

function createFileStore() {
  return {
    mode: "file",
    async init() {
      await ensureFileScoreStorage();
    },
    async getScores() {
      const scores = await readJson(scoresFile, { players: [] });
      return { players: sortPlayers(scores.players || []) };
    },
    async submitScore(playerName, season, roundScore) {
      const scores = await readJson(scoresFile, { players: [] });
      const normalizedName = normalizeName(playerName);
      const existingPlayer = scores.players.find(
        (player) => normalizeName(player.name) === normalizedName
      );

      if (!existingPlayer && scores.players.length >= 6) {
        throw new Error("SCOREBOARD_FULL");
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

      scores.players = sortPlayers(scores.players);
      await saveScoresToFile(scores);
      return scores;
    }
  };
}

function createPostgresStore(connectionString) {
  const pool = new Pool({
    connectionString,
    ssl: connectionString.includes("localhost")
      ? false
      : {
          rejectUnauthorized: false
        }
  });

  return {
    mode: "postgres",
    async init() {
      await pool.query(`
        create table if not exists scoreboard_players (
          normalized_name text primary key,
          name text not null,
          total_score integer not null default 0,
          best_round integer not null default 0,
          games_played integer not null default 0,
          last_season text not null,
          updated_at timestamptz not null default now()
        )
      `);
    },
    async getScores() {
      const result = await pool.query(`
        select
          name,
          total_score as "totalScore",
          best_round as "bestRound",
          games_played as "gamesPlayed",
          last_season as "lastSeason",
          updated_at as "updatedAt"
        from scoreboard_players
        order by total_score desc, best_round desc, name asc
      `);

      return { players: result.rows.map(toApiPlayer) };
    },
    async submitScore(playerName, season, roundScore) {
      const client = await pool.connect();
      const normalizedName = normalizeName(playerName);

      try {
        await client.query("begin");

        const existing = await client.query(
          `
            select normalized_name
            from scoreboard_players
            where normalized_name = $1
          `,
          [normalizedName]
        );

        if (!existing.rowCount) {
          const countResult = await client.query("select count(*)::int as count from scoreboard_players");
          if (countResult.rows[0].count >= 6) {
            throw new Error("SCOREBOARD_FULL");
          }

          await client.query(
            `
              insert into scoreboard_players (
                normalized_name,
                name,
                total_score,
                best_round,
                games_played,
                last_season,
                updated_at
              )
              values ($1, $2, $3, $3, 1, $4, now())
            `,
            [normalizedName, playerName, roundScore, season]
          );
        } else {
          await client.query(
            `
              update scoreboard_players
              set
                name = $2,
                total_score = total_score + $3,
                best_round = greatest(best_round, $3),
                games_played = games_played + 1,
                last_season = $4,
                updated_at = now()
              where normalized_name = $1
            `,
            [normalizedName, playerName, roundScore, season]
          );
        }

        const updated = await client.query(`
          select
            name,
            total_score as "totalScore",
            best_round as "bestRound",
            games_played as "gamesPlayed",
            last_season as "lastSeason",
            updated_at as "updatedAt"
          from scoreboard_players
          order by total_score desc, best_round desc, name asc
        `);

        await client.query("commit");
        return { players: updated.rows.map(toApiPlayer) };
      } catch (error) {
        await client.query("rollback");
        throw error;
      } finally {
        client.release();
      }
    }
  };
}

async function initializeScoreStore() {
  if (databaseUrl) {
    try {
      const postgresStore = createPostgresStore(databaseUrl);
      await postgresStore.init();
      return postgresStore;
    } catch (error) {
      console.error("Postgres score store unavailable, falling back to file storage.", error);
    }
  }

  const fileStore = createFileStore();
  await fileStore.init();
  return fileStore;
}

async function parseJsonBody(request) {
  let body = "";

  return new Promise((resolve, reject) => {
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        request.destroy();
        reject(new Error("REQUEST_TOO_LARGE"));
      }
    });

    request.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch (error) {
        reject(error);
      }
    });

    request.on("error", reject);
  });
}

async function handleSubmitScore(request, response) {
  try {
    const payload = await parseJsonBody(request);
    const playerName = String(payload.playerName || "").trim();
    const season = String(payload.season || "").trim();
    const roundScore = Number(payload.roundScore || 0);

    if (!playerName || !season || Number.isNaN(roundScore)) {
      sendJson(response, 400, { error: "Missing required score fields." });
      return;
    }

    const scores = await scoreStore.submitScore(playerName, season, roundScore);
    sendJson(response, 200, scores);
  } catch (error) {
    if (error.message === "SCOREBOARD_FULL") {
      sendJson(response, 409, { error: "Scoreboard is full. Maximum 6 players allowed." });
      return;
    }

    sendJson(response, 500, { error: "Could not save the score." });
  }
}

const server = createServer(async (request, response) => {
  const requestUrl = new URL(request.url, "http://localhost");

  if (request.method === "GET" && requestUrl.pathname === "/api/health") {
    sendJson(response, 200, { ok: true, storageMode: scoreStore.mode });
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/game-data") {
    const teams = await readJson(teamsFile, {});
    sendJson(response, 200, { teams, storageMode: scoreStore.mode });
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/scores") {
    const scores = await scoreStore.getScores();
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

scoreStore = await initializeScoreStore();

server.listen(port, host, () => {
  console.log(`Manchester United XI game running at http://${host}:${port}`);
  console.log(`Score storage mode: ${scoreStore.mode}`);
});
