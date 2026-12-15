import { handleApiRequest, sendJson } from '../server/api-handler.mjs';

export default async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
    const rewrittenPath = url.searchParams.get('__path') || url.pathname;
    const handled = await handleApiRequest(res, rewrittenPath, url.searchParams);
    if (!handled) {
      sendJson(res, 404, { error: 'Not found' });
    }
  } catch (err) {
    sendJson(res, 502, { error: err?.message || 'Upstream error' });
  }
}
