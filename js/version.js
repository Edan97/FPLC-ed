// Which FPLC-ed this is, for what it sends BDB. The page has no build step, so nothing stamps
// the served commit: bump VERSION with any change to what is read or sent, and a deploy that
// can write the commit may replace COMMIT's null with it.
export const NAME = "FPLC-ed";
export const VERSION = "0.2.0";
export const COMMIT = null;

/** The reader, as BDB stores it with each reading and FPLC-ed with each state. */
export const READER = Object.freeze({ name: NAME, version: VERSION, commit: COMMIT });
