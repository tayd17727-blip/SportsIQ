const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.THESPORTSDB_V1_KEY || "123";

app.use(express.static(path.join(__dirname, "public")));

app.get("/injury-center.html", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "injury-center.html"));
});

async function sportsDb(endpoint) {
  const url = `https://www.thesportsdb.com/api/v1/json/${API_KEY}/${endpoint}`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`TheSportsDB error: ${response.status}`);
  }

  return response.json();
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

  const data = await response.json();

  if (!response.ok) {
    const err = new Error(data.error?.message || data.error || `BigBallsData error: ${response.status}`);
    err.status = response.status;
    err.payload = data;
    throw err;
  }

  return data;
}

function validId(id) {
  return /^\d+$/.test(String(id));
}

async function routeData(res, endpoint, label) {
  try {
    const data = await sportsDb(endpoint);
    res.json(data);
  } catch (error) {
    res.status(502).json({
      error: `${label} lookup failed`,
      detail: error.message
    });
  }
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, app: "SportsIQ" });
});

// --- TheSportsDB Routes ---

app.get("/api/team-search", async (req, res) => {
  const name = String(req.query.name || "").trim();
  if (!name) return res.status(400).json({ error: "Enter a team name." });

  routeData(res, `searchteams.php?t=${encodeURIComponent(name)}`, "Team search");
});

app.get("/api/player-search", async (req, res) => {
  const name = String(req.query.name || "").trim();
  if (!name) return res.status(400).json({ error: "Enter a player name." });

  routeData(res, `searchplayers.php?p=${encodeURIComponent(name)}`, "Player search");
});

app.get("/api/team/:id", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid team ID." });
  }
  routeData(res, `lookupteam.php?id=${req.params.id}`, "Team");
});

app.get("/api/team/:id/players", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid team ID." });
  }
  routeData(res, `lookup_all_players.php?id=${req.params.id}`, "Team roster");
});

app.get("/api/team/:id/recent", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid team ID." });
  }
  routeData(res, `eventslast.php?id=${req.params.id}`, "Recent events");
});

app.get("/api/team/:id/next", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid team ID." });
  }
  routeData(res, `eventsnext.php?id=${req.params.id}`, "Upcoming events");
});

app.get("/api/player/:id", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid player ID." });
  }
  routeData(res, `lookupplayer.php?id=${req.params.id}`, "Player");
});

app.get("/api/player/:id/stats", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid player ID." });
  }
  routeData(res, `lookupplayerstats.php?id=${req.params.id}`, "Player statistics");
});

app.get("/api/player/:id/results", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid player ID." });
  }
  routeData(res, `playerresults.php?id=${req.params.id}`, "Player results");
});

app.get("/api/event/:id/stats", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid event ID." });
  }
  routeData(res, `lookupeventstats.php?id=${req.params.id}`, "Event statistics");
});

app.get("/api/event/:id/results", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid event ID." });
  }
  routeData(res, `eventresults.php?id=${req.params.id}`, "Event results");
});

// --- Statyx NBA Injury Reports ---

app.get("/api/injuries/nba", async (req, res) => {
  const apiKey = process.env.STATYX_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "Statyx API key is not configured."
    });
  }

  try {
    const response = await fetch("https://api.statyx.io/v1/nba/injuries", {
      headers: {
        "x-api-key": apiKey,
        Accept: "application/json"
      }
    });

    const result = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: "Statyx injury service returned an error.",
        details: result
      });
    }

    res.json(result);
  } catch (error) {
    res.status(502).json({
      error: "Unable to retrieve injury reports."
    });
  }
});

// --- BigBallsData Routes ---

app.get("/api/bigballs-player-search", async (req, res) => {
  try {
    const name = String(req.query.name || "").trim();
    if (!name) {
      return res.status(400).json({ error: "Player name is required" });
    }

    const data = await bigBallsDb(
      `players?name=${encodeURIComponent(name)}&sport=basketball`
    );
    res.json(data);
  } catch (error) {
    console.error("Player search error:", error);
    res.status(error.status || 500).json(
      error.payload || { error: error.message || "Unable to search players" }
    );
  }
});

