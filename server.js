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
      fg3a: ["fg3a", "tpa", "three_pa", "fg3_a"],
      min: ["min", "minutes", "mp", "mins"]
    };

    function getNumericStat(game, stat) {
      const candidates = [stat, ...(aliases[stat] || [])];
      for (const key of candidates) {
        const val = game[key];
        if (val !== undefined && val !== null && val !== "") {
          if (typeof val === "string" && val.includes(":")) {
            const [m, s] = val.split(":").map(Number);
            if (Number.isFinite(m) && Number.isFinite(s)) return m + s / 60;
          }
          const num = Number(val);
          if (Number.isFinite(num)) return num;
        }
      }
      return 0;
    }

    function averages(list) {
      const output = {};
      statKeys.forEach(stat => {
        output[stat] = Number(
          (
            list.reduce((sum, game) => sum + getNumericStat(game, stat), 0) /
            list.length
          ).toFixed(2)
        );
      });
      return output;
    }

    function consistency(list) {
      const output = {};
      statKeys.forEach(stat => {
        const values = list.map(game => getNumericStat(game, stat));
        const avg = values.reduce((a, b) => a + b, 0) / values.length;
        const variance =
          values.reduce((sum, value) => sum + Math.pow(value - avg, 2), 0) /
          values.length;

        output[stat] = Number(Math.sqrt(variance).toFixed(2));
      });
      return output;
    }

    const last5 = games.slice(0, 5);
    const last10 = games.slice(0, 10);

    res.json({
      playerId: req.params.id,
      gamesAnalyzed: games.length,
      last5: averages(last5),
      last10: averages(last10),
      availableGameAverage: averages(games),
      consistency: consistency(games),
      recentTrend: {
        points: Number((averages(last5).pts - averages(last10).pts).toFixed(2)),
        rebounds: Number((averages(last5).reb - averages(last10).reb).toFixed(2)),
        assists: Number((averages(last5).ast - averages(last10).ast).toFixed(2))
      },
      games
    });
  } catch (error) {
    console.error("Player analysis error:", error);
    res.status(error.status || 500).json(
      error.payload || { error: error.message || "Unable to analyze player" }
    );
  }
});

app.listen(PORT, () => {
  console.log(`SportsIQ listening on ${PORT}`);
});
