/**
 * Vercel Cron/API: refresh unity data from World Bank, OpenAlex, UN News.
 * GET /api/cron-update
 */
const { buildUnityData } = require('../scripts/update-index-data.js');

let cached = null;
let cachedAt = 0;
const CACHE_MS = 60 * 60 * 1000; // 1 hour in-memory (serverless instance)

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const now = Date.now();
    if (cached && (now - cachedAt) < CACHE_MS) {
      res.status(200).json({ ...cached, _cached: true, _cachedAt: new Date(cachedAt).toISOString() });
      return;
    }
    const data = await buildUnityData();
    cached = data;
    cachedAt = now;
    res.status(200).json(data);
  } catch (error) {
    console.error('[cron-update] failed:', error);
    if (cached) {
      res.status(200).json({ ...cached, _stale: true, _error: String(error && error.message || error) });
      return;
    }
    res.status(500).json({ error: 'Failed to refresh unity data', detail: String(error && error.message || error) });
  }
};