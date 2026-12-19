const uuidPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const isId = (value) => typeof value === 'string' && uuidPattern.test(value);
const breads = ['baguette', 'red-bean', 'ai-bread'];

function eventData(body) {
  if (!body || !isId(body.visitorId) || !isId(body.visitId)) return null;
  const { event, visitorId, visitId, gameRunId, shareCode, referredBy, bread, score, caught, adId, method } = body;
  const base = { event, visitorId, visitId };
  if (event === 'visit') return { ...base, referredBy: isId(referredBy) ? referredBy : undefined };
  if (!isId(gameRunId)) return null;
  if (event === 'game_complete' && breads.includes(bread) && Number.isInteger(score) &&
      score >= 0 && score <= 500 && score % 10 === 0 &&
      Number.isInteger(caught) && caught >= 0 && caught <= 5 && score >= caught * 10 && score <= caught * 100) {
    return { ...base, gameRunId, bread, score, caught };
  }
  if (event === 'ad_click' && adId === 'bakery-campaign') return { ...base, gameRunId, adId };
  if (event === 'share_link_created' && isId(shareCode)) return { ...base, gameRunId, shareCode };
  if (event === 'share_action' && isId(shareCode) && ['native', 'clipboard'].includes(method)) {
    return { ...base, gameRunId, shareCode, method };
  }
  return null;
}

module.exports = async function handler(req, res) {
  if (req.method === 'GET') {
    const url = process.env.CAMPAIGN_AD_URL;
    let adUrl = null;
    if (url) {
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) adUrl = parsed.href;
      } catch {
        // Keep the ad hidden until a valid destination is configured.
      }
    }
    return res.status(200).json({ adUrl });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).end();
  }
  if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') {
    return res.status(403).end();
  }
  let data;
  try {
    data = eventData(typeof req.body === 'string' ? JSON.parse(req.body) : req.body);
  } catch {
    return res.status(400).end();
  }
  if (!data) return res.status(400).end();
  const { SHEETS_WEB_APP_URL: url, SHEETS_TRACKING_SECRET: secret } = process.env;
  if (!url || !secret) return res.status(503).end();
  try {
    const reply = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, data }),
      signal: AbortSignal.timeout(8000),
    });
    if (reply.ok && (await reply.json()).ok === true) return res.status(204).end();
  } catch {
    // A missed tracking request must not affect gameplay.
  }
  return res.status(502).end();
};
