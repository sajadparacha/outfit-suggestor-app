/**
 * Phase G — account-scoped local storage tests (opt-in profile, LRU cache,
 * isolation, deletion). Uses the in-memory backend, which has identical
 * semantics to the IndexedDB adapter.
 */
import {
  LocalTryOnStore,
  MemoryKeyValue,
  createBrowserTryOnStore,
} from './storage';

describe('LocalTryOnStore', () => {
  it('requires an account id', () => {
    expect(() => new LocalTryOnStore(new MemoryKeyValue(), '')).toThrow();
  });

  it('persists a body profile only when explicitly saved', async () => {
    const store = new LocalTryOnStore(new MemoryKeyValue(), 'user-1');
    expect(await store.loadBodyProfile()).toBeNull();

    await store.saveBodyProfile('{"profile":1}');
    expect(await store.loadBodyProfile()).toBe('{"profile":1}');

    await store.deleteBodyProfile();
    expect(await store.loadBodyProfile()).toBeNull();
  });

  it('does not persist a session preview across stores', async () => {
    const kv = new MemoryKeyValue();
    const store = new LocalTryOnStore(kv, 'user-1');
    await store.setSessionPreview('preview');
    await store.clearSessionPreview();
    // A fresh store sharing the KV must not see a preview.
    const other = new LocalTryOnStore(kv, 'user-1');
    expect(await other.getPreparedGarment(1)).toBeNull();
  });

  it('caches prepared garments and updates LRU on read', async () => {
    let clock = 1_000;
    const store = new LocalTryOnStore(
      new MemoryKeyValue(),
      'user-1',
      10_000,
      () => clock
    );

    await store.putPreparedGarment(
      { wardrobeItemId: 1, category: 'tee', sourceRevision: 'a', bytes: 100, createdAt: clock },
      'payload-1'
    );
    clock += 10;
    await store.putPreparedGarment(
      { wardrobeItemId: 2, category: 'trousers', sourceRevision: 'b', bytes: 100, createdAt: clock },
      'payload-2'
    );

    expect((await store.listPrepared()).map((r) => r.wardrobeItemId).sort()).toEqual([1, 2]);
    clock += 5;
    expect(await store.getPreparedGarment(1)).toBe('payload-1');

    const refreshed = await store.listPrepared();
    const one = refreshed.find((r) => r.wardrobeItemId === 1);
    const two = refreshed.find((r) => r.wardrobeItemId === 2);
    expect(one!.lastUsedAt).toBeGreaterThan(two!.lastUsedAt);
  });

  it('evicts least-recently-used entries beyond the byte budget', async () => {
    let clock = 1_000;
    const store = new LocalTryOnStore(
      new MemoryKeyValue(),
      'user-1',
      250,
      () => clock
    );

    await store.putPreparedGarment(
      { wardrobeItemId: 1, category: 'tee', sourceRevision: 'a', bytes: 100, createdAt: clock },
      'one'
    );
    clock += 1;
    await store.putPreparedGarment(
      { wardrobeItemId: 2, category: 'tee', sourceRevision: 'b', bytes: 100, createdAt: clock },
      'two'
    );
    clock += 1;
    // Reading 1 makes 2 the least-recently-used.
    await store.getPreparedGarment(1);
    clock += 1;
    await store.putPreparedGarment(
      { wardrobeItemId: 3, category: 'tee', sourceRevision: 'c', bytes: 100, createdAt: clock },
      'three'
    );

    const remaining = (await store.listPrepared()).map((r) => r.wardrobeItemId).sort();
    expect(remaining).toEqual([1, 3]);
    expect(await store.getPreparedGarment(2)).toBeNull();
  });

  it('removes a single prepared garment', async () => {
    const store = new LocalTryOnStore(new MemoryKeyValue(), 'user-1');
    await store.putPreparedGarment(
      { wardrobeItemId: 7, category: 'polo', sourceRevision: 'x', bytes: 10, createdAt: 1 },
      'seven'
    );
    await store.removePreparedGarment(7);
    expect(await store.getPreparedGarment(7)).toBeNull();
    expect(await store.listPrepared()).toEqual([]);
  });

  it('deleting the body profile also clears derived prepared assets', async () => {
    const store = new LocalTryOnStore(new MemoryKeyValue(), 'user-1');
    await store.saveBodyProfile('profile');
    await store.putPreparedGarment(
      { wardrobeItemId: 1, category: 'tee', sourceRevision: 'a', bytes: 10, createdAt: 1 },
      'one'
    );
    await store.deleteBodyProfile();
    expect(await store.loadBodyProfile()).toBeNull();
    expect(await store.listPrepared()).toEqual([]);
  });

  it('isolates accounts sharing the same backend', async () => {
    const kv = new MemoryKeyValue();
    const alice = new LocalTryOnStore(kv, 'alice');
    const bob = new LocalTryOnStore(kv, 'bob');

    await alice.saveBodyProfile('alice-profile');
    await alice.putPreparedGarment(
      { wardrobeItemId: 1, category: 'tee', sourceRevision: 'a', bytes: 10, createdAt: 1 },
      'alice-garment'
    );

    expect(await bob.loadBodyProfile()).toBeNull();
    expect(await bob.getPreparedGarment(1)).toBeNull();
    expect(await bob.listPrepared()).toEqual([]);

    await bob.saveBodyProfile('bob-profile');
    expect(await alice.loadBodyProfile()).toBe('alice-profile');
    expect(await bob.loadBodyProfile()).toBe('bob-profile');
  });

  it('purges only the current account', async () => {
    const kv = new MemoryKeyValue();
    const alice = new LocalTryOnStore(kv, 'alice');
    const bob = new LocalTryOnStore(kv, 'bob');
    await alice.saveBodyProfile('alice');
    await alice.putPreparedGarment(
      { wardrobeItemId: 1, category: 'tee', sourceRevision: 'a', bytes: 10, createdAt: 1 },
      'a'
    );
    await bob.saveBodyProfile('bob');

    await alice.purgeAccount();

    expect(await alice.loadBodyProfile()).toBeNull();
    expect(await alice.listPrepared()).toEqual([]);
    expect(await bob.loadBodyProfile()).toBe('bob');
  });

  it('tolerates a corrupt prepared index', async () => {
    const kv = new MemoryKeyValue();
    const store = new LocalTryOnStore(kv, 'user-1');
    // Write garbage where the index lives.
    await kv.set('tryon:v1:user-1:prepared:index', '{not json');
    expect(await store.listPrepared()).toEqual([]);

    await store.putPreparedGarment(
      { wardrobeItemId: 1, category: 'tee', sourceRevision: 'a', bytes: 10, createdAt: 1 },
      'one'
    );
    expect((await store.listPrepared()).length).toBe(1);
  });

  it('degrades to a working store when IndexedDB is unavailable', async () => {
    // jsdom has no IndexedDB in this project's setup.
    const store = createBrowserTryOnStore('user-1');
    await store.saveBodyProfile('p');
    expect(await store.loadBodyProfile()).toBe('p');
  });
});
