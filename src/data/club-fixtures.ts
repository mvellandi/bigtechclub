import { Query } from '@effect/ui';
import { Context, Effect, Layer, Schema } from 'effect';
import { Book, ClubFixtures, FixtureError, Member, Program, decodeFixture } from './domain';
import book from './fixtures/book.json';
import longProfile from './fixtures/long-profile.json';
import members from './fixtures/members.json';
import program from './fixtures/program.json';
import { longProfileScenario } from './scenarios';

const queryOptions = { staleTime: 'Infinity', error: FixtureError } as const;

export class ClubData extends Context.Service<ClubData, {
  readonly read: Effect.Effect<typeof ClubFixtures.Type, FixtureError>;
}>()('ClubData') {}

export function clubFixtureLayer(scenario: string | null = null) {
  const selectedMembers = import.meta.env.DEV && scenario === longProfileScenario
    ? members.map((member) => member.slug === longProfile.slug ? longProfile : member)
    : members;

  return Layer.succeed(ClubData, {
    read: Effect.sleep('140 millis').pipe(
      Effect.andThen(decodeFixture('Club Web', ClubFixtures, { book, members: selectedMembers, program })),
    ),
  });
}

export class GetHome extends Query.Service<GetHome>()('club-web/home', {
  ...queryOptions, success: ClubFixtures,
}) {
  static readonly layer = this.toLayer(Effect.map(ClubData, ({ read }) => () =>
    Effect.map(read, (fixtures) => ({ ...fixtures, members: fixtures.members.slice(0, 3) })),
  ));
}

export class GetBook extends Query.Service<GetBook>()('club-web/book', {
  ...queryOptions, success: Book,
}) {
  static readonly layer = this.toLayer(Effect.map(ClubData, ({ read }) => () => Effect.map(read, (fixtures) => fixtures.book)));
}

export class GetMembers extends Query.Service<GetMembers>()('club-web/members', {
  ...queryOptions, success: Schema.Array(Member),
}) {
  static readonly layer = this.toLayer(Effect.map(ClubData, ({ read }) => () => Effect.map(read, (fixtures) => fixtures.members)));
}

export class GetMember extends Query.Service<GetMember>()('club-web/member', {
  ...queryOptions, args: { slug: Schema.String }, success: Schema.NullOr(Member),
}) {
  static readonly layer = this.toLayer(Effect.map(ClubData, ({ read }) => ({ slug }) =>
    Effect.map(read, (fixtures) => fixtures.members.find((member) => member.slug === slug) ?? null),
  ));
}

export class GetProgram extends Query.Service<GetProgram>()('club-web/program', {
  ...queryOptions, success: Program,
}) {
  static readonly layer = this.toLayer(Effect.map(ClubData, ({ read }) => () => Effect.map(read, (fixtures) => fixtures.program)));
}

// Each mounted application provides a fresh cache and one fixture scenario.
// Queries share results within that cache. Member results are keyed by slug.
export const clubQueries = Layer.mergeAll(
  Query.layer(), GetHome.layer, GetBook.layer, GetMembers.layer, GetMember.layer, GetProgram.layer,
);
