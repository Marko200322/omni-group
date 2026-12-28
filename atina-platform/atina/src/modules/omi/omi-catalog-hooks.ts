/**
 * Reserved SKU for the combinable custom package (parallel catalog work).
 * `recommendOmiProducts` prepends it only when this id exists in the deliverable catalog.
 */
export const OMI_COMBINABLE_CUSTOM_PACKAGE_ID =
  (typeof process !== 'undefined' && process.env?.OMI_COMBINABLE_CUSTOM_PACKAGE_ID?.trim()) ||
  'combinable-custom';