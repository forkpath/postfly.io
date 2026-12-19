/**
 * Whether this build may send usage statistics and error reports.
 *
 * The Firefox package sends none: Firefox asks every extension to declare the data it sends, and
 * technical and usage data can only be declared as something the user may turn off. Until the
 * extension has that setting, the Firefox package leaves it out altogether.
 */
export const TELEMETRY_ENABLED = !import.meta.env.FIREFOX
