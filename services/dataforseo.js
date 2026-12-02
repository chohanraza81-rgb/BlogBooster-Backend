const axios = require('axios');
const cache = require('./cache');
const { CACHE_TTL } = require('../config/constants');

const AUTH = {
  username: process.env.DATAFORSEO_LOGIN,
  password: process.env.DATAFORSEO_PASSWORD,
};
if (!AUTH.username || !AUTH.password) throw new Error('Missing DataForSEO credentials');

const http = axios.create({
  baseURL: 'https://api.dataforseo.com/v3',
  auth: AUTH,
  timeout: 60000,
  headers: { 'Content-Type': 'application/json' },
});

async function post(path, tasks) {
  const { data } = await http.post(path, tasks);
  if (data?.status_code !== 20000) {
    throw new Error(`DataForSEO error: ${data?.status_message || 'unknown'}`);
  }
  return data.tasks?.[0]?.result || [];
}

// ─── Layer 2: cached keyword discovery ─────────────────────
async function findKeywords({ seed, country = 'us', limit = 30 }) {
  const cacheKey = `kw:${seed.toLowerCase()}:${country}:${limit}`;
  const cached = await cache.get(cacheKey);
  if (cached) {
    console.log(`[cache] HIT keywords "${seed}"`);
    return { ...cached, cached: true };
  }

  const ideasTasks = [{
    keyword: seed,
    location_name: 'United States',
    language_name: 'English',
    limit: 50,
  }];

  let ideas = [];
  try {
    const [ideasRes] = await post('/dataforseo_labs/google/keyword_ideas/live', ideasTasks);
    ideas = (ideasRes?.items || []).map(it => ({
      keyword: it.keyword,
      volume: it.keyword_info?.search_volume ?? 0,
      cpc: it.keyword_info?.cpc ?? 0,
      difficulty: it.keyword_properties?.keyword_difficulty ?? 0,
      intent: it.search_intent_info?.main_intent ?? 'informational',
    }));
  } catch (e) {
    console.warn('[dataforseo] keyword ideas failed:', e.message);
  }

  const filtered = ideas
    .filter(k => k.volume >= 50 && k.volume <= 1500 && k.difficulty <= 30)
    .sort((a, b) => a.difficulty - b.difficulty)
    .slice(0, limit);

  const result = { seed, country, keywords: filtered };
  await cache.set(cacheKey, result, CACHE_TTL.keywords);
  return { ...result, cached: false };
}

// ─── Layer 2: cached competitor keywords ───────────────────
async function getCompetitorKeywords({ domain, limit = 50 }) {
  const cacheKey = `comp:${domain}:${limit}`;
  const cached = await cache.get(cacheKey);
  if (cached) return { items: cached, cached: true };

  const tasks = [{
    target: domain,
    location_name: 'United States',
    language_name: 'English',
    limit,
  }];
  const [res] = await post('/dataforseo_labs/google/ranked_keywords/live', tasks);
  const items = (res?.items || []).map(it => ({
    keyword: it.keyword_data?.keyword,
    volume: it.keyword_data?.keyword_info?.search_volume ?? 0,
    cpc: it.keyword_data?.keyword_info?.cpc ?? 0,
    position: it.ranked_serp_element?.serp_item?.rank_group ?? 0,
    url: it.ranked_serp_element?.serp_item?.url,
  })).filter(i => i.position >= 5 && i.position <= 20 && i.volume >= 100);

  await cache.set(cacheKey, items, CACHE_TTL.competitor);
  return { items, cached: false };
}

// ─── Layer 2: cached page crawl ────────────────────────────
async function crawlPage(url) {
  const cacheKey = `crawl:${url}`;
  const cached = await cache.get(cacheKey);
  if (cached) return { ...cached, cached: true };

  const tasks = [{ url, enable_javascript: false, load_resources: true }];
  const [res] = await post('/on_page/instant_pages', tasks);
  const item = res?.items?.[0] || {};
  const result = {
    url,
    statusCode: item.status_code,
    title: item.meta?.title,
    description: item.meta?.description,
    h1: item.meta?.htags?.h1,
    wordCount: item.meta?.content?.plain_text_word_count ?? 0,
    hasSsl: url.startsWith('https://'),
    internalLinks: item.meta?.internal_links_count ?? 0,
    externalLinks: item.meta?.external_links_count ?? 0,
    imagesWithoutAlt: item.meta?.images_count
      ? (item.meta.images_count - (item.meta.images_alt_count || 0)) : 0,
  };
  await cache.set(cacheKey, result, CACHE_TTL.adsense);
  return { ...result, cached: false };
}

module.exports = { findKeywords, getCompetitorKeywords, crawlPage };
