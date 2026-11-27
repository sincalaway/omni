/** JSX element factory for the guest `omni` module. Elements are plain data until rendered. */

export const OMNI_ELEMENT = Symbol.for('omni.declarative.element')
export const Fragment = Symbol.for('omni.declarative.fragment')

export type OmniProps = Record<string, unknown>
/** Loosely typed on purpose: author-facing prop types live in the published `omni` typings. */
export type OmniComponent = (props: OmniProps) => unknown
export type OmniElementType = string | typeof Fragment | OmniComponent

export type OmniElement = {
  readonly $$typeof: typeof OMNI_ELEMENT
  readonly type: OmniElementType
  readonly props: OmniProps
  readonly key: string | undefined
}

export function isOmniElement(value: unknown): value is OmniElement {
  return (
    typeof value === 'object' &&
    value !== null &&
    '$$typeof' in value &&
    value.$$typeof === OMNI_ELEMENT
  )
}

function createElement(type: OmniElementType, props: OmniProps, key: unknown): OmniElement {
  return Object.freeze({
    $$typeof: OMNI_ELEMENT,
    type,
    props,
    key: key === undefined || key === null ? undefined : String(key)
  })
}

/** Automatic runtime (`jsx`/`jsxs`/`jsxDEV`): children arrive inside `props`. */
export function jsx(type: OmniElementType, props: OmniProps | null, key?: unknown): OmniElement {
  const { key: propKey, ...rest } = props ?? {}
  return createElement(type, rest, key ?? propKey)
}

/** Classic runtime (`h`, `jsxFactory`): children arrive as trailing arguments. */
export function h(
  type: OmniElementType,
  props: OmniProps | null,
  ...children: unknown[]
): OmniElement {
  const { key, ...rest } = props ?? {}
  if (children.length > 0) {
    rest.children = children.length === 1 ? children[0] : children
  }
  return createElement(type, rest, key)
}
