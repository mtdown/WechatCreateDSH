/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-tool-zhaoxin-wechat-workflow`.
 * @module @deepseek-ai/dsh-tool-zhaoxin-wechat-workflow/invariant
 */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-tool-zhaoxin-wechat-workflow'

/** Cordis companion plugin name. */
export const name = 'tool-zhaoxin-wechat-workflow-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: this workflow tool owns local JSON run snapshots; the
 * tool and subagent registries validate lifecycle and call records it uses.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