app.get("/api/player/:id/gamelog", async (req, res) => {
  try {
    const playerId = encodeURIComponent(req.params.id);
    const data = await bigBallsDb(`players/${playerId}/gamelog?limit=20`);
    return res.json(data);
  } catch (error) {
    console.error("Game log error:", error);
    return res.status(error.status || 500).json(
      error.payload || { error: error.message || "Unable to retrieve player game log" }
    );
  }
});

function parseStatNum(val) {
  if (val === undefined || val === null || val === "") return NaN;
  if (typeof val === "string" && val.includes(":")) {
    const [m, s] = val.split(":").map(Number);
    if (Number.isFinite(m) && Number.isFinite(s)) return m + s / 60;
  }
  const n = Number(val);
  return Number.isFinite(n) ? n : NaN;
}

function extractGameStat(game, key, aliases) {
  if (!game || typeof game !== "object") return NaN;
  const candidates = [key, ...(aliases[key] || [])];
  for (const field of candidates) {
    if (game[field] !== undefined && game[field] !== null && game[field] !== "") {
      const parsed = parseStatNum(game[field]);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return NaN;
}

function avgOf(games, key, aliases, limit) {
  const slice = limit ? games.slice(0, limit) : games;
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

app.get("/api/player/:id/analysis", async (req, res) => {
  try {
    const playerId = encodeURIComponent(req.params.id);
    const result = await bigBallsDb(`players/${playerId}/gamelog?limit=20`);
    const games = result.data || [];

    if (!games.length) {
      return res.status(404).json({ error: "No game logs found" });
    }

    const statKeys = ["pts", "reb", "ast", "stl", "blk", "fg3m", "fg3a", "min", "turnovers"];
    const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.THESPORTSDB_V1_KEY || "123";

app.use(express.static(path.join(__dirname, "public")));

app.get("/injury-center.html", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "injury-center.html"));
});

async function sportsDb(endpoint) {
  const url = `https://www.thesportsdb.com/api/v1/json/${API_KEY}/${endpoint}`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`TheSportsDB error: ${response.status}`);
  }

  return response.json();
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

  const data = await response.json();

  if (!response.ok) {
    const err = new Error(data.error?.message || data.error || `BigBallsData error: ${response.status}`);
    err.status = response.status;
    err.payload = data;
    throw err;
  }

  return data;
}

function validId(id) {
  return /^\d+$/.test(String(id));
}

async function routeData(res, endpoint, label) {
  try {
    const data = await sportsDb(endpoint);
    res.json(data);
  } catch (error) {
    res.status(502).json({
      error: `${label} lookup failed`,
      detail: error.message
    });
  }
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, app: "SportsIQ" });
});

// --- TheSportsDB Routes ---

app.get("/api/team-search", async (req, res) => {
  const name = String(req.query.name || "").trim();
  if (!name) return res.status(400).json({ error: "Enter a team name." });

  routeData(res, `searchteams.php?t=${encodeURIComponent(name)}`, "Team search");
});

app.get("/api/player-search", async (req, res) => {
  const name = String(req.query.name || "").trim();
  if (!name) return res.status(400).json({ error: "Enter a player name." });

  routeData(res, `searchplayers.php?p=${encodeURIComponent(name)}`, "Player search");
});

app.get("/api/team/:id", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid team ID." });
  }
  routeData(res, `lookupteam.php?id=${req.params.id}`, "Team");
});

app.get("/api/team/:id/players", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid team ID." });
  }
  routeData(res, `lookup_all_players.php?id=${req.params.id}`, "Team roster");
});

app.get("/api/team/:id/recent", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid team ID." });
  }
  routeData(res, `eventslast.php?id=${req.params.id}`, "Recent events");
});

app.get("/api/team/:id/next", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid team ID." });
  }
  routeData(res, `eventsnext.php?id=${req.params.id}`, "Upcoming events");
});

app.get("/api/player/:id", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid player ID." });
  }
  routeData(res, `lookupplayer.php?id=${req.params.id}`, "Player");
});

