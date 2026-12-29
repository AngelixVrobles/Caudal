import { topLayer } from '../app/layers'

/** After a save that did not go through: the first field to fix in the window on top takes the focus. */
export const focusError = () => requestAnimationFrame(() => (topLayer()?.el ?? document).querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
