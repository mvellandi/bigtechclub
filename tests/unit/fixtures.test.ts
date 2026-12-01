import { expect, it } from '@effect/vitest';
import { Query } from '@effect/ui';
import { TestQuery } from '@effect/ui/testing';
import { Effect, Exit, Fiber, Layer } from 'effect';
import { TestClock } from 'effect/testing';
import { ClubData, clubFixtureLayer, clubQueries, GetBook, GetMember } from '../../src/data/club-fixtures';
import { FixtureError } from '../../src/data/domain';
import { longProfileScenario } from '../../src/data/scenarios';
import { GetProfile, ProfileData, profileFixtureLayer } from '../../src/data/twitter-fixtures';
import profile from '../../src/twitter/profile.json';

it.effect('isolates the member scenario in a separate cache and keys requests by slug', () =>
  Effect.gen(function* () {
    const layer = (scenario?: string) => Layer.provide(clubQueries, clubFixtureLayer(scenario));
    const members = Effect.all([GetMember.get({ slug: 'mina-rao' }), GetMember.get({ slug: 'missing' })], { concurrency: 2 });
    const results = yield* Effect.forkChild(Effect.all([
      Effect.provide(members, layer()),
      Effect.provide(members, layer(longProfileScenario)),
    ], { concurrency: 2 }));
    yield* TestClock.adjust('140 millis');
    const [[standard, missing], [long, alsoMissing]] = yield* Fiber.join(results);
    expect(standard?.slug).toBe('mina-rao');
    expect(long?.slug).toBe(standard?.slug);
    expect(long?.focus).not.toBe(standard?.focus);
    expect(missing).toBeNull();
    expect(alsoMissing).toBeNull();
  }));

it.effect('retains the fixture delay and interrupts a pending read when its query cache closes', () =>
  Effect.gen(function* () {
    let completed = false;
    let interrupted = false;
    const read = ClubData.use(source => source.read).pipe(
      Effect.tap(() => Effect.sync(() => { completed = true; })),
      Effect.onInterrupt(() => Effect.sync(() => { interrupted = true; })),
      Effect.provide(clubFixtureLayer()),
    );
    const layer = Layer.merge(GetBook.layer, TestQuery.layer()).pipe(Layer.provide(Layer.succeed(ClubData, { read })));

    yield* Effect.gen(function* () {
      yield* Effect.forkScoped(GetBook.get({}));
      yield* TestClock.adjust('100 millis');
      const testQuery = yield* TestQuery.TestQuery;
      expect(testQuery.entry(GetBook, {})?.stored._tag).toBe('Initial');
      expect(completed).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(layer));
    expect(interrupted).toBe(true);
    expect(completed).toBe(false);
  }));

it.effect('returns a typed decode error and accepts an empty profile', () =>
  Effect.gen(function* () {
    const load = (fixture: unknown) => GetProfile.get({}).pipe(
      Effect.provide(Layer.merge(GetProfile.layer, Query.layer()).pipe(
        Layer.provide(profileFixtureLayer('Profile', fixture)),
      )),
    );
    const invalid = yield* Effect.exit(load({ ...profile, posts: ['broken'] }));
    expect(Exit.isFailure(invalid)).toBe(true);
    if (Exit.isFailure(invalid)) expect(invalid.cause.toString()).toContain('FixtureError');
    const empty = yield* load({ ...profile, posts: [] });
    expect(empty.posts).toEqual([]);
  }));

it.effect('loads the profile on retry after an invalidated failure', () =>
  Effect.gen(function* () {
    let available = false;
    const read = Effect.suspend(() => available
      ? Effect.succeed(profile)
      : Effect.fail(new FixtureError({ fixture: 'Profile', message: 'Temporarily unavailable' })));
    const layer = Layer.merge(GetProfile.layer, Query.layer()).pipe(
      Layer.provide(Layer.succeed(ProfileData, { read })),
    );
    yield* Effect.gen(function* () {
      const before = yield* Effect.exit(GetProfile.get({}));
      expect(Exit.isFailure(before)).toBe(true);
      available = true;
      yield* GetProfile.invalidate({});
      const loaded = yield* GetProfile.get({});
      expect(loaded.name).toBe(profile.name);
    }).pipe(Effect.provide(layer));
  }));