app.get("/api/player/:id/stats", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid player ID." });
  }
  routeData(res, `lookupplayerstats.php?id=${req.params.id}`, "Player statistics");
});

app.get("/api/player/:id/results", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid player ID." });
  }
  routeData(res, `playerresults.php?id=${req.params.id}`, "Player results");
});

app.get("/api/event/:id/stats", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid event ID." });
  }
  routeData(res, `lookupeventstats.php?id=${req.params.id}`, "Event statistics");
});

app.get("/api/event/:id/results", (req, res) => {
  if (!validId(req.params.id)) {
    return res.status(400).json({ error: "Invalid event ID." });
  }
  routeData(res, `eventresults.php?id=${req.params.id}`, "Event results");
});

// --- Statyx NBA Injury Reports ---

app.get("/api/injuries/nba", async (req, res) => {
  const apiKey = process.env.STATYX_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      error: "Statyx API key is not configured."
    });
  }

  try {
    const response = await fetch("https://api.statyx.io/v1/nba/injuries", {
      headers: {
        "x-api-key": apiKey,
        Accept: "application/json"
      }
    });

    const result = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: "Statyx injury service returned an error.",
        details: result
      });
    }

    res.json(result);
  } catch (error) {
    res.status(502).json({
      error: "Unable to retrieve injury reports."
    });
  }
});

// --- BigBallsData Routes ---

app.get("/api/bigballs-player-search", async (req, res) => {
  try {
    const name = String(req.query.name || "").trim();
    if (!name) {
      return res.status(400).json({ error: "Player name is required" });
    }

    const data = await bigBallsDb(
      `players?name=${encodeURIComponent(name)}&sport=basketball`
    );
    res.json(data);
  } catch (error) {
    console.error("Player search error:", error);
    res.status(error.status || 500).json(
      error.payload || { error: error.message || "Unable to search players" }
    );
  }
});

app.get("/api/player/:id/gamelog", async (req, res) => {
  try {
    const playerId = encodeURIComponent(req.params.id);
    const data = await bigBallsDb(`players/${playerId}/gamelog?limit=20`);
    return res.json(data);
  } catch (error) {
    console.error("Game log error:", error);
    return res.status(error.status || 500).json(
      error.payload || { error: error.message || "Unable to retrieve player game log" }
    );
  }
});

function parseStatNum(val) {
  if (val === undefined || val === null || val === "") return NaN;
  if (typeof val === "string" && val.includes(":")) {
    const [m, s] = val.split(":").map(Number);
    if (Number.isFinite(m) && Number.isFinite(s)) return m + s / 60;
  }
  const n = Number(val);
  return Number.isFinite(n) ? n : NaN;
}

function extractGameStat(game, key, aliases) {
  if (!game || typeof game !== "object") return NaN;
  const candidates = [key, ...(aliases[key] || [])];
  for (const field of candidates) {
    if (game[field] !== undefined && game[field] !== null && game[field] !== "") {
      const parsed = parseStatNum(game[field]);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return NaN;
}

function avgOf(games, key, aliases, limit) {
  const slice = limit ? games.slice(0, limit) : games;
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

app.get("/api/player/:id/analysis", async (req, res) => {
  try {
    const playerId = encodeURIComponent(req.params.id);
    const result = await bigBallsDb(`players/${playerId}/gamelog?limit=20`);
    const games = result.data || [];

    if (!games.length) {
      return res.status(404).json({ error: "No game logs found" });
    }

    const statKeys = ["pts", "reb", "ast", "stl", "blk", "fg3m", "fg3a", "min", "turnovers"];
    const aliases = {
      fg3m: ["fg3m", "tpm", "fg3", "three_pm", "fg3_m"],
      fg3a: ["fg3a", "tpa", "three_pa", "fg3_a", "three_point_attempts"],
      min: ["min", "minutes", "mp", "mins", "minutes_played", "minutes_per_game"]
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

app.listen(PORT, () => {
  console.log(`SportsIQ server listening on port ${PORT}`);
});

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

app.listen(PORT, () => {
  console.log(`SportsIQ server listening on port ${PORT}`);
});
