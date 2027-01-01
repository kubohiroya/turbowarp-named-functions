import {requireUnsandboxed} from '@kubohiroya/turbowarp-runtime-adapter/extension';
import {createExtension} from './bundle-module.js';
import {extensionConfig} from './config.js';

requireUnsandboxed(Scratch, extensionConfig);
Scratch.extensions.register(createExtension(Scratch));
