import assert from "node:assert/strict";
import { createChapterCache, createChapterStore, chapterSectionKeys } from "../../public/viewer/chapter-cache.js";

const path = "/lists/book/viewer/index?initial=1";
const index = {
  list: { id: "book" }, chapters: [{ key: "db-12" }], words: [],
  sections: [{ key: "85", chapterKey: "db-12" }, { key: "86", chapterKey: "db-12" }, { key: "90", chapterKey: "db-20" }],
  initialSection: { key: "85", words: [{ id: "first" }] },
};
const values = new Map();
const store = { get: async key => structuredClone(values.get(key)), put: async (key, value) => values.set(key, structuredClone(value)), clear: async () => values.clear() };
const tasks = [];
const cache = createChapterCache({ store, now: () => 1000, schedule: task => tasks.push(task) });
const calls = [];
const fetcher = async (url, options) => {
  calls.push([url, options]);
  if (url === path) return structuredClone(index);
  assert.equal(url, "/lists/book/viewer/sections/86", "only missing Chapter 1 sections are prefetched");
  return { key: "86", words: [{ id: "second" }] };
};
const cold = await cache.load("origin:words", path, "viewer", fetcher);
assert.equal(cold.list.id, "book");
assert.equal(calls.length, 1, "cold startup does not wait for the rest of Chapter 1");
await tasks.shift()();
assert.deepEqual(values.get("origin:words").data.cachedSections.map(s => s.key), ["85"]);
assert.equal(calls.length, 1, "saving must not issue chapter-wide prefetches");
assert.ok(calls.every(([, options]) => !options.forceRefresh && options.silent));

// A slow/offline refresh cannot block or erase a previously saved chapter.
let rejectRefresh;
const warm = await cache.load("origin:words", path, "viewer", () => new Promise((_, reject) => { rejectRefresh = reject; }));
assert.equal(warm.cachedSections[0].words[0].id, "first");
rejectRefresh(new Error("offline"));
await new Promise(resolve => setImmediate(resolve));
assert.equal(values.get("origin:words").data.cachedSections.length, 1);

// A new index atomically replaces old section bodies and removed sections.
const fresh = { ...index, sections: [index.sections[0]], initialSection: { key: "85", words: [{ id: "edited" }] } };
await cache.load("origin:words", path, "viewer", async () => fresh, { forceRefresh: true });
await tasks.shift()();
assert.deepEqual(values.get("origin:words").data.cachedSections, [fresh.initialSection]);

// Old versions, expired/corrupt records and unavailable storage fall back to network.
for (const record of [null, { version: 9 }, { ...values.get("origin:words"), savedAt: -8 * 86400000 },
  { ...values.get("origin:words"), data: { ...fresh, cachedSections: [{ key: "wrong", words: [] }] } }]) {
  let network = 0;
  const fallback = createChapterCache({ store: { get: async () => record }, schedule: () => {}, now: () => 1000 });
  await fallback.load("test", path, "viewer", async () => { network++; return index; });
  assert.equal(network, 1);
}
const unavailable = createChapterStore(null);
assert.equal(await unavailable.get("anything"), null);
assert.equal(await unavailable.put("anything", {}), null);

const idioms = { managed: true, chapters: [
  { key: "empty", sections: [{ key: "hidden" }] },
  { key: "c1", sections: [{ key: "s1" }, { key: "s2" }] },
  { key: "c2", sections: [{ key: "s3" }] },
], entries: [{ sectionKey: "hidden", hidden: true }, ...["s1", "s2", "s3"].map(sectionKey => ({ sectionKey }))],
initialSection: { sectionKey: "s1", entries: [{ phrase: "first" }] } };
assert.deepEqual(chapterSectionKeys(idioms, "idioms"), ["s1", "s2"]);
await cache.load("origin:idioms", "/lists/book/idioms/index?initial=1", "idioms", async url => {
  if (url.includes("/index?")) return idioms;
  assert.equal(url, "/lists/book/idioms/sections/s2");
  return { sectionKey: "s2", entries: [{ phrase: "second" }] };
});
await tasks.shift()();
assert.equal(values.get("origin:idioms").data.cachedSections.length, 1);
assert.equal(values.get("origin:words").data.cachedSections[0].words[0].id, "edited", "word and idiom snapshots are isolated");
console.log("Chapter cache: cold/warm/offline, refresh, expiry, invalid data, storage fallback and idiom isolation passed");

