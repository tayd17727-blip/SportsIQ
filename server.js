const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const SPORTSDB_KEY = process.env.THESPORTSDB_V1_KEY || "123";

const DEFAULT_TEAM_FACTORS = {
  atl: { defFactor: 1.01, paceFactor: 1.01 },
  bos: { defFactor: 0.96, paceFactor: 0.98 },
  bkn: { defFactor: 1.02, paceFactor: 0.99 },
  cha: { defFactor: 1.02, paceFactor: 1.00 },
  chi: { defFactor: 1.03, paceFactor: 1.02 },
  cle: { defFactor: 0.97, paceFactor: 0.99 },
  dal: { defFactor: 1.00, paceFactor: 1.00 },
  den: { defFactor: 0.99, paceFactor: 0.99 },
  det: { defFactor: 0.97, paceFactor: 1.00 },
  gsw: { defFactor: 0.99, paceFactor: 1.00 },
  hou: { defFactor: 0.98, paceFactor: 0.99 },
  ind: { defFactor: 1.02, paceFactor: 1.03 },
  lac: { defFactor: 0.99, paceFactor: 0.98 },
  lal: { defFactor: 1.00, paceFactor: 1.00 },
  mem: { defFactor: 0.99, paceFactor: 1.01 },
  mia: { defFactor: 0.98, paceFactor: 0.97 },
  mil: { defFactor: 1.02, paceFactor: 1.01 },
  min: { defFactor: 0.96, paceFactor: 0.98 },
  nop: { defFactor: 1.02, paceFactor: 1.00 },
  nyk: { defFactor: 0.98, paceFactor: 0.97 },
  okc: { defFactor: 0.95, paceFactor: 1.01 },
  orl: { defFactor: 0.96, paceFactor: 0.97 },
  phi: { defFactor: 1.00, paceFactor: 1.00 },
  phx: { defFactor: 1.01, paceFactor: 1.00 },
  por: { defFactor: 1.02, paceFactor: 1.01 },
  sac: { defFactor: 1.02, paceFactor: 1.01 },
  sas: { defFactor: 0.97, paceFactor: 1.01 },
  tor: { defFactor: 1.01, paceFactor: 1.00 },
  uta: { defFactor: 1.03, paceFactor: 1.00 },
  was: { defFactor: 1.03, paceFactor: 1.01 }
};

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/injury-center.html", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "injury-center.html"));
});

function validId(id) {
  return /^\d+$/.test(String(id || "").trim());
}

async function sportsDb(endpoint) {
  const url = `https://www.thesportsdb.com/api/v1/json/${SPORTSDB_KEY}/${endpoint}`;
  const response = await fetch(url);
  const text = await response.text();

  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    const err = new Error(`TheSportsDB error: ${response.status}`);
    err.status = response.status;
    err.payload = data;
    throw err;
  }

  return data;
}

async function bigBallsDb(endpoint) {
  const apiKey = process.env.BIGBALLSDATA_API_KEY;
  if (!apiKey) {
    const err = new Error("BIGBALLSDATA_API_KEY is not configured.");
    err.status = 500;
    throw err;
  }

  const response = await fetch(`https://api.bigballsdata.com/v1/${endpoint}`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json"
    }
  });

  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!response.ok) {
    const err = new Error(
      data?.error?.message || data?.error || data?.message || `BigBallsData error: ${response.status}`
    );
    err.status = response.status;
    err.payload = data;
    throw err;
  }

  return data;
}

async function sendSportsDbRoute(res, endpoint, label) {
  try {
    const data = await sportsDb(endpoint);
    return res.json(data);
  } catch (error) {
    return res.status(error.status || 502).json(
      error.payload || {
        error: `${label} lookup failed`,
        detail: error.message
      }
    );
  }
}

function parseStatNum(val) {
  if (val === undefined || val === null || val === "") return NaN;
  if (typeof val === "number") return Number.isFinite(val) ? val : NaN;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed || trimmed === "-") return NaN;
    if (trimmed.includes(":")) {
      const [m, s] = trimmed.split(":").map(Number);
      if (Number.isFinite(m) && Number.isFinite(s)) return m + s / 60;
    }
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

