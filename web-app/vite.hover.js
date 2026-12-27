/*
 * A phone has no mouse: what was tapped last keeps its :hover look until something else is tapped. So every :hover rule
 * is kept for a real mouse only. Written as plain CSS in the sources; this puts them inside the media query.
 */
const MOUSE = '(hover: hover) and (pointer: fine)'
const HOVER = /:hover(?![\w-])/
const inside = (rule) => {
  for (let at = rule.parent; at; at = at.parent) if (at.type === 'atrule' && at.name === 'media' && /\(hover:/.test(at.params)) return true
  return false
}

export const hoverForMouse = {
  postcssPlugin: 'hover-for-mouse',
  OnceExit(root, { AtRule }) {
    root.walkRules(HOVER, (rule) => {
      if (inside(rule)) return
      const plain = rule.selectors.filter((s) => !HOVER.test(s))
      const media = new AtRule({ name: 'media', params: MOUSE, source: rule.source })
      const hover = rule.clone({ selectors: rule.selectors.filter((s) => HOVER.test(s)) })
      if (plain.length) rule.before(rule.clone({ selectors: plain }))
      rule.replaceWith(media)
      media.append(hover)
    })
  },
}
