/** RBS-1 publishes additional chapters under the same edition ID. */
export const isRollingEdition = (id: string) => id.toLowerCase() === "rbs-1";

export function isRollingBiblePath(path: string): boolean {
  const id = /(?:^|\/)api\/([^/]+)\//.exec(path)?.[1];
  return !!id && isRollingEdition(id);
}
