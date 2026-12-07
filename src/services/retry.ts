/** A request that fails is tried again before the caller gives up.
 *
 *  A throttled, timed-out or reset answer should not leave a page half drawn, so the same
 *  request is made again after a short pause. The last failure is thrown once the attempts are
 *  used up, so a caller can still tell "nothing came back" from "nothing to show". */
export async function withRetry<T>(request: () => Promise<T>, attempts = 3): Promise<T> {
  let failure: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await request();
    } catch (error) {
      failure = error;
      if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw failure;
}
