const FREE_SPORT_SOURCES = {
  nba: { espnBase: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba" },
  nfl: { espnBase: "https://site.api.espn.com/apis/site/v2/sports/football/nfl" },
  mlb: {
    espnBase: "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb",
    mlbStatsBase: "https://statsapi.mlb.com/api/v1"
  },
  nhl: { espnBase: "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl" }
};

const SPORT_META = {
  nba: { label: "NBA", defaultOpp: "bos", defaultLine: "24.5", injuryEndpoint: "/api/injuries/nba" },
  nfl: { label: "NFL", defaultOpp: "kc", defaultLine: "20.5", injuryEndpoint: "/api/injuries/nfl" },
  mlb: { label: "MLB", defaultOpp: "lad", defaultLine: "1.5", injuryEndpoint: "/api/injuries/mlb" },
  nhl: { label: "NHL", defaultOpp: "edm", defaultLine: "1.5", injuryEndpoint: "/api/injuries/nhl" }
};

const publicFetchCache = new Map();

function normalizeText(str) {
  return String(str ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

async function fetchPublicCached(url) {
  if (publicFetchCache.has(url)) return publicFetchCache.get(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error("HTTP " + res.status);
  const json = await res.json();
  publicFetchCache.set(url, json);
  return json;
}

function flattenEspnAthletes(rawAthletes = [], visited = new WeakSet()) {
  const flat = [];
  const walk = node => {
    if (!node) return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node !== "object" || visited.has(node)) return;
    visited.add(node);
    if (node.athlete && typeof node.athlete === "object") flat.push(node.athlete);
    if (node.displayName || node.fullName || node.strPlayer || node.name) flat.push(node);
    ["items", "athletes", "groups"].forEach(k => {
      if (Array.isArray(node[k])) walk(node[k]);
    });
  };
  walk(rawAthletes);
  return flat;
}

function isOutForSeasonInjury(rec) {
  if (!rec || typeof rec !== "object") return false;
  const text = normalizeText([
    rec.status, rec.injury_status, rec.injury, rec.type, rec.detail, rec.comment, rec.note
  ].filter(Boolean).join(" "));
  if (/\b(out\s+for\s+(the\s+)?season|season[-\s]?ending|entire\s+season)\b/i.test(text)) return true;
  const gp = rec.games_played ?? rec.gp ?? rec.games;
  return gp !== undefined && gp !== null && Number(gp) === 0;
}

function saveSportsSession(patch) {
  const prev = loadSportsSession();
  sessionStorage.setItem("sportsiq_state", JSON.stringify({ ...prev, ...patch }));
}

function loadSportsSession() {
  try {
    return JSON.parse(sessionStorage.getItem("sportsiq_state") || "{}") || {};
  } catch {
    return {};
  }
}

async function fetchEspnTeams(sportKey, query = "") {
  const src = FREE_SPORT_SOURCES[sportKey] || FREE_SPORT_SOURCES.nba;
  const q = normalizeText(query);
  const data = await fetchPublicCached(src.espnBase + "/teams");
  const rawTeams = data?.sports?.[0]?.leagues?.[0]?.teams?.map(t => t.team) || [];
  return rawTeams
    .filter(t => {
      if (!q) return true;
      const hay = normalizeText([t.displayName, t.name, t.abbreviation, t.location].filter(Boolean).join(" "));
      return hay.includes(q);
    })
    .map(t => ({
      id: String(t.id),
      name: t.displayName || t.name || "Team",
      abbr: t.abbreviation || "",
      sport: sportKey
    }));
}

async function fetchTeamRoster(sportKey, teamId) {
  const src = FREE_SPORT_SOURCES[sportKey] || FREE_SPORT_SOURCES.nba;
  let data = null;
  try {
    data = await fetchPublicCached(src.espnBase + "/teams/" + encodeURIComponent(teamId) + "/roster");
  } catch {
    data = await fetchPublicCached(src.espnBase + "/teams/" + encodeURIComponent(teamId) + "?enable=roster");
  }
  return flattenEspnAthletes(data?.athletes || data?.team?.athletes || [])
    .filter(a => a && (a.displayName || a.fullName || a.name))
    .map(a => ({
      id: String(a.id || ""),
      name: a.displayName || a.fullName || a.name,
      position: a.position?.abbreviation || a.position?.name || "Player",
      team_id: String(teamId),
      team_name: data?.team?.displayName || "",
      sport: sportKey
    }));
}

async function searchPlayersAcrossTeams(sportKey, query) {
  const q = normalizeText(query);
  if (!q) return [];
  const teams = (await fetchEspnTeams(sportKey, "")).slice(0, 32);
  const matches = [];
  const seen = new Set();

  for (let i = 0; i < teams.length; i += 8) {
    const batch = await Promise.allSettled(
      teams.slice(i, i + 8).map(async team => ({
        team,
        roster: await fetchTeamRoster(sportKey, team.id)
      }))
    );
    for (const item of batch) {
      if (item.status !== "fulfilled") continue;
      for (const p of item.value.roster) {
        const key = p.id + "|" + normalizeText(p.name);
        if (seen.has(key)) continue;
        if (normalizeText(p.name).includes(q) || normalizeText(p.position).includes(q)) {
          seen.add(key);
          matches.push({ ...p, team_name: p.team_name || item.value.team.name });
        }
      }
    }
  }
  return matches.slice(0, 25);
}

async function fetchRecentBoxGames(sportKey, teamId, playerName, playerId, maxGames = 18) {
  if (!teamId) return [];
  const src = FREE_SPORT_SOURCES[sportKey] || FREE_SPORT_SOURCES.nba;
  const sched = await fetchPublicCached(src.espnBase + "/teams/" + encodeURIComponent(teamId) + "/schedule");
  const completed = (sched?.events || [])
    .filter(ev => Boolean(ev.competitions?.[0]?.status?.type?.completed) && ev.id)
    .slice(-maxGames)
    .reverse();

  const targetName = normalizeText(playerName);
  const targetId = String(playerId || "");
  const rows = [];

  for (const ev of completed) {
    try {
      const summary = await fetchPublicCached(src.espnBase + "/summary?event=" + encodeURIComponent(ev.id));
      let matched = null;
      for (const grp of summary?.boxscore?.players || []) {
        for (const sb of grp?.statistics || []) {
          for (const entry of sb?.athletes || []) {
            const ath = entry?.athlete || {};
            if ((targetId && String(ath.id || "") === targetId) ||
                (targetName && normalizeText(ath.displayName || ath.fullName || "") === targetName)) {
              matched = { labels: sb.labels || [], stats: entry.stats || [] };
              break;
            }
          }
          if (matched) break;
        }
        if (matched) break;
      }
      if (matched) {
        rows.push({
          date: String(ev.date || "").slice(0, 10) || "-",
          event: ev.shortName || ev.name || "Game",
          labels: matched.labels,
          stats: matched.stats
        });
      }
    } catch {
      // Skip individual event errors
    }
  }
  return rows;
}

async function fetchAllNflPlayers(forceRefresh = false) {
  const cacheKey = "nfl:all_players";
  if (!forceRefresh && publicFetchCache.has(cacheKey)) {
    return publicFetchCache.get(cacheKey);
  }

  const teams = (await fetchEspnTeams("nfl", "")).slice(0, 32);
  const allPlayers = [];
  const seen = new Set();

  for (let i = 0; i < teams.length; i += 8) {
    const batch = await Promise.allSettled(
      teams.slice(i, i + 8).map(async team => ({
        team,
        roster: await fetchTeamRoster("nfl", team.id)
      }))
    );

    for (const item of batch) {
      if (item.status !== "fulfilled") continue;
      for (const p of item.value.roster) {
        const key = `${p.id}|${normalizeText(p.name)}`;
        if (!p.name || seen.has(key)) continue;
        seen.add(key);
        allPlayers.push({
          ...p,
          team_name: p.team_name || item.value.team.name,
          sport: "nfl"
        });
      }
    }
  }

  allPlayers.sort((a, b) => a.name.localeCompare(b.name));
  publicFetchCache.set(cacheKey, allPlayers);
  return allPlayers;
}