function extractGameStat(game, key, aliases) {
  if (!game || typeof game !== "object") return NaN;
  const sources = [game, game.stats, game.box_score, game.statistics].filter(
    (obj) => obj && typeof obj === "object"
  );
  const candidates = [key, ...(aliases[key] || [])];

  for (const src of sources) {
    for (const field of candidates) {
      if (src[field] !== undefined && src[field] !== null && src[field] !== "") {
        const parsed = parseStatNum(src[field]);
        if (Number.isFinite(parsed)) return parsed;
      }
    }
  }
  return NaN;
}

function avgOf(games, key, aliases, limit) {
  const slice = typeof limit === "number" ? games.slice(0, limit) : games;
  const nums = slice.map((g) => extractGameStat(g, key, aliases)).filter(Number.isFinite);
  if (!nums.length) return null;
  return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2));
}

function sdOf(games, key, aliases) {
  const nums = games.map((g) => extractGameStat(g, key, aliases)).filter(Number.isFinite);
  if (nums.length < 2) return null;
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const variance = nums.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / nums.length;
  return Number(Math.sqrt(variance).toFixed(2));
}

function normalizeGamesArray(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.games)) return payload.games;
  if (Array.isArray(payload?.gamelog)) return payload.gamelog;
  if (Array.isArray(payload?.results)) return payload.results;
  if (Array.isArray(payload?.data?.games)) return payload.data.games;
  return [];
}

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    app: "SportsIQ",
    env: {
      hasBigBallsKey: Boolean(process.env.BIGBALLSDATA_API_KEY),
      hasStatyxKey: Boolean(process.env.STATYX_API_KEY),
      sportsDbKey: SPORTSDB_KEY
    }
  });
});

// --- TheSportsDB Routes ---

app.get("/api/team-search", async (req, res) => {
  const name = String(req.query.name || req.query.q || "").trim();
  if (!name) return res.status(400).json({ error: "Enter a team name." });
  return sendSportsDbRoute(res, `searchteams.php?t=${encodeURIComponent(name)}`, "Team search");
});

app.get("/api/player-search", async (req, res) => {
  const name = String(req.query.name || req.query.q || "").trim();
  if (!name) return res.status(400).json({ error: "Enter a player name." });
  return sendSportsDbRoute(res, `searchplayers.php?p=${encodeURIComponent(name)}`, "Player search");
});

app.get("/api/team/:id", (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid team ID." });
  return sendSportsDbRoute(res, `lookupteam.php?id=${req.params.id}`, "Team");
});

app.get("/api/team/:id/players", (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid team ID." });
  return sendSportsDbRoute(res, `lookup_all_players.php?id=${req.params.id}`, "Team roster");
});

app.get("/api/team/:id/recent", (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid team ID." });
  return sendSportsDbRoute(res, `eventslast.php?id=${req.params.id}`, "Recent events");
});

app.get("/api/team/:id/next", (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid team ID." });
  return sendSportsDbRoute(res, `eventsnext.php?id=${req.params.id}`, "Upcoming events");
});

app.get("/api/player/:id", (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid player ID." });
  return sendSportsDbRoute(res, `lookupplayer.php?id=${req.params.id}`, "Player");
});

app.get("/api/player/:id/stats", (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid player ID." });
  return sendSportsDbRoute(res, `lookupplayerstats.php?id=${req.params.id}`, "Player statistics");
});

app.get("/api/player/:id/results", (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid player ID." });
  return sendSportsDbRoute(res, `playerresults.php?id=${req.params.id}`, "Player results");
});

app.get("/api/event/:id/stats", (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid event ID." });
  return sendSportsDbRoute(res, `lookupeventstats.php?id=${req.params.id}`, "Event statistics");
});

app.get("/api/event/:id/results", (req, res) => {
  if (!validId(req.params.id)) return res.status(400).json({ error: "Invalid event ID." });
  return sendSportsDbRoute(res, `eventresults.php?id=${req.params.id}`, "Event results");
});

// --- Statyx NBA Injury Reports ---

