import type {CompilerParts} from '../../src/compiled-calls.js';

/**
 * The compiler of a VM that offers it, so that functions are called as compiled code. Set COMPILED_CALLS=off
 * to run the same tests with a script of its own for each call.
 */
export function compilerOf(vm: unknown): {compiler?: CompilerParts} {
  if (process.env.COMPILED_CALLS === 'off') return {};
  const compiler = (vm as {getHostParts?(): {compiler?: CompilerParts}}).getHostParts?.().compiler;
  return compiler ? {compiler} : {};
}
