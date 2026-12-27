// Public viewer revision protocol. Data remains R2-only except for the explicit
// lightweight version endpoint; clients can pin a complete historical snapshot.
import { indexKey } from './viewer-snapshot-build.js';

export const LIVE_CACHE = 'public,max-age=0,must-revalidate';
const RETIRE_GRACE_MS = 2 * 60 * 60 * 1000;
export const PINNED_CACHE = maxAge => `private,max-age=${maxAge},immutable`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class ViewerReadError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

function listMatch(path) {
  return path.match(/^\/mcp-viewer\/api\/lists\/([^/]+)\/(.+)$/);
}

export function isViewerVersionPath(path) { return /^(?:viewer\/version)$/.test(listMatch(path)?.[2] || ''); }

function listFromPath(path) {
  const match = listMatch(path);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); }
  catch { throw new ViewerReadError('Invalid notebook ID', 400); }
}

function supportsPin(path) {
  const tail = listMatch(path)?.[2];
  return !!tail && /^(?:viewer\/(?:bootstrap|index|search|sections\/[^/]+|chapters\/[^/]+)|idioms(?:\/index|\/sections\/[^/]+|\/chapters\/[^/]+)?|words\/full)$/.test(tail);
}

function listed(manifest, list) { return Boolean(manifest?.files?.[indexKey(list, 'viewer-index')]); }

export async function readViewerManifest(env, url, path) {
  const params = url.searchParams.getAll('revision');
  if (!params.length) {
    const object = await env.VIEWER_SNAPSHOTS.get('current.json');
    return {manifest:object ? await object.json() : null, pinned:false};
  }
  if (params.length !== 1 || !UUID.test(params[0])) throw new ViewerReadError('Invalid viewer revision', 400);
  if (!supportsPin(path)) throw new ViewerReadError('Revision pin is not supported for this route', 400);
  const revision = params[0], list = listFromPath(path);
  // The historical manifest is immutable; never alias a pin to current.json,
  // even if the current pointer happens to have the same revision. Require the
  // notebook to still be published so deleted lists cannot be recovered with
  // the public historical API. Media are deliberately current-only.
  const currentObject=await env.VIEWER_SNAPSHOTS.get('current.json');
  if (!currentObject) throw new ViewerReadError('Viewer data is unavailable', 503);
  const current=await currentObject.json();
  if (!listed(current, list)) throw new ViewerReadError('Notebook not found', 404);
  // Only current and recently retired published manifests are accessible. A
  // UUID from older storage must not resurrect stale notebook data forever.
  // Retirement time, not original generation time, starts the grace period.
  let pinMaxAge=RETIRE_GRACE_MS/1000;
  if (current.revision !== revision) {
    const retained=Array.isArray(current.recentRevisions) && current.recentRevisions.slice(0,128).find(r=>r?.revision===revision);
    const now=Date.now(), retired=Date.parse(retained?.retiredAt);
    if (!Number.isFinite(retired) || retired > now || now-retired >= RETIRE_GRACE_MS) throw new ViewerReadError('Viewer revision expired; reload the current revision',410);
    pinMaxAge=Math.floor((retired+RETIRE_GRACE_MS-now)/1000);
  }
  const historicalObject=await env.VIEWER_SNAPSHOTS.get(`manifests/${revision}.json`);
  if (!historicalObject) throw new ViewerReadError('Viewer revision not found', 404);
  const manifest=await historicalObject.json();
  if (manifest?.revision !== revision) throw new ViewerReadError('Viewer revision mismatch', 409);
  if (!listed(manifest, list)) throw new ViewerReadError('Notebook not found', 404);
  return {manifest, pinned:true, pinMaxAge};
}

export function viewerChapterDescriptors(manifest, list) {
  return Object.fromEntries(Object.entries(manifest.chapters || {}).filter(([, c]) => c.list === list)
    .map(([key, c]) => [key, { hash:c.hash, kind:c.kind, chapter:c.chapter, sections:c.sections }]));
}

export function viewerRevisionFields(manifest, list) {
  const perList = manifest.listRevisions?.[list];
  return {
    revision:manifest.revision || null,
    listRevision:perList?.revision || manifest.revision || null,
    generatedAt:perList?.generatedAt || manifest.generatedAt || null,
  };
}

function isPending(manifest, list, dirty, status) {
  if (dirty || !status || typeof status.pending !== 'boolean' || status.state === 'uninitialized') return true;
  // A publication can commit between reading current and the live status. In
  // that case make the captured old revision's status conservative, never
  // present that revision as the latest completed one.
  if (status.revision !== manifest.revision) return true;
  const pending = status.pending === true || status.state === 'building' || status.state === 'failed' || !!status.scheduledAt;
  if (!pending) return status.state !== 'ready';
  // A known, nonempty stage scope can exclude unrelated lists. A lease,
  // in-flight alarm before stage creation, or missing stage information must
  // conservatively mark all notebooks pending until the publisher knows scope.
  if (Array.isArray(status.pendingLists) && status.pendingLists.length) {
    return status.pendingLists.includes(list) || status.pendingLists.includes('');
  }
  return true;
}

async function bounded(action, timeoutMs = 1500) {
  let timer;
  try {
    return await Promise.race([Promise.resolve().then(action), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Viewer status timed out')), timeoutMs);
    })]);
  } catch { return null; }
  finally { clearTimeout(timer); }
}

export async function readViewerVersion(env, manifest, path, getPublisherStatus) {
  const list = listFromPath(path);
  if (!listed(manifest, list)) throw new ViewerReadError('Notebook not found', 404);
  if (!UUID.test(manifest.revision || '')) throw new ViewerReadError('Viewer data is unavailable', 503);
  // Indexed primary-key prefix existence checks, not COUNT or a scan of the
  // vocabulary. Only this status route reads D1 / DO. A timed-out/unavailable
  // status remains pending while the previous complete revision stays usable.
  const result = await bounded(async () => {
    const [dirty, response] = await Promise.all([
      env.DB.prepare("SELECT 1 AS pending FROM viewer_snapshot_dirty WHERE list_id IN (?, '') LIMIT 1").bind(list).first(),
      getPublisherStatus(),
    ]);
    if (!response?.ok) throw new Error('Publisher status unavailable');
    return { dirty, status:await response.json() };
  });
  return {
    ...viewerRevisionFields(manifest, list),
    pending: !result || isPending(manifest, list, result.dirty, result.status),
    chapters:viewerChapterDescriptors(manifest, list),
  };
}
