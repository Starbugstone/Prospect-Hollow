// A town that belongs to no account yet can hold an unfinished attachment per account that
// used this device: the latest one, with the `others` inside it. Attempts stored by an older
// game name no account, so nobody repeats them.
export function attachmentAttempts(meta) {
  const { others = [], ...latest } = meta?.attachment ?? {};
  return [latest, ...others].filter((attempt) => attempt.owner);
}
/** The attachment this account started and may still finish. */
export const attachmentAttempt = (meta, owner) =>
  attachmentAttempts(meta).find((attempt) => attempt.owner === owner);
