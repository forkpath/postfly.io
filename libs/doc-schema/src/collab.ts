/**
 * The client side of a collaboration session. Kept out of the main entry so that servers and the
 * native bundle, which only need the schema, do not pull in the connection code.
 */
export * from './lib/collab-session'
