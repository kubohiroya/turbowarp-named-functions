import {moduleMetadata} from '@kubohiroya/turbowarp-runtime-adapter/extension';
import {extensionConfig} from './config.js';
import {NamedFunctionsExtension} from './extension.js';
import type {ExtensionModuleMetadata, ScratchApi} from './runtime-api.js';
import type {RuntimeLike} from './runtime-types.js';

export type {TurboWarpExtension, ScratchTranslate, ScratchApi, ExtensionModuleMetadata} from './runtime-api.js';

export type {CallFailureCode, CallResult} from './call-failure.js';
export type {FunctionCallsPort, FunctionSource} from './function-calls-port.js';

/** Static contract: importing this entry never creates or registers an extension. */
export const bundleModuleMetadata: ExtensionModuleMetadata = moduleMetadata(extensionConfig);

/** The caller supplies the member host and owns registration and lifetime. */
export function createExtension(scratch: ScratchApi): NamedFunctionsExtension {
  const runtime = scratch.vm?.runtime as RuntimeLike | undefined;
  if (!runtime) {
    throw new Error(`${extensionConfig.name} requires access to the TurboWarp VM runtime.`);
  }
  // For telling a compiler problem apart from a problem in the project.
  const compileFunctions = !new URLSearchParams(globalThis.location?.search ?? '').has('named_functions_nocompile');
  const compiler = compileFunctions ? scratch.vm?.getHostParts?.().compiler : undefined;
  return new NamedFunctionsExtension({runtime, compileFunctions, scratch, ...(compiler ? {compiler} : {})});
}
