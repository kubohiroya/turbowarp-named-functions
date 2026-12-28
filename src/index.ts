import {extensionConfig} from './config.js';
import {NamedFunctionsExtension} from './extension.js';
import type {RuntimeLike} from './runtime-types.js';

if (extensionConfig.unsandboxed && !Scratch.extensions.unsandboxed) {
  throw new Error(`${extensionConfig.name} must run unsandboxed.`);
}

const runtime = Scratch.vm?.runtime as RuntimeLike | undefined;
if (!runtime) {
  throw new Error(`${extensionConfig.name} requires access to the TurboWarp VM runtime.`);
}

// For telling a compiler problem apart from a problem in the project.
const compileFunctions = !new URLSearchParams(globalThis.location?.search ?? '').has('named_functions_nocompile');

Scratch.extensions.register(new NamedFunctionsExtension({runtime, compileFunctions}));