// Clearing while a network refresh is pending must not repopulate storage.
let finishFetch;
const delayed = cache.load("pending", path, "viewer", () => new Promise(resolve => { finishFetch = resolve; }));
await new Promise(resolve => setImmediate(resolve));
await cache.clear();
finishFetch(index);
await delayed;
while (tasks.length) await tasks.shift()();
assert.equal(values.size, 0);

// Notify only when server content changes, without replacing the visible snapshot.
let updates = 0;
values.set("notice", {version: 1, savedAt: 1000, data: {...index, cachedSections: [index.initialSection]}});
const notifying = createChapterCache({store, now: () => 1000, schedule: () => {}, onUpdate: () => updates++});
await notifying.load("notice", path, "viewer", async () => structuredClone(index));
await new Promise(resolve => setImmediate(resolve));
assert.equal(updates, 0);
const visible = await notifying.load("notice", path, "viewer", async () => fresh);
await new Promise(resolve => setImmediate(resolve));
assert.equal(updates, 1);
assert.equal(visible.initialSection.words[0].id, "first");
console.log("No speculative requests, clear-during-refresh and update notification passed");

// Section bodies from any chapter survive a page reload and work offline.
for (const [kind, body] of [["viewer", { key: "90", words: [{ id: "later-chapter" }] }],
  ["idioms", { sectionKey: "s3", entries: [{ phrase: "later idiom" }] }]]) {
  const storage = new Map();
  const scheduled = [];
  const sectionStore = { get: async key => storage.get(key), put: async (key, value) => storage.set(key, value), clear: async () => storage.clear() };
  const options = { store: sectionStore, schedule: task => scheduled.push(task) };
  const sectionPath = `/lists/book/${kind}/sections/later`;
  const firstVisit = createChapterCache(options);
  await firstVisit.load(sectionPath, sectionPath, "section", async () => body);
  await scheduled.shift()();
  const secondVisit = createChapterCache(options);
  assert.deepEqual(await secondVisit.load(sectionPath, sectionPath, "section", async () => { throw new Error("offline"); }), body);
  await new Promise(resolve => setImmediate(resolve));
  const edited = kind === "viewer" ? { ...body, words: [] } : { ...body, entries: [] };
  await secondVisit.load(sectionPath, sectionPath, "section", async () => edited, { forceRefresh: true });
  await scheduled.shift()();
  assert.deepEqual(storage.get(sectionPath).data, edited);
}
console.log("Persistent word/idiom sections: later chapters, reload, offline and forced refresh passed");

// A verified immutable section is reused without a speculative re-fetch; callers
// make the lightweight revision probe separately and key the body by chapter hash.
const immutableValues=new Map();
const immutableTasks=[];
const immutableStore={get:async key=>immutableValues.get(key),put:async(key,value)=>immutableValues.set(key,value),clear:async()=>immutableValues.clear()};
const pinned=createChapterCache({store:immutableStore,now:()=>1000,schedule:task=>immutableTasks.push(task)});
let pinnedCalls=0;
const fetchPinned=async()=>{pinnedCalls++;return {key:'85',words:[{id:'pinned'}]};};
await pinned.load('section:hash-old', '/lists/book/viewer/sections/85?revision=one','section',fetchPinned,{immutable:true});
await immutableTasks.shift()();
await pinned.load('section:hash-old', '/lists/book/viewer/sections/85?revision=two','section',fetchPinned,{immutable:true});
assert.equal(pinnedCalls,1,'same immutable chapter hash survives a new manifest');
await pinned.load('section:hash-new', '/lists/book/viewer/sections/85?revision=three','section',fetchPinned,{immutable:true});
assert.equal(pinnedCalls,2,'changed chapter hash retrieves the new pinned body');
console.log('Revision-keyed immutable section cache passed');
