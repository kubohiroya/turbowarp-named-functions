import {createExtension} from './bundle-module.js';
import {extensionConfig} from './config.js';

if (extensionConfig.unsandboxed && !Scratch.extensions.unsandboxed) {
  throw new Error(
    `${extensionConfig.name} must run unsandboxed. When TurboWarp asks to load it, choose to run it without the sandbox.`
  );
}

Scratch.extensions.register(createExtension(Scratch));
