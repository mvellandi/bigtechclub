import { Query } from '@effect/ui';
import { Context, Effect, Layer } from 'effect';
import { FixtureError, Profile, decodeFixture } from './domain';

export class ProfileData extends Context.Service<ProfileData, {
  readonly read: Effect.Effect<typeof Profile.Type, FixtureError>;
}>()('ProfileData') {}

export function profileFixtureLayer(name: string, fixture: unknown) {
  return Layer.succeed(ProfileData, { read: decodeFixture(name, Profile, fixture) });
}

// A mount owns one fixture and one query cache. Posts in the profile carry
// stable IDs that the views use when keeping interaction state.
export class GetProfile extends Query.Service<GetProfile>()('twitter/profile', {
  success: Profile,
  error: FixtureError,
  staleTime: 'Infinity',
}) {
  static readonly layer = this.toLayer(Effect.map(ProfileData, ({ read }) => () => read));
}
