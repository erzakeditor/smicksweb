import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataPath = resolve(root, 'data/youtube-history.json');
const requiredIds = ['YjEtWfRzdkU', 'JEANBKWDU94'];
// The workflow runs hourly; the shorter guard allows its next run to record a point
// even when the previous run happened less than an hour earlier.
const sampleIntervalMs = 45 * 60 * 1000;

const apiKey = process.env.YOUTUBE_API_KEY;
if (!apiKey) {
  throw new Error('Missing YOUTUBE_API_KEY repository secret.');
}

const source = await readFile(dataPath, 'utf8');
const data = JSON.parse(source);
const retentionDays = Number(data.retentionDays);
const retentionMs = Number.isFinite(retentionDays) && retentionDays > 0
  ? retentionDays * 24 * 60 * 60 * 1000
  : Infinity;
if (!Array.isArray(data.videos)) {
  throw new Error('The history file must contain a videos array.');
}

const byId = new Map(data.videos.map(video => [video.id, video]));
const missingIds = requiredIds.filter(id => !byId.has(id));
if (missingIds.length) {
  throw new Error('The history file is missing one or more configured video IDs.');
}

const requestUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
requestUrl.searchParams.set('part', 'snippet,statistics');
requestUrl.searchParams.set('id', requiredIds.join(','));
requestUrl.searchParams.set('key', apiKey);

const response = await fetch(requestUrl);
if (!response.ok) {
  const details = (await response.text()).slice(0, 400);
  throw new Error('YouTube Data API request failed (' + response.status + '): ' + details);
}

const payload = await response.json();
const items = new Map((payload.items || []).map(item => [item.id, item]));
const absentIds = requiredIds.filter(id => !items.has(id));
if (absentIds.length) {
  throw new Error('YouTube did not return every configured video. Check that both videos are public and the IDs are correct.');
}

const now = new Date();
const nowMs = now.getTime();
const cutoff = Number.isFinite(retentionMs) ? nowMs - retentionMs : -Infinity;
let changed = false;
let newPoints = 0;

for (const id of requiredIds) {
  const item = items.get(id);
  const viewCount = Number.parseInt(item.statistics?.viewCount, 10);
  if (!Number.isSafeInteger(viewCount) || viewCount < 0) {
    throw new Error('YouTube returned an invalid view count for one of the configured videos.');
  }

  const video = byId.get(id);
  const title = item.snippet?.title || video.label || video.title || 'YouTube video';
  if (video.title !== title) {
    video.title = title;
    changed = true;
  }
  const publishedAt = item.snippet?.publishedAt;
  if (publishedAt && Number.isFinite(Date.parse(publishedAt)) && video.publishedAt !== publishedAt) {
    video.publishedAt = publishedAt;
    changed = true;
  }
  if (video.views !== viewCount) {
    video.views = viewCount;
    changed = true;
  }
  if (!Array.isArray(video.history)) video.history = [];

  const kept = video.history.filter(point => {
    const time = Date.parse(point.at);
    return Number.isFinite(time) && time >= cutoff && Number.isSafeInteger(Number(point.views));
  });
  if (kept.length !== video.history.length) changed = true;
  video.history = kept;

  const last = video.history[video.history.length - 1];
  const lastTime = last ? Date.parse(last.at) : NaN;
  const shouldSample = !last || Number(last.views) !== viewCount || !Number.isFinite(lastTime) || nowMs - lastTime >= sampleIntervalMs;
  if (shouldSample) {
    video.history.push({ at: now.toISOString(), views: viewCount, source: 'youtube-data-api', approximate: false });
    newPoints += 1;
    changed = true;
  }
}

if (!changed) {
  console.log('View counts have not changed; keeping the current saved curve.');
  process.exit(0);
}

data.updatedAt = now.toISOString();
const output = JSON.stringify(data, null, 2) + '\n';
if (output !== source) {
  await writeFile(dataPath, output, 'utf8');
  console.log('Saved ' + newPoints + ' new view-history point(s).');
}