app.get("/api/injuries/nba", async (req, res) => {
  const apiKey = process.env.STATYX_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "Statyx API key is not configured." });
  }

  try {
    const response = await fetch("https://api.statyx.io/v1/nba/injuries", {
      headers: {
        "x-api-key": apiKey,
        Accept: "application/json"
      }
    });

    const text = await response.text();
    let result;
    try {
      result = text ? JSON.parse(text) : {};
    } catch {
      result = { raw: text };
    }

    if (!response.ok) {
      return res.status(response.status).json({
        error: "Statyx injury service returned an error.",
        details: result
      });
    }

    return res.json(result);
  } catch (error) {
    return res.status(502).json({
      error: "Unable to retrieve injury reports.",
      detail: error.message
    });
  }
});

// --- BigBallsData Routes ---

app.get("/api/bigballs-player-search", async (req, res) => {
  try {
    const name = String(req.query.name || req.query.q || "").trim();
    if (!name) {
      return res.status(400).json({ error: "Player name is required" });
    }

    const data = await bigBallsDb(
      `players?name=${encodeURIComponent(name)}&sport=basketball`
    );
    return res.json(data);
  } catch (error) {
    console.error("Player search error:", error);
    return res.status(error.status || 500).json(
      error.payload || { error: error.message || "Unable to search players" }
    );
  }
});

app.get("/api/player/:id/gamelog", async (req, res) => {
  try {
    const playerId = encodeURIComponent(String(req.params.id || "").trim());
    if (!playerId) {
      return res.status(400).json({ error: "Player ID is required" });
    }

    const data = await bigBallsDb(`players/${playerId}/gamelog?limit=20`);
    return res.json(data);
  } catch (error) {
    console.error("Game log error:", error);
    return res.status(error.status || 500).json(
      error.payload || { error: error.message || "Unable to retrieve player game log" }
    );
  }
});

app.get("/api/player/:id/analysis", async (req, res) => {
  try {
    const playerId = encodeURIComponent(String(req.params.id || "").trim());
    if (!playerId) {
      return res.status(400).json({ error: "Player ID is required" });
    }

    const result = await bigBallsDb(`players/${playerId}/gamelog?limit=20`);
    const games = normalizeGamesArray(result);

    if (!games.length) {
      return res.status(404).json({ error: "No game logs found" });
    }

    const statKeys = ["pts", "reb", "ast", "stl", "blk", "fg3m", "fg3a", "min", "tov"];
    const aliases = {
      pts: ["pts", "points"],
      reb: ["reb", "rebounds", "tot_reb"],
      ast: ["ast", "assists"],
      stl: ["stl", "steals"],
      blk: ["blk", "blocks"],
      fg3m: ["fg3m", "tpm", "fg3", "three_pm", "fg3_m", "three_pointers_made"],
      fg3a: ["fg3a", "tpa", "three_pa", "fg3_a", "three_point_attempts", "three_pointers_attempted"],
      min: ["min_played", "min", "minutes", "mp", "mins", "minutes_played", "minutes_per_game"],
      tov: ["tov", "turnovers", "to"]
    };

    const availableGameAverage = {};
    const last5 = {};
    const last10 = {};
    const consistency = {};

    for (const key of statKeys) {
      availableGameAverage[key] = avgOf(games, key, aliases);
      last5[key] = avgOf(games, key, aliases, 5);
      last10[key] = avgOf(games, key, aliases, 10);
      consistency[key] = sdOf(games, key, aliases);
    }

    return res.json({
      gamesAnalyzed: games.length,
      availableGameAverage,
      last5,
      last10,
      consistency
    });
  } catch (error) {
    console.error("Analysis error:", error);
    return res.status(error.status || 500).json(
      error.payload || { error: error.message || "Unable to analyze player game log" }
    );
  }
});

// --- NBA Team Factors ---

app.get("/api/nba/team-factors", async (req, res) => {
  try {
    return res.json({
      source: "baseline-season-calibrated",
      factors: DEFAULT_TEAM_FACTORS
    });
  } catch (error) {
    return res.json({
      source: "fallback",
      factors: DEFAULT_TEAM_FACTORS
    });
  }
});

app.use((err, req, res, next) => {
  console.error("Unhandled server error:", err);
  res.status(err.status || 500).json({
    error: err.message || "Internal server error"
  });
});

app.listen(PORT, () => {
  console.log(`SportsIQ server listening on port ${PORT}`);
});
