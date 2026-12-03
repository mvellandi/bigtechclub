// Write and check scopes of a job (private plans: product/change-management.md, section 4).
// `write` tells which paths a candidate may change. `check` tells which other paths can alter what the reviewer
// approved: a commit on main since the base that touches one of them makes the candidate stale.
import { QueueError } from './protocol.ts';

export interface Scope {
  readonly name: string;
  readonly write: (path: string) => boolean;
  readonly check: (path: string) => boolean;
}

const variantCopy = /^src\/[^/]+\/variants\/[^/]+\/copy\.ts$/;

/** A scope by name. Names joined with `+` are one scope: the union of the parts. */
export function scopeOf(name: string): Scope {
  if (name.includes('+')) {
    const parts = name.split('+').map(scopeOf);
    return { name, write: path => parts.some(part => part.write(path)), check: path => parts.some(part => part.check(path)) };
  }
  const variant = /^variant\/([\w-]+)\/([\w-]+)$/.exec(name);
  if (variant) {
    const directory = `src/${variant[1]}/variants/${variant[2]}/`;
    return { name, write: path => path.startsWith(directory), check: path => path.startsWith(directory) };
  }
  if (name === 'shared') {
    // Shared app source: everything in src/ outside variant directories and the development tools.
    // A variant's copy.ts can override a shared text, so it is in the check scope.
    return {
      name,
      write: path => path.startsWith('src/') && !path.includes('/variants/') && !path.startsWith('src/workspace/'),
      check: path => variantCopy.test(path),
    };
  }
  throw new QueueError(`Unknown scope ${name}.`);
}

/** The app directory under src/ for an app name, for example "Club Web" → "club-web". */
export const appDirectory = (app: string) => app.toLowerCase().replace(/\s+/g, '-');
