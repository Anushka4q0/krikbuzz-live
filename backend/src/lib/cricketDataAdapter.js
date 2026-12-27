import { config } from '../config.js';

/**
 * Fetches real-world live cricket matches from CricketData.org (CricAPI) ONLY when CRICKET_API_KEY is configured.
 * Never fabricates live external scores when credentials are missing or upstream fails.
 */
export async function fetchExternalLiveMatches() {
  if (!config.cricketApiKey) {
    return {
      configured: false,
      provider: 'cricketdata.org',
      matches: [],
      message:
        'Real-world live cricket feed requires CRICKET_API_KEY (CricketData.org / CricAPI). Simulated matches in the centre remain clearly labeled.'
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.aiTimeoutMs);

  try {
    const url = `https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(
      config.cricketApiKey
    )}&offset=0`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`CricketData HTTP ${response.status}`);
    }
    const json = await response.json();
    if (json.status !== 'success' || !Array.isArray(json.data)) {
      throw new Error(json.reason || 'Unexpected response from CricketData API');
    }

    const matches = json.data.slice(0, 8).map((m) => ({
      id: m.id,
      name: m.name,
      matchType: m.matchType || 'T20',
      status: m.status,
      venue: m.venue || 'TBA',
      dateTimeGMT: m.dateTimeGMT || null,
      teams: Array.isArray(m.teams) ? m.teams : [],
      score: Array.isArray(m.score) ? m.score : [],
      matchStarted: Boolean(m.matchStarted),
      matchEnded: Boolean(m.matchEnded)
    }));

    return {
      configured: true,
      provider: 'cricketdata.org',
      matches,
      message: matches.length === 0 ? 'No live external matches returned right now.' : null
    };
  } catch (err) {
    return {
      configured: true,
      provider: 'cricketdata.org',
      matches: [],
      error: err.message || 'Failed to fetch live cricket feed'
    };
  } finally {
    clearTimeout(timer);
  }
}
