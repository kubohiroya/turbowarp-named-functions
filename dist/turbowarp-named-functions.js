// Name: TurboWarp-Named-Functions
// ID: kubohiroyanamedfunctions
// Description: Named JSON functions that scripts can call by name, synchronously or asynchronously.
// By: Hiroya Kubo
// License: MPL-2.0
// Version: 0.36.2
// Package: @kubohiroya/turbowarp-named-functions
// Repository: https://github.com/kubohiroya/turbowarp-named-functions

(function (Scratch) {
  'use strict';

//#region node_modules/.pnpm/@kubohiroya+turbowarp-runtime-adapter@0.8.1/node_modules/@kubohiroya/turbowarp-runtime-adapter/dist/extension.js
/** What every extension of the family needs to describe itself to TurboWarp. No DOM and no VM. */
/** What an entry for bundles says about the extension before there is a host. */
var moduleMetadata = ({ id, unsandboxed }) => Object.freeze({
	formatVersion: 1,
	id,
	unsandboxed: unsandboxed ? "required" : "not-needed"
});
/** For a standalone script, before it registers an extension that cannot work in the sandbox. */
function requireUnsandboxed({ extensions }, { name, unsandboxed }) {
	if (unsandboxed && !extensions.unsandboxed) throw new Error(`${name} must run unsandboxed. When TurboWarp asks to load it, choose to run it without the sandbox.`);
}
var isJapanese = ({ translate }) => /^ja(?:-|$)/i.test(translate?.language ?? "");
//#endregion
//#region src/config.ts
var extensionConfig = {
	id: "kubohiroyanamedfunctions",
	slug: "turbowarp-named-functions",
	name: "TurboWarp-Named-Functions",
	description: "Named JSON functions that scripts can call by name, synchronously or asynchronously.",
	author: "Hiroya Kubo",
	license: "MPL-2.0",
	unsandboxed: true,
	docsURI: "https://kubohiroya.github.io/turbowarp-named-functions/",
	blockIconURI: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0OCA0OCI+PHJlY3QgeD0iNCIgeT0iOCIgd2lkdGg9IjQwIiBoZWlnaHQ9IjMyIiByeD0iNiIgZmlsbD0iIzhBNTVENyIvPjx0ZXh0IHg9IjI0IiB5PSIzMSIgZm9udC1mYW1pbHk9Im1vbm9zcGFjZSIgZm9udC1zaXplPSIxNiIgZm9udC13ZWlnaHQ9ImJvbGQiIHRleHQtYW5jaG9yPSJtaWRkbGUiIGZpbGw9IiNmZmYiPmYoeCk8L3RleHQ+PC9zdmc+"
};
//#endregion
//#region node_modules/.pnpm/@kubohiroya+turbowarp-extension-data-editor@0.13.10_react-dom@18.3.1_react@18.3.1__react@18.3.1/node_modules/@kubohiroya/turbowarp-extension-data-editor/dist/fixed-input-bindings.js
var validateCandidate = ({ argument, validate }, accepts) => (candidate, _context, snapshot) => {
	try {
		if (accepts(candidate) && (!validate || validate(candidate, snapshot))) return [];
	} catch (_a) {}
	return [{
		path: argument,
		message: "Check this value before saving."
	}];
};
var labelled = ({ label }) => label === void 0 ? {} : { label };
/** A closed list of values. An unknown saved value is shown as it is until a choice replaces it. */
function fixedChoiceBinding(options) {
	const { choices, normalize = (value) => value } = options;
	const known = (value) => choices.some((choice) => choice.value === value);
	return {
		argument: options.argument,
		schemaBundle: options.schemaBundle,
		control: {
			kind: "enum",
			...labelled(options),
			choices
		},
		read(value) {
			if (typeof value !== "string") throw new TypeError("Invalid string projection.");
			const choice = normalize(value);
			return known(choice) ? choice : value;
		},
		encode(value) {
			if (typeof value !== "string" || !known(value)) throw new TypeError("Invalid new enum value.");
			return value;
		},
		validateCandidate: validateCandidate(options, known)
	};
}
//#endregion
//#region node_modules/.pnpm/@kubohiroya+turbowarp-extension-data-editor@0.13.10_react-dom@18.3.1_react@18.3.1__react@18.3.1/node_modules/@kubohiroya/turbowarp-extension-data-editor/dist/block-editor-registration.js
var methods = {
	fixedInputs: "registerFixedInputEditor",
	schemaBundles: "registerSchemaBundle",
	sourceEditors: "registerSourceEditor"
};
/** Registers at once, and again for each project until disposed. Kinds that the GUI lacks are left out. */
function startRegistration(scratch, runtime, definitions) {
	const { gui = {} } = scratch || {};
	const api = gui.blockEditors;
	if (!api || api.apiVersion !== 1) return void 0;
	const kinds = Object.keys(methods).filter((kind) => definitions[kind] && typeof api[methods[kind]] === "function");
	if (!kinds.length) return void 0;
	const events = runtime || {};
	const removers = [];
	let registered = false;
	let disposed = false;
	let between = false;
	const release = () => {
		registered = false;
		for (const remove of removers.splice(0).reverse()) remove();
	};
	const read = () => kinds.map((kind) => [methods[kind], definitions[kind]()]);
	const add = (groups) => {
		registered = true;
		try {
			for (const [method, group] of groups) for (const definition of group) {
				const remove = api[method](definition);
				if (typeof remove !== "function") throw new TypeError("Invalid block editor registration disposer.");
				removers.push(remove);
			}
		} catch (error) {
			release();
			throw error;
		}
	};
	const register = () => {
		if (!disposed && !registered) add(read());
	};
	const refresh = () => {
		if (disposed || between) return;
		const groups = read();
		release();
		add(groups);
	};
	const restore = () => {
		between = false;
		try {
			register();
		} catch (error) {
			console.error("Block editors were not registered again:", error);
		}
	};
	const suspend = () => {
		between = true;
		release();
	};
	const dispose = () => {
		if (disposed) return;
		disposed = true;
		if (events.off) {
			events.off("RUNTIME_DISPOSED", suspend);
			events.off("PROJECT_LOADED", restore);
		}
		release();
	};
	try {
		register();
		if (events.on) {
			events.on("RUNTIME_DISPOSED", suspend);
			events.on("PROJECT_LOADED", restore);
		}
	} catch (error) {
		dispose();
		throw error;
	}
	return {
		register,
		refresh,
		betweenProjects: () => between,
		dispose
	};
}
/**
* Registers fixed-input, JSON argument and source editors together, and again for each project,
* until disposed. An extension that does this itself must stop, or its editors are registered
* twice. Returns `undefined` when the GUI has none of the given kinds.
*/
function registerBlockEditors(scratch, runtime, definitions) {
	const registration = startRegistration(scratch, runtime, definitions);
	return registration && {
		refresh: registration.refresh,
		dispose: registration.dispose
	};
}
//#endregion
//#region src/call-result.ts
/** What a call rejects with. */
var CallFailure = class extends Error {
	constructor(code, message, options) {
		super(message, options);
		this.code = code;
		this.name = "CallFailure";
	}
};
async function resultOf(call) {
	try {
		return {
			ok: true,
			value: await call()
		};
	} catch (error) {
		return {
			ok: false,
			code: error instanceof CallFailure ? error.code : "CALL_FAILED",
			message: error instanceof Error ? error.message : String(error)
		};
	}
}
//#endregion
//#region src/function-id.ts
var KEY = /^([0-9a-f]{32}):(.*)$/su;
var isFunctionId = (value) => typeof value === "string" && /^[0-9a-f]{32}$/u.test(value);
function newFunctionId() {
	return Array.from(globalThis.crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
/** How to name a function where one is called: by its id when it has one. */
var functionKey = ({ id, name }) => id === void 0 ? name : `${id}:${name}`;
/** Null for a plain name. A name with a colon cannot be taken for one, as names without an id have none. */
function readFunctionKey(text) {
	const found = KEY.exec(text);
	return found && {
		id: found[1],
		name: found[2]
	};
}
//#endregion
//#region src/anonymous-id.ts
/** Attributes of mutations are kept in lower case. */
var ATTRIBUTE = "functionid";
var ID = /^[0-9a-f]{16}$/u;
/** Clones share the blocks of their sprite, and so this. */
var known = /* @__PURE__ */ new WeakMap();
function knownOf(container) {
	let found = known.get(container);
	if (!found) known.set(container, found = {
		blocks: /* @__PURE__ */ new Map(),
		ids: /* @__PURE__ */ new Map()
	});
	return found;
}
var readId = ({ mutation }) => {
	const id = mutation?.[ATTRIBUTE];
	return typeof id === "string" && ID.test(id) ? id : void 0;
};
var blockOf = ({ _blocks }, id) => id !== void 0 && Object.hasOwn(_blocks, id) ? _blocks[id] : void 0;
/** The id of the function in this block. A block without one, or with that of another block, is given one. */
function anonymousFunctionIdOf(block, container) {
	const { blocks, ids } = knownOf(container);
	const saved = readId(block);
	let id = saved ?? ids.get(block.id) ?? digest(block, container, 0);
	for (let attempt = 1; isTaken(id); attempt++) id = digest(block, container, attempt);
	blocks.set(id, block.id);
	ids.set(block.id, id);
	if (id !== saved) block.mutation = {
		...typeof block.mutation === "object" && block.mutation !== null ? block.mutation : {
			tagName: "mutation",
			children: []
		},
		[ATTRIBUTE]: id
	};
	return id;
	function isTaken(wanted) {
		const holder = blocks.get(wanted);
		if (holder === void 0 || holder === block.id) return false;
		const other = blockOf(container, holder);
		return other !== void 0 && readId(other) === wanted;
	}
}
/** Gives every function without a name its id, so that the project is saved with them. */
function identifyAnonymousFunctions(targets, opcode) {
	for (const { isOriginal, blocks } of targets) {
		if (isOriginal === false) continue;
		for (const block of Object.values(blocks._blocks)) if (block.opcode === opcode) anonymousFunctionIdOf(block, blocks);
	}
}
function findAnonymousFunction(id, container, opcode) {
	const isIt = (block) => block?.opcode === opcode && anonymousFunctionIdOf(block, container) === id;
	const last = blockOf(container, knownOf(container).blocks.get(id));
	return isIt(last) ? last : Object.values(container._blocks).find(isIt);
}
/** Two hashes of 32 bits. This tells functions apart, it does not protect anything. */
function digest(block, container, attempt) {
	const text = JSON.stringify([
		attempt,
		block.id,
		content(block, container)
	]);
	let a = 3735928559;
	let b = 1103547991;
	for (let index = 0; index < text.length; index++) {
		const code = text.charCodeAt(index);
		a = Math.imul(a ^ code, 2654435761);
		b = Math.imul(b ^ code, 1597334677);
	}
	a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909);
	b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
	return [a, b].map((part) => (part >>> 0).toString(16).padStart(8, "0")).join("");
}
/** What the block and those in it say, without their ids. */
function content(block, container) {
	const inside = (id) => {
		const stack = [];
		for (let at = blockOf(container, id ?? void 0); at; at = blockOf(container, at.next ?? void 0)) stack.push(content(at, container));
		return stack;
	};
	return [
		block.opcode,
		Object.entries(block.fields ?? {}).map(([name, { value }]) => [name, value]),
		Object.entries(block.inputs ?? {}).map(([name, input]) => [name, inside(input.block)])
	];
}
//#endregion
//#region src/block-literals.ts
function readLiteralInput(block, blocks, inputName) {
	const input = block.inputs?.[inputName];
	if (!input) throw new Error(`${inputName} is missing`);
	if (input.block && input.block !== input.shadow) throw new Error(`${inputName} must be literal text, not a reporter block`);
	const shadowId = input.shadow ?? input.block;
	const shadow = shadowId ? blocks[shadowId] : void 0;
	const field = shadow?.fields ? Object.values(shadow.fields)[0] : void 0;
	if (!field) throw new Error(`${inputName} is missing`);
	return String(field.value ?? "");
}
function readOptionalLiteralInput(block, blocks, inputName) {
	if (!block.inputs?.[inputName]) return void 0;
	return readLiteralInput(block, blocks, inputName);
}
/** Reads a dropdown that does not accept reporters; the VM stores it as a field on the block. */
function readMenuField(block, fieldName) {
	const field = block.fields?.[fieldName];
	if (!field) throw new Error(`${fieldName} is missing`);
	return String(field.value ?? "");
}
/**
* The blocks stacked under `block`, in order. Shadow blocks are skipped, and a `next` chain that
* loops or leaves the container stops the walk instead of hanging.
*/
function stackBelow(block, blocks) {
	const stack = [];
	const seen = /* @__PURE__ */ new Set([block.id]);
	let nextId = block.next ?? null;
	while (nextId) {
		if (seen.has(nextId)) break;
		seen.add(nextId);
		const next = blocks[nextId];
		if (!next) break;
		if (next.shadow !== true) stack.push(next);
		nextId = next.next ?? null;
	}
	return stack;
}
//#endregion
//#region src/schema-validator.ts
/**
* A small JSON Schema validator for function arguments and returns. It interprets the schema at run time and
* never generates code, so it also works where `eval` is unavailable (for example Cloudflare Workers).
*
* Supported keywords: type, properties, required, additionalProperties (boolean), items, enum,
* const, minimum, maximum, minLength, maxLength, minItems, maxItems. Other keywords, such as
* description and title, are ignored.
*
* `x-function` marks a value that must be a function. Only its form is checked here; whether a given function
* fits needs the functions of the project, see `function-reference.ts`.
*/
var FUNCTION_TYPE_KEYWORD = "x-function";
function validateAgainstSchema(value, schema, path = "$") {
	const rule = asRecord$4(schema);
	if (!rule) throw new Error(`${path} must be a JSON Schema object`);
	assertSchemaNode(rule, path);
	return validateValue(value, rule, path);
}
/** Reject malformed schemas before a function definition or call can use them. */
function validateSchemaDefinition(schema, label = "schema") {
	const rule = asRecord$4(schema);
	if (!rule) throw new Error(`${label} must be a JSON object`);
	assertSchemaNode(rule, label);
}
function validateValue(value, rule, path) {
	const errors = [];
	if (rule.type !== void 0) {
		const types = Array.isArray(rule.type) ? rule.type : [rule.type];
		if (!types.some((type) => matchesType(value, type))) return [`${path} must be ${types.join(" or ")}`];
	}
	if (Array.isArray(rule.enum) && !rule.enum.some((candidate) => deepEqual$1(candidate, value))) errors.push(`${path} must be one of ${rule.enum.map((item) => JSON.stringify(item)).join(", ")}`);
	if ("const" in rule && !deepEqual$1(rule.const, value)) errors.push(`${path} must be ${JSON.stringify(rule.const)}`);
	if (typeof value === "number") {
		if (typeof rule.minimum === "number" && value < rule.minimum) errors.push(`${path} must be >= ${rule.minimum}`);
		if (typeof rule.maximum === "number" && value > rule.maximum) errors.push(`${path} must be <= ${rule.maximum}`);
	}
	if (typeof value === "string") {
		const length = [...value].length;
		if (typeof rule.minLength === "number" && length < rule.minLength) errors.push(`${path} must have at least ${rule.minLength} characters`);
		if (typeof rule.maxLength === "number" && length > rule.maxLength) errors.push(`${path} must have at most ${rule.maxLength} characters`);
	}
	if (Array.isArray(value)) {
		if (typeof rule.minItems === "number" && value.length < rule.minItems) errors.push(`${path} must have at least ${rule.minItems} items`);
		if (typeof rule.maxItems === "number" && value.length > rule.maxItems) errors.push(`${path} must have at most ${rule.maxItems} items`);
		if (rule.items !== void 0) value.forEach((item, index) => errors.push(...validateValue(item, rule.items, `${path}[${index}]`)));
	}
	const object = asRecord$4(value);
	if (object) {
		const properties = asRecord$4(rule.properties) ?? {};
		if (Array.isArray(rule.required)) {
			for (const name of rule.required) if (typeof name === "string" && !Object.hasOwn(object, name)) errors.push(`${path}.${name} is required`);
		}
		for (const [name, child] of Object.entries(object)) if (Object.hasOwn(properties, name)) errors.push(...validateValue(child, properties[name], `${path}.${name}`));
		else if (rule.additionalProperties === false) errors.push(`${path}.${name} is not allowed`);
	}
	return errors;
}
function assertSchemaNode(rule, path) {
	const validTypes = /* @__PURE__ */ new Set([
		"object",
		"array",
		"string",
		"number",
		"integer",
		"boolean",
		"null"
	]);
	if (rule.type !== void 0) {
		const types = Array.isArray(rule.type) ? rule.type : [rule.type];
		if (types.length === 0 || types.some((type) => typeof type !== "string" || !validTypes.has(type))) throw new Error(`${path}.type must be a supported JSON Schema type or non-empty type array`);
	}
	if (rule.properties !== void 0) {
		const properties = asRecord$4(rule.properties);
		if (!properties) throw new Error(`${path}.properties must be an object`);
		for (const [name, child] of Object.entries(properties)) {
			const childRule = asRecord$4(child);
			if (!childRule) throw new Error(`${path}.properties.${name} must be a JSON Schema object`);
			assertSchemaNode(childRule, `${path}.properties.${name}`);
		}
	}
	if (rule.required !== void 0 && (!Array.isArray(rule.required) || rule.required.some((name) => typeof name !== "string"))) throw new Error(`${path}.required must be an array of strings`);
	if (rule.additionalProperties !== void 0 && typeof rule.additionalProperties !== "boolean") throw new Error(`${path}.additionalProperties must be a boolean`);
	if (rule.items !== void 0) {
		const items = asRecord$4(rule.items);
		if (!items) throw new Error(`${path}.items must be a JSON Schema object`);
		assertSchemaNode(items, `${path}.items`);
	}
	const functionType = rule[FUNCTION_TYPE_KEYWORD];
	if (functionType !== void 0) {
		const label = `${path}.${FUNCTION_TYPE_KEYWORD}`;
		const signature = asRecord$4(functionType);
		if (!signature) throw new Error(`${label} must be an object with args and returns`);
		if (signature.args !== void 0 && !Array.isArray(signature.args)) throw new Error(`${label}.args must be an array of JSON Schema objects`);
		const parts = [...(signature.args ?? []).map((part, index) => [`args[${index}]`, part]), ...signature.returns === void 0 ? [] : [["returns", signature.returns]]];
		for (const [name, part] of parts) validateSchemaDefinition(part, `${label}.${name}`);
	}
	if (rule.enum !== void 0 && (!Array.isArray(rule.enum) || rule.enum.length === 0)) throw new Error(`${path}.enum must be a non-empty array`);
	for (const keyword of ["minimum", "maximum"]) if (rule[keyword] !== void 0 && (typeof rule[keyword] !== "number" || !Number.isFinite(rule[keyword]))) throw new Error(`${path}.${keyword} must be a finite number`);
	for (const keyword of [
		"minLength",
		"maxLength",
		"minItems",
		"maxItems"
	]) {
		const value = rule[keyword];
		if (value !== void 0 && (typeof value !== "number" || !Number.isInteger(value) || value < 0)) throw new Error(`${path}.${keyword} must be a non-negative integer`);
	}
	if (typeof rule.minimum === "number" && typeof rule.maximum === "number" && rule.minimum > rule.maximum) throw new Error(`${path}.minimum cannot exceed maximum`);
	if (typeof rule.minLength === "number" && typeof rule.maxLength === "number" && rule.minLength > rule.maxLength) throw new Error(`${path}.minLength cannot exceed maxLength`);
	if (typeof rule.minItems === "number" && typeof rule.maxItems === "number" && rule.minItems > rule.maxItems) throw new Error(`${path}.minItems cannot exceed maxItems`);
}
function matchesType(value, type) {
	switch (type) {
		case "object": return asRecord$4(value) !== null;
		case "array": return Array.isArray(value);
		case "string": return typeof value === "string";
		case "number": return typeof value === "number" && Number.isFinite(value);
		case "integer": return typeof value === "number" && Number.isInteger(value);
		case "boolean": return typeof value === "boolean";
		case "null": return value === null;
		default: return false;
	}
}
function deepEqual$1(left, right) {
	return JSON.stringify(left) === JSON.stringify(right);
}
function asRecord$4(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
//#endregion
//#region src/call-inputs.ts
/**
* The saved shape of a `call` block that has one input per argument.
*
* Every such block has the same opcode. What it calls, and which input holds which argument, travels
* in the block's own mutation (`mutation.blockInfo`), so a project keeps working and keeps its shape
* without looking at the function definition.
*/
var PARAMETER_TYPES = [
	"number",
	"integer",
	"string",
	"boolean",
	"function"
];
/**
* The shape for calling a function, or null when a block cannot express it yet: every argument must
* be required and a function or of a single number, integer, string, or boolean type.
*/
function callShapeOf(definition) {
	const schema = asRecord$3(definition.parameters);
	if (!schema || schema.type !== "object") return null;
	const properties = Object.entries(asRecord$3(schema.properties) ?? {});
	const required = new Set(Array.isArray(schema.required) ? schema.required : []);
	if (required.size !== properties.length) return null;
	const parameters = [];
	for (const [name, rule] of properties) {
		const type = asRecord$3(rule)?.["x-function"] === void 0 ? asRecord$3(rule)?.type : "function";
		if (!required.has(name) || !isParameterType(type)) return null;
		parameters.push({
			input: inputName(parameters.length),
			name,
			type
		});
	}
	return {
		...definition.id === void 0 ? {} : { id: definition.id },
		name: definition.name,
		parameters
	};
}
/** Inputs are named by position: an argument name can be any JSON key. */
var inputName = (index) => `ARG${index + 1}`;
/** Block text such as `call add a [ARG1] b [ARG2]`. `after` is for languages with words after the name. */
function callBlockText(shape, before, after = "") {
	return [...[
		before,
		label(shape.name),
		...after ? [after] : []
	], ...shape.parameters.map(({ input, name }) => `${label(name)} [${input}]`)].join(" ");
}
/** The `mutation.blockInfo` of the running dynamic block. */
function savedBlockInfo(args, util) {
	return asRecord$3((asRecord$3(args.mutation) ?? mutationOnStack(util))?.blockInfo);
}
/** Reads the shape of the running block, or null when the block carries none. */
function readCallShape(args, util) {
	const saved = asRecord$3(savedBlockInfo(args, util)?.namedFunction);
	if (!saved || typeof saved.name !== "string" || !Array.isArray(saved.parameters)) return null;
	const parameters = [];
	for (const entry of saved.parameters) {
		const parameter = asRecord$3(entry);
		if (typeof parameter?.input !== "string" || typeof parameter.name !== "string" || !isParameterType(parameter.type)) return null;
		parameters.push({
			input: parameter.input,
			name: parameter.name,
			type: parameter.type
		});
	}
	return {
		...isFunctionId(saved.id) ? { id: saved.id } : {},
		name: saved.name,
		parameters
	};
}
/** Builds the arguments object. A value that does not fit its type is kept, so validation reports it. */
function collectArguments(shape, args, cast, reference) {
	return Object.fromEntries(shape.parameters.map(({ input, name, type }) => [name, type === "function" ? readFunctionRef(args[input]) ?? reference(cast.toString(args[input] ?? "")) : convert$1(args[input], type, cast)]));
}
function convert$1(value, type, cast) {
	switch (type) {
		case "number":
		case "integer": return typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : value;
		case "boolean": return cast.toBoolean(value ?? false);
		case "string": return cast.toString(value ?? "");
	}
}
function mutationOnStack(util) {
	const thread = util?.thread;
	const blockId = thread?.peekStack?.();
	const blocks = (thread?.blockContainer ?? thread?.target?.blocks)?._blocks;
	return blockId ? asRecord$3(blocks?.[blockId]?.mutation) : null;
}
/** Block text treats `[NAME]` as an input and `%1` as a placeholder; a name must be neither. */
function label(text) {
	return text.replaceAll("[", "［").replaceAll("]", "］").replaceAll("%", "％");
}
function isParameterType(type) {
	return PARAMETER_TYPES.includes(type);
}
function asRecord$3(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
//#endregion
//#region src/definition-block.ts
/**
* The `define` hat that shows its arguments as blocks, and those argument blocks.
*
* Both are dynamic blocks. The hat keeps everything a `define function` hat has inputs for in its own
* mutation (`mutation.blockInfo.namedDefinition`), and its text and inputs are made from that. Each
* input holds an argument block as a shadow; an editor that copies it when dragged, as it does with the
* arguments of a custom block, gives the script its value blocks.
*/
/** The arguments a hat shows: every property of the schema, whatever its type. */
function definitionArguments(schema) {
	const properties = asRecord$2(schema?.properties) ?? {};
	return Object.entries(properties).map(([name, rule], index) => ({
		input: inputName(index),
		name,
		boolean: asRecord$2(rule)?.type === "boolean"
	}));
}
/**
* The new name of each renamed argument, for an edit that did not follow the names. Only a name that gave way
* to a new one in the same place, with every other argument staying where it was, counts as renamed.
*/
function renamedArguments(before, after) {
	if (before.length !== after.length) return [];
	const changed = before.flatMap((from, index) => from === after[index] ? [] : [[from, after[index]]]);
	return changed.some(([from, to]) => after.includes(from) || before.includes(to)) ? [] : changed;
}
/** What the form knows about renamed arguments, kept for the blocks that call the function. */
var ArgumentRenames = class {
	constructor() {
		this.known = /* @__PURE__ */ new Map();
	}
	note(name, before, after, renames) {
		this.known.set(this.key(name, before, after), renames);
	}
	/** From the last edit in the form between these arguments, or else from their places. */
	find(name, before, after) {
		return this.known.get(this.key(name, before, after)) ?? renamedArguments(before, after);
	}
	/** A call may list the arguments in another order than the definition. */
	key(name, before, after) {
		return JSON.stringify([
			name,
			[...before].sort(),
			[...after].sort()
		]);
	}
};
/** Block text such as `define add [ARG1] [ARG2]`. `after` is for languages with words after the name. */
function definitionBlockText(name, parameters, before, after = "") {
	return [
		before,
		label(name),
		...parameters.map(({ input }) => `[${input}]`),
		...after ? [after] : []
	].join(" ");
}
/** The definition values in a block's mutation, or null when it has none, such as a `define function` hat. */
function readDefinitionValues(mutation) {
	const saved = asRecord$2(asRecord$2(asRecord$2(mutation)?.blockInfo)?.namedDefinition);
	if (!saved) return null;
	const text = (key) => typeof saved[key] === "string" ? saved[key] : "";
	return {
		...isFunctionId(saved.id) ? { id: saved.id } : {},
		name: text("name"),
		scope: saved.scope === "sprite" ? "sprite" : "global",
		description: text("description"),
		schema: text("schema"),
		returns: text("returns"),
		exportAs: saved.exportAs === "tool" ? "tool" : "none",
		runMode: saved.runMode === "frames" ? "frames" : "instant"
	};
}
/** The function the running hat defines. */
function readRunningDefinition(args, util) {
	const own = asRecord$2(savedBlockInfo(args, util)?.namedDefinition);
	if (typeof own?.name === "string") return own.name;
	const thread = util?.thread;
	return readDefinitionValues((thread?.topBlock ? thread.target?.blocks._blocks[thread.topBlock] : void 0)?.mutation)?.name ?? null;
}
/** The argument the running argument block stands for. */
function readArgumentName(args, util) {
	const name = savedBlockInfo(args, util)?.argumentName;
	return typeof name === "string" ? name : null;
}
/** XML of a hat with its argument blocks, as the palette and an editor take it. */
function definitionBlockXml(hat, parameters) {
	const mutation = (info) => `<mutation blockInfo="${escapeXml(JSON.stringify(info))}"></mutation>`;
	const values = parameters.map(({ input, type, info }) => `<value name="${escapeXml(input)}"><shadow type="${escapeXml(type)}">${mutation(info)}</shadow></value>`);
	return `<block type="${escapeXml(hat.type)}">${mutation(hat.info)}${values.join("")}</block>`;
}
function escapeXml(text) {
	return text.replace(/[<>&'"]/gu, (character) => `&#${character.charCodeAt(0)};`);
}
function asRecord$2(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
//#endregion
//#region src/function-registry.ts
var FUNCTION_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
var MAX_DESCRIPTION_LENGTH = 1024;
/**
* Reads every `define function` hat in the project. NAME, DESCRIPTION, and SCHEMA are part of the
* tool contract sent to the model before any script runs, so they must be literal text.
*/
function scanFunctionDefinitions(targets, hatOpcode, options = {}) {
	const scanned = [];
	const errors = [];
	for (const target of targets) {
		if (target.isOriginal === false) continue;
		const targetName = target.getName?.() ?? (target.isStage ? "Stage" : "sprite");
		const blocks = target.blocks._blocks;
		for (const block of Object.values(blocks)) {
			if (!isHat(block, hatOpcode)) continue;
			const where = `${targetName} (block ${block.id})`;
			try {
				scanned.push({
					definition: readDefinition(block, blocks, targetName, target, options),
					where
				});
			} catch (error) {
				errors.push(`${where}: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
	}
	const functions = [];
	const globals = /* @__PURE__ */ new Map();
	for (const { definition, where } of scanned) {
		if (definition.scope !== "global" || definition.id !== void 0) continue;
		const previous = globals.get(definition.name);
		if (previous !== void 0) {
			errors.push(`${where}: function "${definition.name}" is already defined in ${previous}`);
			continue;
		}
		globals.set(definition.name, where);
		functions.push(definition);
	}
	const locals = /* @__PURE__ */ new Map();
	for (const { definition, where } of scanned) {
		if (definition.scope !== "sprite" || definition.id !== void 0) continue;
		const global = globals.get(definition.name);
		if (global !== void 0) {
			errors.push(`${where}: function "${definition.name}" is already defined for all sprites in ${global}`);
			continue;
		}
		const own = locals.get(definition.target) ?? /* @__PURE__ */ new Map();
		locals.set(definition.target, own);
		const previous = own.get(definition.name);
		if (previous !== void 0) {
			errors.push(`${where}: function "${definition.name}" is already defined in ${previous}`);
			continue;
		}
		own.set(definition.name, where);
		functions.push(definition);
	}
	const tools = new Set(functions.filter(({ exportAs }) => exportAs === "tool").map(({ name }) => name));
	for (const { definition, where } of scanned) {
		if (definition.id === void 0) continue;
		const { name, target, exportAs } = definition;
		if (functions.some((other) => other.target === target && other.name === name) || exportAs === "tool" && tools.has(name)) {
			errors.push(`${where}: function "${name}" is already defined`);
			continue;
		}
		if (exportAs === "tool") tools.add(name);
		functions.push(definition);
	}
	functions.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
	return {
		functions,
		errors
	};
}
/**
* Writes `SCOPE = global` into `define function` hats saved before SCOPE existed, so the stored
* value matches what the block shows (the menu's first choice) and a change made on the block is
* kept: the VM ignores a change to a field the block does not have. Each sprite is checked once;
* pass the same `checked` set every time.
*/
function upgradeLegacyScopes(targets, hatOpcode, checked) {
	return fillMissingField(targets, hatOpcode, checked, "SCOPE", "global");
}
/** Writes `RUN = instant` into hats saved before RUN existed, as `upgradeLegacyScopes` does for SCOPE. */
function upgradeLegacyRunModes(targets, hatOpcode, checked) {
	return fillMissingField(targets, hatOpcode, checked, "RUN", "instant");
}
function fillMissingField(targets, hatOpcode, checked, name, value) {
	let upgraded = 0;
	for (const target of targets) {
		if (target.isOriginal === false || checked.has(target)) continue;
		checked.add(target);
		for (const block of Object.values(target.blocks._blocks)) {
			if (block.opcode !== hatOpcode || block.topLevel === false || block.fields?.[name]) continue;
			block.fields = {
				...block.fields,
				[name]: {
					name,
					value
				}
			};
			upgraded += 1;
		}
	}
	return upgraded;
}
/**
* Whether naming the hat `blockId` of `target` as `name` with `scope` would clash with another
* `define function` hat, under the same rules as `scanFunctionDefinitions`: a global name is unique
* in the project, and a sprite name is unique in its sprite and differs from every global name.
* Hats whose NAME is not literal text are not compared.
*/
function hasNameConflict(targets, hatOpcode, candidate) {
	const name = candidate.name.trim();
	const ownHat = candidate.target.blocks._blocks[candidate.blockId];
	const hasId = readDefinitionValues(ownHat?.mutation)?.id !== void 0;
	for (const target of targets) {
		if (target.isOriginal === false) continue;
		const blocks = target.blocks._blocks;
		for (const block of Object.values(blocks)) {
			if (!isHat(block, hatOpcode) || block.id === candidate.blockId) continue;
			let other;
			let otherScope;
			try {
				({name: other, scope: otherScope} = readHat(block, blocks));
				other = other.trim();
			} catch {
				continue;
			}
			if (other !== name) continue;
			if ((hasId || readDefinitionValues(block.mutation)?.id !== void 0) && !sameSprite(target, candidate.target)) continue;
			if (candidate.scope === "global" || otherScope === "global" || sameSprite(target, candidate.target)) return true;
		}
	}
	return false;
}
/** True when both are the same sprite: the original, one of its clones, or the stage itself. */
function sameSprite(left, right) {
	return left === right || left.sprite !== void 0 && left.sprite === right.sprite;
}
/**
* Finds the function a call names. A caller's own sprite function runs as the caller (a clone runs it
* as itself, as with a custom block); a global function runs as the sprite or stage that defines it.
* Without a caller (a call from outside the project), only global functions are visible.
*/
function resolveFunction(functions, name, caller) {
	const key = readFunctionKey(name);
	if (key) {
		const found = functions.find(({ id }) => id === key.id);
		if (!found) return void 0;
		if (found.scope === "global") return {
			definition: found,
			runAs: found.target
		};
		return caller && sameSprite(found.target, caller) ? {
			definition: found,
			runAs: caller
		} : void 0;
	}
	if (caller) {
		const own = functions.find((definition) => definition.scope === "sprite" && definition.name === name && sameSprite(definition.target, caller));
		if (own) return {
			definition: own,
			runAs: caller
		};
	}
	const globals = functions.filter((definition) => definition.scope === "global" && definition.name === name);
	const global = globals.find(({ id, target }) => id === void 0 || caller && sameSprite(target, caller)) ?? (globals.length === 1 ? globals[0] : void 0);
	return global ? {
		definition: global,
		runAs: global.target
	} : void 0;
}
/** Functions a script of `caller` can call: its sprite's own functions, then the global ones. */
function visibleFunctions(functions, caller) {
	return functions.filter((definition) => definition.scope === "global" || caller !== void 0 && sameSprite(definition.target, caller));
}
function toFunctionTools(functions) {
	return functions.filter((definition) => definition.exportAs === "tool").map((definition) => ({
		type: "function",
		name: definition.name,
		description: definition.description,
		parameters: definition.parameters
	}));
}
function readDefinition(block, blocks, targetName, target, options) {
	const values = readHat(block, blocks);
	const name = values.name.trim();
	const stored = readDefinitionValues(block.mutation);
	const id = stored?.id;
	if (id !== void 0 && name === "") throw new Error("a function needs a name");
	if ((id === void 0 || stored?.exportAs === "tool") && !FUNCTION_NAME_PATTERN.test(name)) throw new Error("function name must be 1-64 letters, digits, \"_\" or \"-\"");
	const description = readHatText(block, blocks, "DESCRIPTION", "description").trim();
	if (description.length > 1024) throw new Error(`description must be at most ${MAX_DESCRIPTION_LENGTH} characters`);
	const parameters = parseSchema(readHatText(block, blocks, "SCHEMA", "schema"), "args schema", true, options);
	const returnsText = stored ? stored.returns : readOptionalLiteralInput(block, blocks, "RETURNS");
	const returns = returnsText === void 0 || returnsText.trim() === "" ? void 0 : parseSchema(returnsText, "returns schema", false, options);
	const exportAs = (stored?.exportAs ?? String(block.fields?.EXPORT?.value ?? "none")) === "tool" ? "tool" : "none";
	if (exportAs === "tool" && description.length === 0) throw new Error("a function exported as a tool needs a description");
	if (exportAs === "tool" && hasFunctionType(parameters)) throw new Error("a function exported as a tool cannot take a function as an argument");
	const { scope } = values;
	if (exportAs === "tool" && scope !== "global") throw new Error("a function exported as a tool must be for all sprites");
	return {
		...id === void 0 ? {} : { id },
		name,
		scope,
		description,
		parameters,
		...returns ? { returns } : {},
		exportAs,
		runMode: stored?.runMode ?? readRunMode(block),
		targetName,
		target,
		blockId: block.id
	};
}
function isHat(block, hatOpcode) {
	return block.topLevel !== false && (typeof hatOpcode === "string" ? block.opcode === hatOpcode : hatOpcode.includes(block.opcode));
}
/** A hat that shows its arguments keeps its values in the mutation; `define function` in its inputs. */
function readHatText(block, blocks, input, key) {
	return readDefinitionValues(block.mutation)?.[key] ?? readLiteralInput(block, blocks, input);
}
function readHat(block, blocks) {
	return {
		name: readHatText(block, blocks, "NAME", "name"),
		scope: readDefinitionValues(block.mutation)?.scope ?? readScope(block)
	};
}
/** RUN is a menu field, absent from hats saved before it existed. */
function readRunMode(block) {
	const value = block.fields?.RUN?.value;
	if (value === void 0 || value === null || value === "instant") return "instant";
	if (value === "frames") return "frames";
	throw new Error(`unknown run mode "${String(value)}"`);
}
/** SCOPE is a menu field. Hats saved before it existed have none and keep their global meaning. */
function readScope(block) {
	const value = block.fields?.SCOPE?.value;
	if (value === void 0 || value === null || value === "global") return "global";
	if (value === "sprite") return "sprite";
	throw new Error(`unknown function scope "${String(value)}"`);
}
/**
* SCHEMA and RETURNS hold either JSON Schema text or, when the consumer supports it, the name of a
* `define schema` hat. Text that is not JSON is treated as a name, so existing JSON projects are
* unaffected.
*/
function parseSchema(text, label, requireObjectType, options) {
	let value;
	try {
		value = JSON.parse(text);
	} catch {
		if (options.resolveSchema) return resolveNamed(text, label, requireObjectType, options.resolveSchema);
		throw new Error(`${label} must be valid JSON`);
	}
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label} must be a JSON object`);
	const schema = value;
	if (requireObjectType && schema.type !== "object") throw new Error("args schema must have \"type\": \"object\"");
	validateSchemaDefinition(schema, label);
	return schema;
}
function resolveNamed(text, label, requireObjectType, resolveSchema) {
	const schema = resolveSchema(text, label);
	if (requireObjectType && schema.type !== "object") throw new Error("args schema must have \"type\": \"object\"");
	validateSchemaDefinition(schema, label);
	return schema;
}
//#endregion
//#region src/anonymous-functions.ts
/**
* Functions without a name, written where they are used.
*
* The block holds the script of the function and reports a function value for it, like the `function`
* block does for a named one: `{"$function": "#<id>", "sprite": "Cat"}`. A name never contains `#`,
* so the two cannot be confused. The value stands for the block, not for a copy of its script: it is
* found again by the id it keeps (see `anonymous-id.ts`) on every call, and stops working when the block is deleted.
* What the script reads from the functions around it is in the value too; see `closures.ts`.
*/
var PREFIX$1 = "#";
/** The input with the script of the function. */
var ANONYMOUS_BODY = "SUBSTACK";
/** Stands in messages where another function has its name. */
var SHOWN_NAME = "anonymous function";
var anonymousFunctionId = (name) => name.startsWith(PREFIX$1) ? name.slice(1) : null;
/** What `$function` holds in the value of the function with this id. */
var anonymousReferenceName = (id) => PREFIX$1 + id;
/** The arguments of the block, typed as `x, y`. */
function anonymousParameters(block, blocks) {
	const names = readLiteralInput(block, blocks, "PARAMETERS").split(/[,、，]/u).map((name) => name.trim()).filter((name) => name !== "");
	const repeated = names.find((name, index) => names.indexOf(name) !== index);
	if (repeated !== void 0) throw new Error(`An anonymous function has two arguments called ${repeated}.`);
	return names;
}
var nameOf = (target) => target.getName?.() ?? (target.isStage ? "Stage" : "sprite");
/** Throws when the arguments cannot be read. */
function readAnonymousFunction(target, block) {
	const blocks = target.blocks._blocks;
	return {
		name: SHOWN_NAME,
		scope: "sprite",
		description: "",
		parameters: {
			type: "object",
			properties: Object.fromEntries(anonymousParameters(block, blocks).map((name) => [name, {}]))
		},
		exportAs: "none",
		runMode: "instant",
		targetName: nameOf(target),
		target,
		blockId: block.id,
		anonymous: {
			id: anonymousFunctionIdOf(block, target.blocks),
			firstBlockId: block.inputs?.["SUBSTACK"]?.block ?? null
		}
	};
}
/**
* Finds the function by its value. Any sprite that was given the value can call it. It runs as the sprite
* that holds the block, or as the caller when that is a clone of the same sprite.
*/
function resolveAnonymousFunction(targets, opcode, id, sprite, caller) {
	for (const target of targets) {
		if (target.isOriginal === false) continue;
		if (sprite !== void 0 && nameOf(target) !== sprite) continue;
		const block = findAnonymousFunction(id, target.blocks, opcode);
		if (!block) continue;
		return {
			definition: readAnonymousFunction(target, block),
			runAs: caller && sameSprite(target, caller) ? caller : target
		};
	}
}
/**
* The anonymous function block that is running. Compiled code puts the id of this very block on the stack.
* The interpreter leaves the statement there, which may hold several of these blocks; its arguments
* object, one per block, then tells them apart.
*/
function runningAnonymousBlock(args, util, opcode) {
	const thread = util?.thread;
	const container = thread?.target?.blocks;
	const running = thread?.peekStack?.();
	if (!container || !running) return void 0;
	const blocks = container._blocks;
	const found = [];
	const visit = (id) => {
		const block = id ? blocks[id] : void 0;
		if (!block) return;
		if (block.opcode === opcode) found.push(block);
		for (const [name, input] of Object.entries(block.inputs ?? {})) if (!name.startsWith("SUBSTACK")) visit(input.block);
	};
	visit(running);
	if (found.length < 2 || blocks[running]?.opcode === opcode) return found[0];
	const cached = container._cache?._executeCached;
	return found.find(({ id }) => cached?.[id]?._argValues === args);
}
//#endregion
//#region src/function-reference.ts
/**
* Functions as values.
*
* A function value is a reference, `{"$function": "add"}`, so it can be kept in a variable, a list, or a
* saved project as JSON text. A reference to a function of one sprite also names that sprite, because
* another sprite may have a different function of the same name. What a function takes and returns is
* read from its definition, never from the reference.
*
* JSON Schema has no type for functions. A schema says that a value must be one with the keyword
* `x-function`, which validators that do not know it ignore:
*
*   {"x-function": {"args": [{"type": "number"}], "returns": {"type": "number"}}}
*
* `args` is a list because functions are matched by position: `compare(a, b)` and `compare(x, y)` fit
* the same signature.
*/
function toFunctionRef(definition) {
	if (definition.anonymous) return {
		$function: anonymousReferenceName(definition.anonymous.id),
		sprite: definition.targetName
	};
	if (definition.id !== void 0) return { $function: functionKey(definition) };
	return definition.scope === "global" ? { $function: definition.name } : {
		$function: definition.name,
		sprite: definition.targetName
	};
}
/** Reads a reference from JSON or from its text; null for anything else, such as a plain function name. */
function readFunctionRef(value) {
	let candidate = value;
	if (typeof value === "string") {
		if (!value.trimStart().startsWith("{")) return null;
		try {
			candidate = JSON.parse(value);
		} catch {
			return null;
		}
	}
	const { $function: name, sprite, with: kept } = asRecord$1(candidate) ?? {};
	if (typeof name !== "string" || sprite !== void 0 && typeof sprite !== "string") return null;
	const captured = readCaptured(kept);
	return {
		$function: name,
		...sprite === void 0 ? {} : { sprite },
		...captured ? { with: captured } : {}
	};
}
function readCaptured(value) {
	const { args, item, awaited, scope } = asRecord$1(value) ?? {};
	const named = asRecord$1(args);
	const variables = asRecord$1(scope);
	const loop = Array.isArray(item) && typeof item[1] === "number" ? [item[0], item[1]] : void 0;
	const settled = readAwaited(awaited);
	return named || loop || settled || variables ? {
		...named ? { args: named } : {},
		...loop ? { item: loop } : {},
		...settled ? { awaited: settled } : {},
		...variables ? { scope: variables } : {}
	} : void 0;
}
function readAwaited(value) {
	const record = asRecord$1(value);
	if (!record) return void 0;
	if (typeof record.error === "string") return { error: record.error };
	return Object.hasOwn(record, "value") ? { value: record.value } : void 0;
}
/** As `resolveFunction`, for a reference: it never finds another sprite's function of the same name. */
function resolveFunctionRef(functions, ref, caller) {
	if (ref.sprite !== void 0) {
		const own = functions.find((definition) => definition.scope === "sprite" && definition.name === ref.$function && definition.targetName === ref.sprite);
		if (own) return caller && sameSprite(own.target, caller) ? {
			definition: own,
			runAs: caller
		} : void 0;
	}
	const found = resolveFunction(functions, ref.$function, readFunctionKey(ref.$function) ? caller : void 0);
	return found && (ref.sprite === void 0 || found.definition.targetName === ref.sprite) ? found : void 0;
}
/** Turns arguments given as a list into named ones, in the order of the definition. Extra ones are dropped. */
function namedArguments(args, { parameters }) {
	const names = Object.keys(asRecord$1(parameters.properties) ?? {});
	if (!Array.isArray(args) || names.length === 0 && args.length > 0) return args;
	return Object.fromEntries(names.slice(0, args.length).map((name, index) => [name, args[index]]));
}
/** Whether a schema asks for a function anywhere. */
function hasFunctionType(schema) {
	const rule = asRecord$1(schema);
	if (!rule) return false;
	return rule["x-function"] !== void 0 || hasFunctionType(rule.items) || Object.values(asRecord$1(rule.properties) ?? {}).some(hasFunctionType);
}
/**
* Checks every function inside a value against the signature its schema asks for. `resolve` finds a
* function as the script that receives the value would.
*/
function checkFunctionValues(value, schema, resolve, path = "$") {
	const expected = asRecord$1(schema[FUNCTION_TYPE_KEYWORD]);
	if (expected) {
		const ref = readFunctionRef(typeof value === "string" ? null : value);
		if (!ref) return [`${path} must be a function, such as {"$function":"add"}`];
		const definition = resolve(ref);
		if (typeof definition === "string") return [`${path}: ${definition}`];
		const issue = signatureIssue(signatureOf$1(definition), expected);
		return issue ? [`${path}: function ${definition.name} does not fit: ${issue}`] : [];
	}
	if (Array.isArray(value)) {
		const items = asRecord$1(schema.items);
		return items ? value.flatMap((item, index) => checkFunctionValues(item, items, resolve, `${path}[${index}]`)) : [];
	}
	const object = asRecord$1(value);
	const properties = asRecord$1(schema.properties);
	if (!object || !properties) return [];
	return Object.entries(properties).flatMap(([name, rule]) => Object.hasOwn(object, name) ? checkFunctionValues(object[name], rule, resolve, `${path}.${name}`) : []);
}
function signatureOf$1({ parameters, returns, anonymous }) {
	const required = Array.isArray(parameters.required) ? parameters.required : [];
	return {
		parameters: Object.entries(asRecord$1(parameters.properties) ?? {}).map(([name, schema]) => ({
			name,
			schema,
			required: required.includes(name)
		})),
		returns,
		undeclared: anonymous !== void 0
	};
}
function signatureOfType(type) {
	return {
		parameters: (type.args ?? []).map((schema, index) => ({
			name: String(index + 1),
			schema,
			required: true
		})),
		returns: asRecord$1(type.returns) ?? void 0
	};
}
/** Why a function cannot be used where `expected` is asked for, or null when nothing speaks against it. */
function signatureIssue(actual, expected) {
	const given = expected.args;
	if (given) {
		const missing = actual.parameters.slice(given.length).filter(({ required }) => required);
		if (missing.length > 0) return `it is given ${given.length} argument${given.length === 1 ? "" : "s"}, but also needs ${missing.map(({ name }) => name).join(", ")}`;
		for (const [index, { name, schema }] of actual.parameters.slice(0, given.length).entries()) {
			const issue = typeIssue(given[index], schema, `argument ${name}`, false);
			if (issue) return issue;
		}
	}
	const returns = asRecord$1(expected.returns);
	return returns && !actual.undeclared ? typeIssue(actual.returns ?? {}, returns, "its result", true) : null;
}
/**
* Why a value described by `from` may not suit `to`. Types are compared, not limits or allowed values.
* With `strict`, a type that `from` leaves out is an issue too, because nothing checks it later.
*/
function typeIssue(from, to, what, strict) {
	const wanted = asRecord$1(to[FUNCTION_TYPE_KEYWORD]);
	const offered = asRecord$1(from[FUNCTION_TYPE_KEYWORD]);
	if (wanted) {
		if (offered) {
			const issue = signatureIssue(signatureOfType(offered), wanted);
			return issue && `${what}: ${issue}`;
		}
		return from.type === void 0 && !strict ? null : `${what} must be declared as a function`;
	}
	if (to.type === void 0) return null;
	const fromTypes = offered ? ["object"] : typesOf(from);
	if (fromTypes.length === 0) return strict ? `${what} has no declared type, but must be ${typesOf(to).join(" or ")}` : null;
	const accepted = typesOf(to);
	const refused = fromTypes.filter((type) => !accepted.includes(type) && !(type === "integer" && accepted.includes("number")));
	if (refused.length > 0) return `${what} is ${refused.join(" or ")}, but must be ${accepted.join(" or ")}`;
	const items = asRecord$1(to.items);
	if (items && fromTypes.includes("array")) {
		const issue = typeIssue(asRecord$1(from.items) ?? {}, items, `an item of ${what}`, strict);
		if (issue) return issue;
	}
	if (!fromTypes.includes("object") || offered) return null;
	const properties = asRecord$1(from.properties) ?? {};
	const always = Array.isArray(from.required) ? from.required : [];
	for (const name of strict && Array.isArray(to.required) ? to.required : []) if (!always.includes(name)) return `${what} may lack ${name}`;
	for (const [name, rule] of Object.entries(asRecord$1(to.properties) ?? {})) {
		if (!Object.hasOwn(properties, name)) continue;
		const issue = typeIssue(properties[name], rule, `${name} of ${what}`, strict);
		if (issue) return issue;
	}
	return null;
}
function typesOf({ type }) {
	return type === void 0 ? [] : Array.isArray(type) ? type : [type];
}
function asRecord$1(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
}
/** Throws when the list or the function cannot be used; a failing item is a rejected outcome. */
function applyToList(request) {
	const items = parseList(request.list, request.previousError);
	const names = argumentNames(request.operation, request.definition);
	return run(methodFor(request, items), ({ values }) => request.call(Object.fromEntries(names.map((name, at) => [name, values[at]]))), request);
}
/**
* Gives the function the items of two arrays in pairs, up to the first pair that differs. Arrays of different
* lengths, and an array and another value, differ without a call. Two other values are given as they are.
*/
function compareWith(request) {
	const { left, right, definition } = request;
	const names = argumentNames("equals", definition);
	const method = function* () {
		const lists = Array.isArray(left) && Array.isArray(right);
		if (!lists && (Array.isArray(left) || Array.isArray(right))) return false;
		const pairs = lists ? [left, right] : [[left], [right]];
		if (pairs[0].length !== pairs[1].length) return false;
		for (const [index, item] of pairs[0].entries()) {
			const result = yield {
				values: [item, pairs[1][index]],
				where: lists ? `Item ${index} (from 0)` : ""
			};
			if (typeof result !== "boolean") throw new Error(`equals needs true or false from ${definition.name}, not ${JSON.stringify(result ?? null)}.`);
			if (!result) return false;
		}
		return true;
	};
	return run(method(), ({ values }) => request.call(Object.fromEntries(names.map((name, at) => [name, values[at]]))), request);
}
function methodFor(request, items) {
	const { operation, initial, definition: { name } } = request;
	const expected = (what, value) => /* @__PURE__ */ new Error(`${operation} needs ${what} from ${name}, not ${JSON.stringify(value ?? null)}.`);
	const forItem = (index) => ({
		values: [items[index], index],
		where: `Item ${index} (from 0)`
	});
	const test = function* (index) {
		const result = yield forItem(index);
		if (typeof result !== "boolean") throw expected("true or false", result);
		return result;
	};
	/** The number of the first item, in the given direction, for which the function returns `wanted`, or -1. */
	const search = function* (wanted, backwards = false) {
		for (let count = 0; count < items.length; count++) {
			const index = backwards ? items.length - 1 - count : count;
			if ((yield* test(index)) === wanted) return index;
		}
		return -1;
	};
	const compare = function* (left, right) {
		const result = yield {
			values: [left, right],
			where: `Comparing ${JSON.stringify(left)} and ${JSON.stringify(right)}`
		};
		if (typeof result !== "number") throw expected("a number", result);
		return result;
	};
	const reduce = function* (order) {
		let result = initial;
		if (!Object.hasOwn(request, "initial")) {
			if (order.length === 0) throw new Error(`${operation} of an empty array needs an initial value.`);
			result = items[order.shift()];
		}
		for (const index of order) result = yield {
			...forItem(index),
			values: [result, items[index]]
		};
		return result;
	};
	return {
		*map() {
			const results = [];
			for (const index of items.keys()) results.push((yield forItem(index)) ?? null);
			return results;
		},
		*flatMap() {
			const results = [];
			for (const index of items.keys()) {
				const result = (yield forItem(index)) ?? null;
				if (Array.isArray(result)) for (const item of result) results.push(item);
				else results.push(result);
			}
			return results;
		},
		*filter() {
			const results = [];
			for (const index of items.keys()) if (yield* test(index)) results.push(items[index]);
			return results;
		},
		*find() {
			return items[yield* search(true)];
		},
		*findIndex() {
			return yield* search(true);
		},
		*findLast() {
			return items[yield* search(true, true)];
		},
		*findLastIndex() {
			return yield* search(true, true);
		},
		*some() {
			return (yield* search(true)) !== -1;
		},
		*every() {
			return (yield* search(false)) === -1;
		},
		*forEach() {
			for (const index of items.keys()) yield forItem(index);
		},
		*groupBy() {
			const groups = /* @__PURE__ */ new Map();
			for (const index of items.keys()) {
				const result = yield forItem(index);
				if (typeof result === "object" || result === void 0) throw expected("text, a number, true or false", result);
				const key = String(result);
				const group = groups.get(key);
				if (group) group.push(items[index]);
				else groups.set(key, [items[index]]);
			}
			return Object.fromEntries(groups);
		},
		*toSorted() {
			let sorted = [...items];
			for (let width = 1; width < sorted.length; width *= 2) {
				const merged = [];
				for (let start = 0; start < sorted.length; start += 2 * width) {
					const left = sorted.slice(start, start + width);
					const right = sorted.slice(start + width, start + 2 * width);
					let l = 0;
					let r = 0;
					while (l < left.length && r < right.length) merged.push((yield* compare(left[l], right[r])) > 0 ? right[r++] : left[l++]);
					while (l < left.length) merged.push(left[l++]);
					while (r < right.length) merged.push(right[r++]);
				}
				sorted = merged;
			}
			return sorted;
		},
		reduce: () => reduce([...items.keys()]),
		reduceRight: () => reduce([...items.keys()].reverse())
	}[operation]();
}
/** Makes the calls of a method one after another, and returns at once unless a call or a frame has to be waited for. */
function run(method, call, { nextFrame, isCallerRunning }) {
	let step;
	let where = "";
	const take = (value) => {
		step = method.next(value);
	};
	const fail = (error) => {
		if (error instanceof CallFailure && error.code === "THROWN") throw error;
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(where ? `${where}: ${message}` : message);
	};
	/** Makes calls until something has to be waited for. Throws when one fails. */
	const advance = () => {
		const started = performance.now();
		while (!step.done) {
			try {
				where = step.value.where;
				const outcome = call(step.value);
				if (outcome.state === "pending") return () => outcome.promise.then(take).catch(fail);
				if (outcome.state === "rejected") throw outcome.error;
				take(outcome.value);
			} catch (error) {
				fail(error);
			}
			if (!step.done && performance.now() - started > 500) return nextFrame;
		}
		return null;
	};
	const finish = async (first) => {
		for (let wait = first; wait; wait = advance()) {
			await wait();
			if (isCallerRunning && !isCallerRunning()) throw new Error("The calling script was stopped.");
		}
		return step.value;
	};
	try {
		take();
		const wait = advance();
		return wait ? {
			state: "pending",
			promise: finish(wait)
		} : {
			state: "fulfilled",
			value: step.value
		};
	} catch (error) {
		return {
			state: "rejected",
			error
		};
	}
}
var EMPTY_LIST = "The list is empty text. The function error before this was: ";
/** Reads a JSON array from block text. */
function parseList(text, previousError = "") {
	if (text === "" && previousError !== "") throw new Error(previousError.startsWith(EMPTY_LIST) ? previousError : EMPTY_LIST + previousError);
	let list;
	try {
		list = JSON.parse(text);
	} catch {}
	if (!Array.isArray(list)) throw new Error("The list must be a JSON array, such as [1,2,3].");
	return list;
}
var GIVEN$1 = {
	reduce: [2, "the result so far and an item"],
	reduceRight: [2, "the result so far and an item"],
	toSorted: [2, "two items to compare"],
	equals: [2, "two values to compare"]
};
/** The first two arguments of the function, in the order of its definition. */
function argumentNames(operation, { name, parameters }) {
	const { properties, required } = parameters;
	const names = typeof properties === "object" && properties !== null ? Object.keys(properties) : [];
	const [needed, given] = GIVEN$1[operation] ?? [1, "an item and its number"];
	if (names.length < needed) throw new Error(`${operation} gives a function ${given}, but ${name} has ${names.length || "no"} argument${names.length === 1 ? "" : "s"}.`);
	const missing = names.slice(2).filter((argument) => Array.isArray(required) && required.includes(argument));
	if (missing.length > 0) throw new Error(`${operation} gives a function ${given}, but ${name} also needs ${missing.join(", ")}.`);
	return names.slice(0, 2);
}
//#endregion
//#region src/watched-blocks-port.ts
var WATCHED_BLOCKS_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/watched-blocks/v1");
function areWatched(runtime, blocks) {
	return runtime[WATCHED_BLOCKS_PORT]?.watches(blocks) === true;
}
/**
* Whether the host keeps a new thread of a function in the interpreter on purpose. One that cannot use the port turns
* the compiler off only while the VM starts the thread: the setting says on, and yet the VM has not tried.
*/
function mustInterpret(runtime, thread) {
	if (runtime.compilerOptions?.enabled === true && thread.isCompiled === false && !thread.triedToCompile) return true;
	const blocks = thread.blockContainer ?? thread.target?.blocks;
	return blocks !== void 0 && areWatched(runtime, blocks);
}
/** `Thread.STATUS_RUNNING` of the VM. */
var RUNNING$2 = 0;
/** The VM sees a settled promise after a few microtasks: one for each promise that wraps the first. */
var MICROTASKS_TO_WAKE = 10;
function outcomeToPromise(outcome) {
	if (outcome.state === "fulfilled") return Promise.resolve(outcome.value);
	if (outcome.state === "rejected") return Promise.reject(outcome.error);
	return outcome.promise;
}
var FunctionDispatcher = class {
	constructor(runtime, options = {}) {
		this.runtime = runtime;
		this.options = options;
		this.running = /* @__PURE__ */ new Set();
		this.nextFrame = [];
		this.frame = 0;
		this.byThread = /* @__PURE__ */ new Map();
		this.interpretedCallers = 0;
		this.callsOnStack = 0;
		this.resumable = [];
		this.resuming = false;
		this.onAfterExecute = () => this.afterStep();
		this.onStopAll = () => this.cancelAll("The project was stopped.");
		this.timeoutMs = options.timeoutMs;
		this.setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
		this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle));
		this.now = options.now ?? (() => performance.now());
		const port = runtime.getThreadExecutionPort?.();
		this.port = port?.version === 1 ? port : null;
		runtime.on("AFTER_EXECUTE", this.onAfterExecute);
		runtime.on("PROJECT_STOP_ALL", this.onStopAll);
	}
	/** True when calls can run inside the calling block. */
	get runsSynchronously() {
		return this.port !== null;
	}
	/** Whether the thread runs a function. */
	runsFunction(thread) {
		return thread !== void 0 && this.byThread.has(thread);
	}
	/**
	* Starts a function and reports right away whether it already settled. With the port, a function that
	* does not wait settles before this returns, unless it runs `frames` or neither it nor its caller is
	* compiled.
	*/
	invokeNow(request) {
		const { caller } = request;
		const outer = caller && this.byThread.get(caller);
		const depthInFrame = outer?.frame === this.frame ? outer.depthInFrame + 1 : 1;
		const invocation = this.createInvocation(request, depthInFrame);
		invocation.promise.catch(() => void 0);
		this.running.add(invocation);
		this.watchSignal(invocation);
		const runsInsideCall = this.port !== null && request.runMode !== "frames" && this.callsOnStack < 128;
		if (!runsInsideCall && depthInFrame > 50) this.nextFrame.push({
			invocation,
			request
		});
		else this.run(invocation, request, runsInsideCall);
		if (invocation.outcome) return invocation.outcome;
		this.armTimer(invocation);
		invocation.waitingCaller = caller;
		return {
			state: "pending",
			promise: invocation.promise
		};
	}
	/** Hat predicate: true only for a script that a call started. The thread is bound before its hat runs. */
	matchHat(name, thread) {
		return thread !== void 0 && this.byThread.get(thread)?.name === name.trim();
	}
	argumentsFor(thread) {
		const invocation = thread ? this.byThread.get(thread) : void 0;
		if (!invocation) throw new Error("This block can only be used inside a running function.");
		return invocation.args;
	}
	/** What the running function kept from the script that made it, if anything. */
	capturedFor(thread) {
		return thread && this.byThread.get(thread)?.captured;
	}
	returnFrom(thread, value) {
		const invocation = thread ? this.byThread.get(thread) : void 0;
		if (!invocation) throw new Error("return can only be used inside a running function.");
		this.settleWithValue(invocation, value);
	}
	/** The script that waits for the function that this thread runs. */
	callerOf(thread) {
		return this.byThread.get(thread)?.blockedCaller;
	}
	/** Ends the script with an error, which its call reports. False when no call waits for it. */
	failFrom(thread, error) {
		const invocation = this.byThread.get(thread);
		if (invocation) this.settle(invocation, error);
		if (!thread.isKilled) this.runtime._stopThread?.(thread);
		return invocation !== void 0;
	}
	/** Lets a function go on in this frame, which does so as soon as its thread is no longer waiting. */
	wake(thread) {
		this.wakeCaller(thread);
	}
	cancelAll(reason) {
		this.nextFrame = [];
		for (const invocation of [...this.running]) this.settle(invocation, new CallFailure("CANCELLED", reason));
	}
	watchSignal(invocation) {
		const { signal } = invocation;
		if (!signal) return;
		invocation.onAbort = () => this.interrupt(invocation);
		signal.addEventListener("abort", invocation.onAbort);
	}
	/** Stops a call with the calls that its function waits for. Those it only started go on. */
	interrupt(invocation, reason = stopped(invocation)) {
		this.settle(invocation, reason);
		const stack = invocation.thread ? [invocation.thread] : [];
		if (stack.length === 0) return;
		const waiting = /* @__PURE__ */ new Map();
		for (const other of this.running) {
			if (!other.blockedCaller) continue;
			const calls = waiting.get(other.blockedCaller);
			if (calls) calls.push(other);
			else waiting.set(other.blockedCaller, [other]);
		}
		for (let thread = stack.pop(); thread; thread = stack.pop()) {
			if (!thread.isKilled) this.runtime._stopThread?.(thread);
			for (const other of waiting.get(thread) ?? []) {
				this.settle(other, stopped(other));
				if (other.thread) stack.push(other.thread);
			}
		}
	}
	/** A block threw. The sequencer would run it again in every frame, so the script is stopped. */
	fail(invocation, error) {
		const message = error instanceof Error ? error.message : String(error);
		this.interrupt(invocation, new CallFailure("CALL_FAILED", message, { cause: error }));
	}
	/** The script is over, and no `return` has settled the call. */
	endWithoutReturn(invocation) {
		const { thread } = invocation;
		const isDeleted = () => thread?.target && thread.topBlock !== void 0 && !thread.target.blocks._blocks[thread.topBlock];
		if (thread?.isKilled || isDeleted()) this.settle(invocation, stopped(invocation));
		else this.settleWithValue(invocation, null);
	}
	get pendingCount() {
		return this.running.size;
	}
	release() {
		this.cancelAll("Named functions were released.");
		this.runtime.off?.("AFTER_EXECUTE", this.onAfterExecute);
		this.runtime.off?.("PROJECT_STOP_ALL", this.onStopAll);
	}
	run(invocation, request, insideCall) {
		try {
			const thread = this.startThread(this.port, request.script, request.anonymous === true);
			invocation.thread = thread;
			this.byThread.set(thread, invocation);
			request.onThread?.(thread);
			if (this.port && insideCall && this.runInsideCall(this.port, thread, request.caller) === "done") this.endWithoutReturn(invocation);
		} catch (error) {
			this.fail(invocation, error);
		}
	}
	startThread(port, { blockId, target }, anonymous) {
		if (port && !anonymous) return port.startScript(blockId, target);
		const thread = this.runtime._pushThread?.(blockId, target);
		if (!thread) throw new Error("This runtime cannot run a function.");
		return thread;
	}
	/** Runs the thread now, or returns null and leaves it to the sequencer when running it now is unsafe. */
	runInsideCall(port, thread, caller) {
		if (this.options.compileFunctions !== false && thread.isCompiled === false && !thread.triedToCompile && !mustInterpret(this.runtime, thread)) thread.tryCompile?.();
		const interpretedCaller = caller?.isCompiled === false;
		if (thread.isCompiled !== true && (interpretedCaller || this.interpretedCallers > 0)) return null;
		return this.runOnStack(port, thread, interpretedCaller);
	}
	runOnStack(port, thread, interpretedCaller) {
		this.callsOnStack += 1;
		if (interpretedCaller) this.interpretedCallers += 1;
		try {
			return port.runNow(thread);
		} finally {
			this.callsOnStack -= 1;
			if (interpretedCaller) this.interpretedCallers -= 1;
		}
	}
	/** Lets the function that waited for this call go on, unless it is drawn frame by frame. */
	wakeCaller(waitingCaller) {
		if (!this.port || !waitingCaller || this.byThread.get(waitingCaller)?.runMode !== "instant") return;
		if (waitingCaller.status === RUNNING$2) return;
		this.resumable.push(waitingCaller);
		if (!this.resuming) this.resumeCallers(this.port);
	}
	/**
	* Runs in microtasks, so never inside a block or the sequencer. A function that is not ready, or that the
	* time does not reach, is left to the sequencer, which goes on with it in the next frame.
	*/
	async resumeCallers(port) {
		this.resuming = true;
		const start = this.now();
		for (let thread = this.resumable.shift(); thread; thread = this.resumable.shift()) {
			for (let i = 0; i < MICROTASKS_TO_WAKE && thread.status !== RUNNING$2; i++) await Promise.resolve();
			const invocation = this.byThread.get(thread);
			if (!invocation || thread.status !== RUNNING$2 || !this.runtime.threads.includes(thread) || this.runtime.blockExecutionObserver?.paused || this.now() - start >= 20) continue;
			try {
				if (this.runOnStack(port, thread, false) === "done") this.endWithoutReturn(invocation);
			} catch (error) {
				this.fail(invocation, error);
			}
		}
		this.resuming = false;
	}
	createInvocation(request, depthInFrame) {
		let resolve = () => void 0;
		let reject = () => void 0;
		const promise = new Promise((resolvePromise, rejectPromise) => {
			resolve = resolvePromise;
			reject = rejectPromise;
		});
		return {
			name: request.name,
			args: request.args,
			captured: request.captured,
			...request.returnSchema === void 0 ? {} : { returnSchema: request.returnSchema },
			...request.checkReturn ? { checkReturn: request.checkReturn } : {},
			waitingCaller: void 0,
			blockedCaller: request.background ? void 0 : request.caller,
			owner: request.background ? void 0 : request.owner,
			signal: request.signal,
			onAbort: void 0,
			runMode: request.runMode ?? "instant",
			promise,
			resolve,
			reject,
			thread: null,
			frame: this.frame,
			depthInFrame,
			timer: null,
			settled: false,
			outcome: null
		};
	}
	armTimer(invocation) {
		if (this.timeoutMs === void 0) return;
		invocation.timer = this.setTimer(() => this.interrupt(invocation, new CallFailure("TIMEOUT", `Function ${invocation.name} timed out.`)), this.timeoutMs);
	}
	afterStep() {
		this.frame += 1;
		if (this.running.size === 0) return;
		const alive = new Set(this.runtime.threads);
		let targets;
		for (const invocation of [...this.running]) {
			const { owner, settled, thread } = invocation;
			if (settled) continue;
			if (owner && !(targets ?? (targets = new Set(this.runtime.targets))).has(owner)) this.interrupt(invocation);
			else if (thread && !alive.has(thread)) this.endWithoutReturn(invocation);
		}
		const waiting = this.nextFrame;
		this.nextFrame = [];
		for (const { invocation, request } of waiting) {
			if (invocation.settled) continue;
			invocation.frame = this.frame;
			invocation.depthInFrame = 1;
			this.run(invocation, request, false);
		}
	}
	settle(invocation, error, value) {
		if (invocation.settled) return;
		invocation.settled = true;
		if (invocation.timer !== null) this.clearTimer(invocation.timer);
		if (invocation.onAbort) invocation.signal?.removeEventListener("abort", invocation.onAbort);
		this.running.delete(invocation);
		if (invocation.thread) this.byThread.delete(invocation.thread);
		if (error) {
			invocation.outcome = {
				state: "rejected",
				error
			};
			invocation.reject(error);
		} else {
			invocation.outcome = {
				state: "fulfilled",
				value
			};
			invocation.resolve(value);
		}
		this.wakeCaller(invocation.waitingCaller);
	}
	settleWithValue(invocation, value) {
		if (invocation.returnSchema !== void 0) {
			const errors = validateAgainstSchema(value, invocation.returnSchema);
			if (errors.length === 0) errors.push(...invocation.checkReturn?.(value) ?? []);
			if (errors.length > 0) {
				this.settle(invocation, new CallFailure("INVALID_RETURN", `Invalid return value for ${invocation.name}: ${errors.join("; ")}`));
				return;
			}
		}
		this.settle(invocation, null, value);
	}
};
var stopped = ({ name }) => new CallFailure("CANCELLED", `Function ${name} was stopped.`);
/** Resolves a dotted path such as `items.0.name` inside parsed JSON arguments. */
function readArgumentPath(args, path) {
	const trimmed = path.trim();
	if (trimmed.length === 0) return args;
	let current = args;
	for (const segment of trimmed.split(".")) {
		if (current === null || typeof current !== "object") return void 0;
		current = current[segment];
	}
	return current;
}
/** Converts a value for a Scratch reporter: objects and arrays become JSON text. */
function toScratchValue(value) {
	if (value === void 0 || value === null) return "";
	if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
	return JSON.stringify(value);
}
/** Parses block text: JSON text becomes JSON, anything else stays a string. */
function parseJsonOrText(text) {
	const trimmed = text.trim();
	if (trimmed.length === 0) return "";
	try {
		return JSON.parse(trimmed);
	} catch {
		return text;
	}
}
//#endregion
//#region src/compiled-control.ts
/** The loops of Control. */
var LOOPS$1 = /* @__PURE__ */ new Set([
	"control_repeat",
	"control_repeat_until",
	"control_while",
	"control_for_each",
	"control_forever"
]);
var SCOPE$1 = "kubohiroyanamedvalues_scope";
function extendControl(parts, { override, use, controlsOf }) {
	const { ScriptTreeGenerator, JSGenerator, IntermediateInput, IntermediateStackBlock, InputOpcode, StackOpcode, InputType } = parts;
	const made = /* @__PURE__ */ new WeakMap();
	const forget = () => new IntermediateStackBlock(StackOpcode.PROCEDURE_CALL, {
		named: { kind: "forget" },
		arguments: []
	});
	const around = /* @__PURE__ */ new WeakMap();
	const inside = (self, place, action) => {
		const places = around.get(self) ?? [];
		around.set(self, places);
		places.push(place);
		try {
			return action();
		} finally {
			places.pop();
		}
	};
	/** The loop that a block leaves. An error makes the VM run the script without the compiler. */
	const loopAround = (self) => {
		const found = around.get(self)?.filter(({ kind }) => kind !== "scope").at(-1);
		if (found?.kind !== "loop") throw new Error("This block has no loop to leave, which the interpreter reports.");
		return found;
	};
	override(ScriptTreeGenerator, {
		descendInput(self, original, block, preserveStrings) {
			const control = controlsOf(self.runtime).find(({ opcodes }) => opcodes.caughtError === block.opcode);
			if (!control) return original(block, preserveStrings);
			return new IntermediateInput(InputOpcode.PROCEDURE_CALL, InputType.ANY, {
				named: {
					kind: "caught",
					control,
					part: String(block.fields?.PART?.value ?? "")
				},
				arguments: [original(block, preserveStrings)]
			}, true);
		},
		descendStackedBlock(self, original, block) {
			const controls = controlsOf(self.runtime);
			for (const control of controls) {
				const { opcodes } = control;
				if (block.opcode === opcodes.breakLoop || block.opcode === opcodes.continueLoop) {
					const loop = loopAround(self);
					const how = block.opcode === opcodes.breakLoop ? "break" : "continue";
					loop[`${how}s`] = true;
					return new IntermediateStackBlock(StackOpcode.PROCEDURE_CALL, {
						named: {
							kind: "jump",
							how,
							loop
						},
						arguments: []
					});
				}
				if (block.opcode === opcodes.tryCatch) {
					const substacks = {};
					for (const [at, name] of [[1, "SUBSTACK"], [2, "SUBSTACK2"]]) {
						if (!block.inputs?.[name]?.block) continue;
						const stack = self.descendSubstack(block, name);
						stack.blocks.push(forget());
						substacks[at] = stack;
					}
					return new IntermediateStackBlock(StackOpcode.COMPATIBILITY_LAYER, {
						named: {
							kind: "try",
							control
						},
						blockType: "conditional",
						inputs: {},
						fields: {},
						substacks
					}, true);
				}
			}
			const items = controls.find((control) => control.itemLoops().has(block.opcode));
			if (items || LOOPS$1.has(block.opcode)) {
				const loop = {
					kind: "loop",
					breaks: false,
					continues: false,
					...items ? { items } : {}
				};
				const node = inside(self, loop, () => original(block));
				const body = node.inputs.do ?? node.inputs.substacks?.[1];
				if (body && (loop.breaks || loop.continues)) {
					body.blocks.push(forget());
					made.set(node, loop);
				}
				return node;
			}
			if (block.opcode.endsWith(SCOPE$1)) {
				const scope = {
					kind: "scope",
					id: block.id,
					opcode: block.opcode
				};
				const node = inside(self, scope, () => original(block));
				made.set(node, scope);
				return node;
			}
			return self.getBlockInfo(block.opcode)?.info.blockType === "loop" ? inside(self, { kind: "closed" }, () => original(block)) : original(block);
		}
	});
	const states = /* @__PURE__ */ new WeakMap();
	const stateOf = (self) => {
		let state = states.get(self);
		if (!state) states.set(self, state = {
			names: 0,
			bodies: /* @__PURE__ */ new Map(),
			errors: [],
			open: []
		});
		return state;
	};
	const isForget = ({ inputs }) => inputs.named?.kind === "forget";
	const attempt = (self, { control }, substacks) => {
		const state = stateOf(self);
		const number = state.names++;
		const [entered, error] = [`namedTry${number}`, `namedError${number}`];
		const frame = () => new self.currentFrame.constructor(false);
		self.source += `{\nconst ${entered} = ${use(self, control.enter)}(globalState.thread);\nlet ${error} = null;\ntry {\n`;
		if (substacks[1]) self.descendStack(substacks[1], frame());
		self.source += `} catch (reason) {\n${error} = ${use(self, control.caught)}(${entered}, reason);\n} finally {\n${use(self, control.leave)}(${entered});\n}\n`;
		if (substacks[2]) {
			self.source += `if (${error}) {\n`;
			state.errors.push(error);
			self.descendStack(substacks[2], frame());
			state.errors.pop();
			self.source += "}\n";
		}
		self.source += "}\n";
	};
	override(JSGenerator, {
		descendInput(self, original, input) {
			const { named } = input.inputs;
			if (named?.kind !== "caught") return original(input);
			const error = stateOf(self).errors.at(-1);
			return error ? `${use(self, named.control.partOf)}(${error}, ${JSON.stringify(named.part)})` : self.descendInput(input.inputs.arguments[0]);
		},
		descendStackedBlock(self, original, block) {
			const { named } = block.inputs;
			if (named?.kind === "forget") return;
			if (named?.kind === "try") return attempt(self, named, block.inputs.substacks ?? {});
			if (named?.kind === "jump") {
				const { how, loop } = named;
				if (how === "break" && loop.items) self.source += `${use(self, loop.items.endItemLoops)}(globalState.thread, [${loop.frame}.stackFrame]);\n`;
				self.source += `break ${loop.name}_${how};\n`;
				return;
			}
			const place = made.get(block);
			if (!place) return original(block);
			const state = stateOf(self);
			const body = block.inputs.do ?? block.inputs.substacks?.[1];
			if (body) state.bodies.set(body, place);
			state.open.push(place);
			if (place.kind === "loop") {
				place.name = `named${state.names++}`;
				if (place.breaks) self.source += `${place.name}_break: {\n`;
			}
			original(block);
			if (place.kind === "loop" && place.breaks) self.source += "}\n";
			state.open.pop();
		},
		generateCompatibilityLayerCall(self, original, node, setFlags, frameName) {
			const place = frameName ? stateOf(self).open.at(-1) : void 0;
			if (place && !place.frame) place.frame = frameName;
			return original(node, setFlags, frameName);
		},
		descendStack(self, original, stack, frame) {
			const state = stateOf(self);
			const place = state.bodies.get(stack);
			if (stack.blocks.some(isForget)) stack.blocks = stack.blocks.filter((block) => !isForget(block));
			if (place?.kind === "loop" && place.continues) {
				self.source += `${place.name}_continue: {\n`;
				original(stack, frame);
				self.source += "}\n";
			} else if (place?.kind === "scope") {
				const ended = `namedEnded${state.names++}`;
				self.source += `let ${ended} = false;\ntry {\n`;
				original(stack, frame);
				self.source += `${ended} = true;\n} finally {\nif (!${ended}) {\nglobalState.blockUtility.init(globalState.thread, ${JSON.stringify(place.id)}, ${place.frame}.stackFrame);\nruntime.getOpcodeFunction(${JSON.stringify(place.opcode)})({}, globalState.blockUtility);\n}\n}\n`;
			} else original(stack, frame);
		}
	});
}
//#endregion
//#region src/compiled-calls.ts
/**
* Calls a function the way the compiler calls a custom block: its script becomes a JavaScript function, and
* a call becomes a call of that function, with no thread, no arguments object, and no promise.
*
* It needs the compiler of the TurboWarp Plus VM (`VirtualMachine.getHostParts().compiler`). Its classes are
* extended here, so the VM knows nothing about functions. Every other call goes through `FunctionDispatcher`,
* and both ways give the same results and the same errors.
*
* A function is called this way when the block names it, or holds it as an anonymous function, and when, for
* itself and for every function it can reach:
* - it runs `instant`, and takes no function as an argument;
* - its script holds only the blocks in `PLAIN_BLOCKS`, `break` and `continue` in loops, and calls of other such functions. None of them waits,
*   uses the thread, or belongs to another extension;
* - no debugger watches the blocks of its sprite.
*
* Recursion does not use the JavaScript stack. A function that can call itself compiles to a generator that
* hands each call to `drive`, which keeps the waiting ones in an array. So the depth has no limit but memory,
* and a function that never stops calling itself still lets the stage redraw and the stop button work.
*
* A script keeps the code of every function it can reach, those of other sprites too. The VM drops the code
* of a sprite when one of its blocks changes; `Blocks.resetCache` is extended to drop it in the sprites that
* call its functions as well.
*/
/** Blocks the compiler turns into JavaScript of their own, and that neither wait nor use the thread. */
var PLAIN_BLOCKS = /* @__PURE__ */ new Set([
	"math_angle",
	"math_integer",
	"math_number",
	"math_positive_number",
	"math_whole_number",
	"text",
	"operator_add",
	"operator_subtract",
	"operator_multiply",
	"operator_divide",
	"operator_random",
	"operator_gt",
	"operator_lt",
	"operator_equals",
	"operator_and",
	"operator_or",
	"operator_not",
	"operator_join",
	"operator_letter_of",
	"operator_length",
	"operator_contains",
	"operator_mod",
	"operator_round",
	"operator_mathop",
	"data_variable",
	"data_setvariableto",
	"data_changevariableby",
	"data_listcontents",
	"data_addtolist",
	"data_deleteoflist",
	"data_deletealloflist",
	"data_insertatlist",
	"data_replaceitemoflist",
	"data_itemoflist",
	"data_itemnumoflist",
	"data_lengthoflist",
	"data_listcontainsitem",
	"data_listindexall",
	"data_listindexrandom",
	"control_if",
	"control_if_else",
	"control_repeat",
	"control_repeat_until",
	"control_while",
	"control_for_each",
	"control_forever"
]);
var STATUS_YIELD_TICK = 3;
/** As the VM: how long a script that runs without screen refresh goes on. */
var SLICE_MS = 500;
var CHECK_TIME_EVERY = 100;
/** Deeper than this, the depth grows by at most `DEPTH_PER_FRAME` a frame, so endless recursion fills the memory slowly. */
var FREE_DEPTH = 1e5;
var DEPTH_PER_FRAME = 2e3;
/** The reason a call has no result. Returned, not thrown: the script that made the call goes on. */
var Failure = class {
	constructor(message, code = "CALL_FAILED") {
		this.message = message;
		this.code = code;
	}
};
/** A call of a function that can call itself, handed to `drive`. */
var Call = class {
	constructor(fn, args) {
		this.fn = fn;
		this.args = args;
	}
};
var PREFIX = "Wnamed2:";
/** Not a procedure: something the generated code uses, by its number. */
var CONSTANT = "named2!";
/** On the runtime, for each extension that calls functions this way: several can be loaded, each with its own opcodes. */
var LINKS = "namedFunctionLinks2";
var PATCHED = Symbol.for("kubohiroya.turbowarp-named-functions.compiled-calls.2");
var linksOf = (runtime) => Object.values(runtime[LINKS] ?? {});
/** Offers compiled calls to the scripts of a runtime. The returned function withdraws them. */
function offerCompiledCalls(options) {
	extendCompiler(options.parts);
	const holder = options.runtime;
	const calls = new CompiledCalls(options);
	const links = holder[LINKS] ?? (holder[LINKS] = {});
	links[calls.id] = calls;
	return () => {
		delete links[calls.id];
		calls.release();
	};
}
/** Runs calls that can nest without end. */
var drive = function* (runtime, fn, args) {
	const waiting = [];
	let running = fn(...args);
	let value;
	let calls = 0;
	let deeper = 0;
	for (;;) {
		const step = running.next(value);
		value = void 0;
		if (step.done) {
			value = step.value;
			const caller = waiting.pop();
			if (!caller) return value;
			running = caller;
		} else if (step.value instanceof Call) {
			waiting.push(running);
			running = step.value.fn(...step.value.args);
			if (waiting.length > FREE_DEPTH && ++deeper >= DEPTH_PER_FRAME) {
				deeper = 0;
				nextFrame(runtime);
				yield;
			} else if (++calls >= CHECK_TIME_EVERY) {
				calls = 0;
				if (isLate(runtime)) yield;
			}
		} else yield step.value;
	}
};
/** Calls the function as often as the operation needs. */
var each = function* (runtime, fn, { how, name, error, operation, places, hasInitial }, list, initial) {
	let where = "";
	try {
		const items = parseList(String(list), error.last);
		const method = methodFor({
			operation,
			definition: { name },
			...hasInitial ? { initial: parseJsonOrText(String(initial)) } : {}
		}, items);
		let calls = 0;
		let step = method.next();
		while (!step.done) {
			const { values } = step.value;
			({where} = step.value);
			const args = [];
			for (let at = 0; at < places.length; at++) args[places[at]] = values[at];
			const result = how === "plain" ? fn(...args) : how === "yields" ? yield* fn(...args) : yield new Call(fn, args);
			if (result instanceof Failure) throw new Error(result.message);
			step = method.next(result);
			if (++calls >= CHECK_TIME_EVERY) {
				calls = 0;
				if (isLate(runtime)) yield;
			}
		}
		return step.value;
	} catch (reason) {
		if (!(reason instanceof Error) || reason instanceof CallFailure) throw reason;
		return new Failure(where ? `${where}: ${reason.message}` : reason.message);
	}
};
var readArgument = (value, path) => toScratchValue(readArgumentPath(value, path));
var convert = {
	number: (value) => typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : value,
	boolean: (value) => toBoolean(value ?? false),
	string: (value) => String(value ?? "")
};
convert.integer = convert.number;
var isLate = (runtime) => runtime.sequencer.timer.timeElapsed() > SLICE_MS;
var nextFrame = (runtime) => {
	const thread = runtime.sequencer.activeThread;
	if (thread) thread.status = STATUS_YIELD_TICK;
};
var toBoolean = (value) => typeof value === "string" ? value !== "" && value !== "0" && value.toLowerCase() !== "false" : Boolean(value);
var CompiledCalls = class {
	constructor(options) {
		this.options = options;
		this.kept = null;
		this.used = /* @__PURE__ */ new Map();
		this.checking = false;
		this.onChange = () => {
			if (this.checking || this.used.size === 0) return;
			this.checking = true;
			queueMicrotask(() => {
				this.checking = false;
				this.dropOutdated();
			});
		};
		this.finish = (value, thread) => {
			const { error } = this.options;
			if (value instanceof Failure) {
				if (this.options.passOn(thread, new CallFailure(value.code, value.message))) throw 1;
				error.last = value.message;
				return "";
			}
			error.last = "";
			return typeof value === "number" ? value : toScratchValue(value);
		};
		this.id = options.opcodes.callWithInputs;
		options.runtime.on("PROJECT_CHANGED", this.onChange);
	}
	release() {
		this.options.runtime.off?.("PROJECT_CHANGED", this.onChange);
		for (const { caller } of this.used.values()) caller.resetCache?.();
		this.used.clear();
	}
	/** The plan a variant was made from. */
	planOf(variant) {
		const parts = readVariant(variant);
		const target = parts && this.options.runtime.targets.find(({ id }) => id === parts.targetId);
		return target ? this.plans().get(variant) ?? this.reach(parts.callee, target) : null;
	}
	/** Remembers that the code of a function is kept with the blocks of a caller. */
	use(caller, { definition, variant }) {
		const { target } = definition;
		if (target.blocks !== caller) linkCode(target.blocks, caller);
		const { callee } = readVariant(variant);
		this.used.set(`${tableNumber(caller)} ${variant}`, {
			caller,
			target,
			callee,
			signature: signatureOf(definition)
		});
	}
	/** The call a block makes, or null when it is left to the block itself. */
	callOf(block, target) {
		const { opcodes } = this.options;
		const kind = Object.hasOwn(opcodes.each, block.opcode) ? opcodes.each[block.opcode] : void 0;
		if (!kind && block.opcode !== opcodes.callWithInputs) return null;
		const callee = this.calleeOf(block, target.blocks._blocks);
		const plan = callee === null ? null : this.reach(callee, target);
		if (!plan) return null;
		const { variant } = plan;
		if (!kind) {
			const shape = readCallShape({ mutation: block.mutation }, void 0);
			return fits(shape, plan) ? {
				kind: "call",
				variant,
				inputs: shape.parameters.map(({ input }) => input),
				types: shape.parameters.map(({ type }) => type)
			} : null;
		}
		const operation = kind.operation ?? String(block.fields?.METHOD?.value ?? "");
		const hasInitial = Boolean(block.inputs?.INITIAL);
		try {
			const places = argumentNames(operation, plan.definition).map((name) => plan.parameters.indexOf(name));
			return {
				kind: "call",
				variant,
				inputs: hasInitial ? ["LIST", "INITIAL"] : ["LIST"],
				each: {
					operation,
					places,
					hasInitial
				},
				...kind.test ? { test: true } : {}
			};
		} catch {
			return null;
		}
	}
	/** The argument a block reads, and the part of it. Undefined for any other block, null when it cannot be told. */
	argumentOf(block, blocks) {
		const { argumentPath, argumentNamed } = this.options.opcodes;
		if (block.opcode === argumentNamed) {
			const name = block.mutation?.blockInfo?.argumentName;
			return typeof name === "string" ? {
				name,
				path: ""
			} : null;
		}
		if (block.opcode !== argumentPath) return void 0;
		try {
			const [name, ...path] = readLiteralInput(block, blocks, "PATH").trim().split(".");
			return {
				name,
				path: path.join(".")
			};
		} catch {
			return null;
		}
	}
	/** The function a block calls, by its name, or as `#` and the id of an anonymous function block. */
	calleeOf(block, blocks) {
		const { functionMenu: menu, moreMenus, opcodes } = this.options;
		if (block.opcode === opcodes.callWithInputs) {
			const shape = readCallShape({ mutation: block.mutation }, void 0);
			return shape && functionKey(shape);
		}
		const named = ({ fields }, field) => {
			const name = String(fields?.[field]?.value ?? "").trim();
			return name === "" || name.startsWith("#") || name.startsWith("{") ? null : name;
		};
		if (block.fields?.FUNCTION) return named(block, "FUNCTION");
		const id = block.inputs?.FUNCTION?.block;
		const given = id ? blocks[id] : void 0;
		if (given?.opcode === opcodes.anonymousFunction) return `#${given.id}`;
		if (given?.opcode === opcodes.functionReference) return named(given, "FUNCTION");
		return given && (given.opcode === menu.opcode || moreMenus.has(given.opcode)) ? named(given, menu.field) : null;
	}
	plans() {
		const versions = this.options.runtime.targets.flatMap((target) => target.isOriginal === false ? [] : [
			target,
			target.getName?.(),
			target.blocks._cache?.scripts,
			areWatched(this.options.runtime, target.blocks)
		]);
		if (!this.kept || this.kept.versions.length !== versions.length || versions.some((version, at) => version !== this.kept.versions[at])) this.kept = {
			versions,
			plans: /* @__PURE__ */ new Map()
		};
		return this.kept.plans;
	}
	/** The function, when it and every function it can reach are called this way. */
	reach(name, caller) {
		if (!caller.blocks._cache?.scripts) return null;
		const plans = this.plans();
		const found = /* @__PURE__ */ new Map();
		const visit = (callee, from) => {
			const definition = this.find(callee, from);
			if (!definition?.target.id || areWatched(this.options.runtime, definition.target.blocks)) return null;
			const variant = variantOf(definition, callee);
			const known = plans.get(variant) ?? found.get(variant);
			if (known) return known;
			const plan = this.read(definition, variant);
			if (!plan) return null;
			found.set(variant, plan);
			return this.calleesIn(plan).every((next) => next !== null && visit(next, definition.target)) ? plan : null;
		};
		const plan = visit(name, caller);
		if (plan) for (const [variant, reached] of found) plans.set(variant, reached);
		return plan;
	}
	find(callee, from) {
		if (!callee.startsWith("#")) return this.options.resolve(callee, from)?.definition ?? null;
		const block = from.blocks._blocks[callee.slice(1)];
		const original = this.options.runtime.targets.find(({ isOriginal, blocks }) => isOriginal !== false && blocks === from.blocks);
		try {
			return block && original ? readAnonymousFunction(original, block) : null;
		} catch {
			return null;
		}
	}
	read(definition, variant) {
		const { parameters, returns, runMode, name } = definition;
		const { properties = {}, required = [] } = parameters;
		const entries = Object.entries(properties);
		if (runMode !== "instant" || hasFunctionType(parameters) || returns && hasFunctionType(returns)) return null;
		if (Object.keys(parameters).some((key) => !OBJECT_RULES.has(key)) || required.some((key) => !Object.hasOwn(properties, key))) return null;
		const names = entries.map(([key]) => key);
		const check = (value) => {
			const errors = returns ? validateAgainstSchema(value, returns) : [];
			return errors.length === 0 ? value : new Failure(`Invalid return value for ${name}: ${errors.join("; ")}`, "INVALID_RETURN");
		};
		return {
			definition,
			variant,
			parameters: names,
			scalar: entries.map(([key, rule]) => required.includes(key) && isScalar(rule.type)),
			helpers: {
				valid: entries.map(([key, rule]) => validator(rule, required.includes(key))),
				invalid: (values) => {
					const given = Object.fromEntries(names.flatMap((key, at) => values[at] === void 0 ? [] : [[key, values[at]]]));
					return new Failure(`Invalid arguments for ${name}: ${validateAgainstSchema(given, parameters).join("; ")}`, "INVALID_ARGUMENTS");
				},
				give: (value) => {
					const given = typeof value === "number" && Number.isFinite(value) ? value || 0 : parseJsonOrText(String(value));
					return returns ? check(given) : given;
				},
				end: () => check(null)
			}
		};
	}
	/** The functions a script calls; null for a block that keeps the function from being called this way. */
	calleesIn({ definition, parameters }) {
		const blocks = definition.target.blocks._blocks;
		const { opcodes } = this.options;
		const callees = [];
		const { breakLoop, continueLoop } = this.options.control.opcodes;
		const visit = (id, inLoop) => {
			for (let block = id ? blocks[id] : void 0; block; block = block.next ? blocks[block.next] : void 0) {
				if (inLoop && (block.opcode === breakLoop || block.opcode === continueLoop)) continue;
				const argument = this.argumentOf(block, blocks);
				if (argument !== void 0) {
					if (argument === null || !parameters.includes(argument.name)) callees.push(null);
					continue;
				}
				const calls = block.opcode === opcodes.callWithInputs || Object.hasOwn(opcodes.each, block.opcode);
				if (calls) callees.push(this.calleeOf(block, blocks));
				else if (block.opcode !== opcodes.returnValue && !PLAIN_BLOCKS.has(block.opcode)) callees.push(null);
				for (const [name, input] of Object.entries(block.inputs ?? {})) if (!calls || name !== "FUNCTION") visit(input.block, name === "SUBSTACK" && LOOPS$1.has(block.opcode) || inLoop);
			}
		};
		visit(firstBlockOf(definition), false);
		return callees;
	}
	/** A change in another sprite can give a name, or a schema given by its name, another meaning. */
	dropOutdated() {
		for (const [key, { caller, target, callee, signature }] of this.used) {
			const definition = this.options.runtime.targets.includes(target) ? this.find(callee, target) : null;
			if (definition && signatureOf(definition) === signature) continue;
			this.used.delete(key);
			caller.resetCache?.();
		}
	}
};
var OBJECT_RULES = /* @__PURE__ */ new Set([
	"type",
	"properties",
	"required",
	"additionalProperties",
	"title",
	"description"
]);
var signatureOf = ({ blockId, target, parameters, returns, scope, runMode }) => JSON.stringify([
	target.id,
	blockId,
	scope,
	runMode,
	parameters,
	returns
]);
/** An anonymous function is a part of the script around it, so it is known by its block alone. */
var variantOf = ({ target, blockId }, callee) => PREFIX + JSON.stringify([
	target.id,
	blockId,
	callee
]);
function readVariant(variant) {
	if (!variant.startsWith(PREFIX)) return null;
	const [targetId, blockId, callee] = JSON.parse(variant.slice(8));
	return {
		targetId,
		blockId,
		callee
	};
}
var firstBlockOf = ({ anonymous, blockId, target }) => anonymous ? anonymous.firstBlockId : target.blocks._blocks[blockId]?.next;
var isScalar = (type) => type === "number" || type === "integer" || type === "string" || type === "boolean";
/** A block placed before the definition changed keeps its own shape. */
var fits = (shape, { parameters }) => shape.parameters.length === parameters.length && shape.parameters.every(({ name, type }, at) => name === parameters[at] && type !== "function");
function validator(rule, required) {
	const check = checker(rule);
	return required ? check : (value) => value === void 0 || check(value);
}
function checker(rule) {
	const rules = Object.keys(rule).filter((key) => key !== "title" && key !== "description");
	if (rules.length === 0) return (value) => value !== void 0;
	if (rules.length > 1 || rules[0] !== "type" || !isScalar(rule.type)) return (value) => value !== void 0 && validateAgainstSchema(value, rule).length === 0;
	switch (rule.type) {
		case "number": return (value) => typeof value === "number" && Number.isFinite(value);
		case "integer": return Number.isInteger;
		default: return (value) => typeof value === rule.type;
	}
}
/** The block tables that keep code made from the blocks of another one. */
var dependents = /* @__PURE__ */ new WeakMap();
var extended = /* @__PURE__ */ new WeakSet();
function linkCode(blocks, caller) {
	const type = Object.getPrototypeOf(blocks);
	if (!extended.has(type) && type.resetCache) {
		extended.add(type);
		const original = type.resetCache;
		type.resetCache = function() {
			original.call(this);
			const callers = dependents.get(this);
			dependents.delete(this);
			for (const other of callers ?? []) other.resetCache?.();
		};
	}
	let callers = dependents.get(blocks);
	if (!callers) dependents.set(blocks, callers = /* @__PURE__ */ new Set());
	callers.add(caller);
}
var numbers = /* @__PURE__ */ new WeakMap();
var tables = 0;
function tableNumber(table) {
	let number = numbers.get(table);
	if (number === void 0) numbers.set(table, number = tables += 1);
	return number;
}
var recursive = /* @__PURE__ */ new WeakSet();
var analyzed = /* @__PURE__ */ new WeakSet();
/** Teaches the compiler's classes the calls. A script without them is compiled as before. */
function extendCompiler(parts) {
	const marked = parts.JSGenerator.prototype;
	if (marked[PATCHED]) return;
	marked[PATCHED] = true;
	extendTree(parts);
	extendDependencies(parts);
	extendCode(parts);
	extendControl(parts, {
		override,
		use,
		controlsOf: (runtime) => linksOf(runtime).map(({ options }) => options.control)
	});
}
/** Replaces methods; each new one gets the one it replaces. */
function override(type, methods) {
	for (const [name, method] of Object.entries(methods)) {
		const original = type.prototype[name];
		type.prototype[name] = function(...args) {
			return method(this, original.bind(this), ...args);
		};
	}
}
var isOwn = (variant) => variant.startsWith(PREFIX);
function findPlan(variant, runtime) {
	if (!isOwn(variant)) return null;
	for (const calls of linksOf(runtime)) {
		const plan = calls.planOf(variant);
		if (plan) return {
			plan,
			calls
		};
	}
	throw new Error("The function of a compiled call is gone.");
}
/** Blocks → tree. */
function extendTree({ ScriptTreeGenerator, IntermediateInput, IntermediateStackBlock, InputOpcode, StackOpcode, InputType }) {
	/** What a block that calls a function becomes, whether it is used for its result or not. */
	const inputsOf = (self, block) => {
		const { script, blocks, target, runtime } = self;
		if (blocks !== target.blocks) return null;
		for (const calls of linksOf(runtime)) {
			const call = calls.callOf(block, target);
			if (!call) continue;
			const { inputs, ...named } = call;
			if (!script.dependedProcedures.includes(named.variant)) script.dependedProcedures.push(named.variant);
			if (named.each) script.yields = true;
			return {
				named,
				arguments: inputs.map((input) => self.descendInputOfBlock(block, input, true))
			};
		}
		return null;
	};
	override(ScriptTreeGenerator, {
		descendInput(self, original, block, preserveStrings) {
			const { script, blocks, runtime } = self;
			if (block.inputs?.SUBSTACK && linksOf(runtime).some(({ options }) => options.opcodes.anonymousFunction === block.opcode)) {
				const inputs = { ...block.inputs };
				delete inputs.SUBSTACK;
				return original({
					...block,
					inputs
				}, preserveStrings);
			}
			if (isOwn(script.procedureVariant)) for (const calls of linksOf(runtime)) {
				const argument = calls.argumentOf(block, blocks._blocks);
				if (!argument) continue;
				const index = script.arguments.indexOf(argument.name);
				const scalar = findPlan(script.procedureVariant, runtime).plan.scalar[index];
				return new IntermediateInput(InputOpcode.PROCEDURE_ARGUMENT, InputType.ANY, scalar && argument.path === "" ? { index } : { named: {
					kind: "argument",
					index,
					path: argument.path
				} });
			}
			const call = inputsOf(self, block);
			return call ? new IntermediateInput(InputOpcode.PROCEDURE_CALL, InputType.ANY, call) : original(block, preserveStrings);
		},
		descendStackedBlock(self, original, block) {
			if (isOwn(self.script.procedureVariant) && linksOf(self.runtime).some(({ options }) => options.opcodes.returnValue === block.opcode)) return new IntermediateStackBlock(StackOpcode.PROCEDURE_RETURN, { value: self.descendInputOfBlock(block, "VALUE") });
			const call = linksOf(self.runtime).some(({ options }) => options.commands.has(block.opcode)) ? inputsOf(self, block) : null;
			return call ? new IntermediateStackBlock(StackOpcode.PROCEDURE_CALL, call) : original(block);
		},
		setProcedureVariant(self, original, variant) {
			const found = findPlan(variant, self.runtime);
			if (!found) return original(variant);
			const { definition: { name, target }, parameters } = found.plan;
			self.target = target;
			self.blocks = target.blocks;
			Object.assign(self.script, {
				procedureVariant: variant,
				procedureCode: `named:${name}`,
				isProcedure: true,
				warpTimer: true,
				arguments: parameters
			});
		},
		generate(self, original, topBlockId) {
			const { script, blocks, runtime } = self;
			const found = findPlan(script.procedureVariant, runtime);
			if (!found) return original(topBlockId);
			blocks.populateProcedureCache();
			script.topBlockId = topBlockId;
			const first = firstBlockOf(found.plan.definition);
			if (first) script.stack = self.walkStack(first);
			return script;
		}
	});
}
/** Which scripts a script needs, and which can wait. */
function extendDependencies({ IRGenerator }) {
	override(IRGenerator, {
		addProcedureDependencies(self, original, variants) {
			for (const variant of variants.filter(isOwn)) {
				const { calls, plan } = findPlan(variant, runtimeOf(self.blocks));
				calls.use(self.blocks, plan);
				if (Object.hasOwn(self.procedures, variant) || self.compilingProcedures.has(variant)) continue;
				self.proceduresToCompile.set(variant, plan.definition.blockId);
			}
			original(variants.filter((variant) => !isOwn(variant)));
		},
		analyzeScript(self, original, script) {
			if (!analyzed.has(self)) {
				analyzed.add(self);
				markRecursive(self.procedures);
			}
			return original(script);
		}
	});
}
var runtimeOf = (holder) => holder.runtime;
/** A function that can call itself, directly or through others, is a generator run by `drive`. */
function markRecursive(procedures) {
	for (const start of Object.keys(procedures).filter(isOwn)) {
		const seen = /* @__PURE__ */ new Set();
		const next = [...procedures[start].dependedProcedures];
		for (let variant = next.pop(); variant !== void 0; variant = next.pop()) {
			if (seen.has(variant)) continue;
			seen.add(variant);
			next.push(...procedures[variant]?.dependedProcedures ?? []);
		}
		if (!seen.has(start)) continue;
		recursive.add(procedures[start]);
		procedures[start].yields = true;
	}
}
/** What the code of each script uses. It asks for them as it asks for a procedure, once for each sprite and clone. */
var constants = /* @__PURE__ */ new WeakMap();
var use = (self, value) => {
	let values = constants.get(self);
	if (!values) constants.set(self, values = []);
	if (!values.includes(value)) values.push(value);
	return self.evaluateOnce(`getProcedure("${CONSTANT}${values.indexOf(value)}")`);
};
/** Tree → JavaScript. */
function extendCode({ JSGenerator }) {
	const planned = (self) => findPlan(self.script.procedureVariant, runtimeOf(self.target));
	const call = (self, named, inputs) => {
		const { calls, plan } = findPlan(named.variant, runtimeOf(self.target));
		const callee = self.ir.procedures[named.variant];
		const fn = self.evaluateOnce(`getProcedure(${JSON.stringify(named.variant)})`);
		const finish = use(self, calls.finish);
		const deep = recursive.has(callee);
		const nested = recursive.has(self.script);
		let source;
		if (named.each) {
			const how = deep ? "recursive" : callee.yields ? "yields" : "plain";
			const values = [
				"runtime",
				fn,
				use(self, {
					...named.each,
					how,
					name: plan.definition.name,
					error: calls.options.error
				}),
				...inputs.map((input) => self.descendInput(input))
			].join(", ");
			source = deep && !nested ? `(yield* ${use(self, drive)}(runtime, ${use(self, each)}, [${values}]))` : `(yield* ${use(self, each)}(${values}))`;
		} else {
			const values = inputs.map((input, at) => `${use(self, convert[named.types[at]])}(${self.descendInput(input)})`).join(", ");
			if (deep) source = nested ? `(yield new ${use(self, Call)}(${fn}, [${values}]))` : `(yield* ${use(self, drive)}(runtime, ${fn}, [${values}]))`;
			else source = callee.yields ? `(yield* ${fn}(${values}))` : `${fn}(${values})`;
		}
		return named.test ? `(${finish}(${source}, globalState.thread) === true)` : `${finish}(${source}, globalState.thread)`;
	};
	override(JSGenerator, {
		descendInput(self, original, input) {
			const { named } = input.inputs;
			if (named?.kind !== "argument" && named?.kind !== "call") return original(input);
			return named.kind === "argument" ? `${use(self, readArgument)}(p${named.index}, ${JSON.stringify(named.path)})` : call(self, named, input.inputs.arguments);
		},
		descendStackedBlock(self, original, block) {
			const { named } = block.inputs;
			if (named?.kind !== "call") return original(block);
			self.source += `${call(self, named, block.inputs.arguments)};\n`;
		},
		stopScript(self, original) {
			const found = planned(self);
			if (!found) return original();
			self.source += `return ${use(self, found.plan.helpers.end)}();\n`;
		},
		stopScriptAndReturn(self, original, value) {
			const found = planned(self);
			if (!found) return original(value);
			self.source += `return ${use(self, found.plan.helpers.give)}(${value});\n`;
		},
		compile(self, original) {
			const { compiledProcedures } = self.target.blocks._cache;
			const plan = planned(self)?.plan;
			if (plan) {
				self.target = plan.definition.target;
				const names = plan.parameters.map((_, at) => `p${at}`);
				const checks = names.map((name, at) => `${use(self, plan.helpers.valid[at])}(${name})`);
				if (names.length > 0) self.source += `if (!(${checks.join(" && ")})) return ${use(self, plan.helpers.invalid)}([${names.join(", ")}]);\n`;
			}
			const factory = original();
			const values = constants.get(self);
			if (!values) return factory;
			const home = plan?.definition.scope === "global" ? plan.definition.target : null;
			return (target, getProcedure, setFunction) => factory(home ?? target, (name) => name.startsWith(CONSTANT) ? values[Number(name.slice(7))] : home ? compiledProcedures.get(name).getFunction(home) : getProcedure(name), setFunction);
		}
	});
}
//#endregion
//#region src/array-methods.ts
/**
* The methods of a JavaScript array that take no function. They work on JSON values: nothing changes the
* given array, and two objects or arrays are the same when their contents are.
*/
function plainMethod(items, method) {
	switch (method) {
		case "length": return items.length;
		case "toReversed": return [...items].reverse();
		case "toSorted": return [...items].sort();
		case "keys": return [...items.keys()];
		case "values": return [...items];
		case "entries": return [...items.entries()];
		case "pop": return items.slice(0, -1);
		case "shift": return items.slice(1);
		case "toString": return join(items, ",");
		case "toLocaleString": return join(items.map((item) => typeof item === "number" ? item.toLocaleString() : item), ",");
		default: throw new Error(`Unknown array method: ${method}`);
	}
}
/** `text` is the value as the block holds it. */
function valueMethod(items, method, text) {
	switch (method) {
		case "at": return items.at(integer(text, "at needs the number of an item"));
		case "concat": return items.concat(parseJsonOrText(text));
		case "push": return [...items, parseJsonOrText(text)];
		case "unshift": return [parseJsonOrText(text), ...items];
		case "flat": return items.flat(text.trim() === "Infinity" ? Infinity : integer(text, "flat needs a depth", 1));
		case "indexOf": return items.findIndex(sameAs(text));
		case "lastIndexOf": return lastIndex(items, sameAs(text));
		case "join": return join(items, text);
		default: throw new Error(`Unknown array method: ${method}`);
	}
}
function join(items, separator) {
	return items.map((item) => String(toScratchValue(item))).join(separator);
}
/** `indexOf` and `lastIndexOf` with the number of the item to start at; empty for the usual end. */
function searchFrom(items, method, text, start) {
	if (method !== "indexOf" && method !== "lastIndexOf") throw new Error(`Unknown array method: ${method}`);
	const matches = sameAs(text);
	const given = integer(start, `${method} needs the number of an item to start at`, method === "indexOf" ? 0 : items.length);
	const from = given < 0 ? items.length + given : given;
	if (method === "lastIndexOf") return lastIndex(items.slice(0, Math.max(from + 1, 0)), matches);
	return items.findIndex((item, index) => index >= from && matches(item));
}
function fill(items, value, start, end) {
	return [...items].fill(parseJsonOrText(value), integer(start, "fill needs a start", 0), integer(end, "fill needs an end", items.length));
}
function copyWithin(items, target, start, end) {
	return [...items].copyWithin(integer(target, "copyWithin needs the number of an item to copy to"), integer(start, "copyWithin needs a start", 0), integer(end, "copyWithin needs an end", items.length));
}
/**
* `Array.from`: the characters of a text, or the items of an array or of an object such as {"length":3}.
* A block cannot tell the number 123 from the text, so it has three characters too.
*/
function arrayFrom(text) {
	const value = parseJsonOrText(text);
	if (typeof value === "object" && value !== null) return Array.from(value, (item) => item ?? null);
	return Array.from(typeof value === "string" ? value : text);
}
function isArray(text) {
	return Array.isArray(parseJsonOrText(text));
}
function includes(items, text) {
	return items.some(sameAs(text));
}
/** An empty `end` means the end of the array. */
function slice(items, start, end) {
	return items.slice(integer(start, "slice needs a start", 0), integer(end, "slice needs an end", items.length));
}
/** `inserted` is a JSON array of the items to put in; empty for none. */
function toSpliced(items, start, count, inserted) {
	const added = inserted.trim() === "" ? [] : parseJsonOrText(inserted);
	if (!Array.isArray(added)) throw new Error("The items to insert must be a JSON array, such as [\"a\"].");
	const given = integer(start, "splice needs a start");
	const at = given < 0 ? Math.max(items.length + given, 0) : given;
	const removed = Math.max(integer(count, "splice needs how many items to remove"), 0);
	return [
		...items.slice(0, at),
		...added,
		...items.slice(at + removed)
	];
}
/** `with` of JavaScript: a copy in which one item is replaced. */
function withItem(items, index, value) {
	const given = integer(index, "with needs the number of an item");
	const at = given < 0 ? items.length + given : given;
	if (at < 0 || at >= items.length) throw new Error(`There is no item ${given}; the list has ${items.length} (from 0).`);
	const result = [...items];
	result[at] = parseJsonOrText(value);
	return result;
}
function lastIndex(items, matches) {
	let index = items.length - 1;
	while (index >= 0 && !matches(items[index])) index--;
	return index;
}
function sameAs(text) {
	const wanted = canonical(parseJsonOrText(text));
	return (item) => canonical(item) === wanted;
}
/** JSON text in which the order of an object's keys does not matter. */
function canonical(value) {
	if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
	if (typeof value !== "object" || value === null) return JSON.stringify(value);
	return `{${Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).sort().join(",")}}`;
}
/** A whole number, cut off as JavaScript does. Text that is not a number is an error, not 0. */
function integer(text, problem, whenEmpty) {
	if (text.trim() === "" && whenEmpty !== void 0) return whenEmpty;
	const value = Number(text);
	if (text.trim() === "" || !Number.isFinite(value)) throw new Error(`${problem}, not ${JSON.stringify(text)}.`);
	return Math.trunc(value);
}
//#endregion
//#region src/call-block-port.ts
/**
* Where an editor finds, on the VM's runtime, the blocks that call each function with one input per
* argument. A placed block keeps the shape it was made with, so an editor that wants placed blocks to
* follow a changed definition compares them with these and makes them again.
*/
var CALL_BLOCKS_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/call-blocks/v1");
/** Offers the port on the runtime; the returned function withdraws it. */
function offerCallBlocks(runtime, port) {
	const holder = runtime;
	holder[CALL_BLOCKS_PORT] = port;
	return () => {
		if (holder[CALL_BLOCKS_PORT] === port) delete holder[CALL_BLOCKS_PORT];
	};
}
//#endregion
//#region src/loop-control.ts
var LOOPS = /* @__PURE__ */ new Set([
	"control_repeat",
	"control_repeat_until",
	"control_while",
	"control_for_each",
	"control_forever"
]);
/** The `scope` block of Named Values runs as a loop to end its scope. It notices by itself when it was left. */
var SCOPE = "kubohiroyanamedvalues_scope";
/** Returns the state of the loop that a `break` ended. Throws, and changes nothing, when there is no loop to leave. */
function leaveLoop(thread, how, itemLoops) {
	if (!thread?.stack || !thread.stackFrames || thread.isCompiled) throw new Error(`${how} cannot be used in a compiled script.`);
	const at = findLoop(thread, how, itemLoops);
	const state = thread.stackFrames[at].executionContext ?? void 0;
	const levels = how === "break" ? at + 1 : at + 2;
	while (thread.stack.length > levels) thread.popStack();
	if (how === "continue") {
		thread.reuseStackForNextBlock(null);
		return;
	}
	thread.goToNextBlock();
	return state;
}
/** The place of the innermost loop on the stack. */
function findLoop(thread, how, itemLoops) {
	const blocks = thread.blockContainer?._blocks ?? thread.target?.blocks._blocks ?? {};
	for (let at = thread.stack.length - 2; at >= 0; at--) {
		const opcode = blocks[thread.stack[at] ?? ""]?.opcode ?? "";
		const frame = thread.stackFrames[at];
		if (frame.waitingReporter || opcode === "procedures_call") break;
		if (LOOPS.has(opcode) || itemLoops.has(opcode)) return at;
		if (frame.isLoop && !opcode.endsWith(SCOPE)) throw new Error(`${how} cannot leave the block ${opcode} of another extension.`);
	}
	throw new Error(`${how} can only be used inside a loop.`);
}
//#endregion
//#region src/try-catch.ts
/**
* `try` and the errors it catches.
*
* In the interpreter, the stack is taken back to the `try`, which the VM then runs again, for its other blocks.
* In compiled code (`compiled-control.ts`), `try` is the one of JavaScript, and an error is thrown to it.
*/
/** In the state of a running `try`. */
var TRY = "namedFunctionsTry";
/** What `throw` throws. */
var ThrownError = class extends CallFailure {
	constructor(value) {
		const message = partOf(value, "message");
		super("THROWN", message ?? String(toScratchValue(value)));
		this.value = value;
	}
};
/** The number of the blocks to run now: 1 to try, 2 after an error. The VM goes on after them by itself. */
function enterTry(blockState) {
	const state = blockState[TRY];
	if (!state) {
		blockState[TRY] = { phase: "trying" };
		return 1;
	}
	state.phase = "handling";
	return 2;
}
/** The place on the stack of the innermost `try` that would catch an error now, or -1. Custom blocks let errors through. */
function findTry(thread) {
	if (thread.isCompiled || !thread.stackFrames) return -1;
	let at = thread.stackFrames.length - 1;
	while (at >= 0 && stateOf(thread.stackFrames[at])?.phase !== "trying") at--;
	return at;
}
/** Leaves everything inside the `try` at this place, which runs next. Returns the states of the blocks that were left. */
function catchError(thread, at, error) {
	const left = thread.stackFrames.slice(at + 1).flatMap(({ executionContext }) => executionContext ? [executionContext] : []);
	Object.assign(stateOf(thread.stackFrames[at]), {
		phase: "failed",
		error
	});
	while (thread.stack.length > at + 1) thread.popStack();
	return left;
}
/** How many `try` the code of a compiled script is in, with its custom blocks. */
var compiledTries = /* @__PURE__ */ new WeakMap();
var enterCompiledTry = (thread) => {
	const outer = compiledTries.get(thread) ?? 0;
	compiledTries.set(thread, outer + 1);
	return outer;
};
var leaveCompiledTry = (thread, outer) => void compiledTries.set(thread, outer);
/** Whether an error now would be caught in this script. */
var isTrying = (thread) => thread.isCompiled ? (compiledTries.get(thread) ?? 0) > 0 : findTry(thread) >= 0;
/** Lets compiled code that waits for a promise go on with an error, which the VM itself cannot do. */
function resumeWithError(thread, error) {
	const { generator } = thread;
	if (!generator) return;
	thread.generator = { next: () => {
		thread.generator = generator;
		return generator.throw(error);
	} };
}
/** One part of the error that the blocks around the running one handle. */
function caughtPart(thread, part) {
	const blocks = thread?.blockContainer?._blocks ?? thread?.target?.blocks._blocks ?? {};
	for (let at = (thread?.stackFrames?.length ?? 0) - 2; at >= 0; at--) {
		const frame = thread.stackFrames[at];
		const state = stateOf(frame);
		if (state?.phase === "handling") return readPart(state.error, part);
		if (frame.waitingReporter || blocks[thread.stack[at] ?? ""]?.opcode === "procedures_call") break;
	}
	throw new Error("caught error can only be used after an error, in the lower part of try.");
}
function readPart(error, part) {
	const message = error instanceof Error ? error.message : String(error);
	const own = ownCode(error) ?? "CALL_FAILED";
	const code = error instanceof ThrownError ? partOf(error.value, "code") ?? own : own;
	if (part === "message") return message;
	if (part === "code") return code;
	return error instanceof ThrownError ? error.value : {
		code,
		message
	};
}
/** Errors of other extensions often have a code such as `INVALID_JSON`. */
function ownCode(error) {
	const code = error instanceof Error ? error.code : void 0;
	return typeof code === "string" && code !== "" ? code : void 0;
}
function partOf(value, name) {
	const part = typeof value === "object" && value !== null && Object.hasOwn(value, name) ? value[name] : void 0;
	return typeof part === "string" ? part : void 0;
}
var stateOf = ({ executionContext }) => executionContext?.[TRY];
//#endregion
//#region src/equality.ts
/**
* Whether two values of blocks are the same.
*
* A project cannot see whether a value is the number 3 or the text "3", and the VM changes one into the other
* on its own, so numbers, true and false are compared by the text they show. That text has to be the same to
* the letter: "Apple" is not "apple", and "1.0" is not "1".
*/
/** An array or an object from JSON text; anything else stays the text it is. */
function readCompared(text) {
	const value = parseJsonOrText(text);
	return isNested(value) ? value : text;
}
/**
* An item of a Scratch list as an array holds it. Only text that a number shows itself becomes one, so that
* "007" and the digits of a long identification number stay as they are.
*/
function readItem(text) {
	const value = parseJsonOrText(text);
	return isNested(value) || typeof value === "boolean" || typeof value === "number" && String(value) === text ? value : text;
}
/** Compares arrays and objects at every depth. The order of the keys of an object does not matter. */
function deepEqual(left, right) {
	return sameDeep(readCompared(left), readCompared(right));
}
/**
* Compares one level of arrays and objects. As in JavaScript, where two arrays made separately are not the
* same, an array or object inside is never equal to another: JSON text has no identity to compare.
*/
function shallowEqual(left, right) {
	return sameContents(readCompared(left), readCompared(right), sameText);
}
function sameDeep(left, right) {
	return sameContents(left, right, sameDeep);
}
function sameContents(left, right, same) {
	if (!isNested(left) || !isNested(right)) return sameText(left, right);
	if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((item, index) => same(item, right[index]));
	const keys = Object.keys(left);
	return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key) && same(left[key], right[key]));
}
function sameText(left, right) {
	if (isNested(left) || isNested(right)) return false;
	if (left === null || right === null) return left === right;
	return String(left) === String(right);
}
function isNested(value) {
	return typeof value === "object" && value !== null;
}
//#endregion
//#region src/definition-block-port.ts
/**
* Where an editor finds, on the VM's runtime, how to make the hats that show their arguments as blocks.
* A placed hat keeps the shape it was made with, so changing what it defines means making it again.
*/
var DEFINITION_BLOCKS_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/definition-blocks/v1");
/** Offers the port on the runtime; the returned function withdraws it. */
function offerDefinitionBlocks(runtime, port) {
	const holder = runtime;
	holder[DEFINITION_BLOCKS_PORT] = port;
	return () => {
		if (holder[DEFINITION_BLOCKS_PORT] === port) delete holder[DEFINITION_BLOCKS_PORT];
	};
}
//#endregion
//#region node_modules/.pnpm/@kubohiroya+turbowarp-runtime-adapter@0.8.1/node_modules/@kubohiroya/turbowarp-runtime-adapter/dist/ports.js
var FUNCTION_CALLS_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/function-calls/v1");
//#endregion
//#region src/function-calls-port.ts
/** Reads `function argument [a]` with typed text, or a block that stands for one argument. */
function readArgumentBlock(block, blocks, opcodes) {
	if (block.opcode === opcodes.named) {
		const info = block.mutation?.blockInfo;
		return typeof info?.argumentName === "string" ? info.argumentName : void 0;
	}
	if (block.opcode !== opcodes.path) return void 0;
	try {
		const path = readLiteralInput(block, blocks, "PATH").trim();
		return path === "" || path.includes(".") ? void 0 : path;
	} catch {
		return;
	}
}
/** Offers the port on the runtime; the returned function withdraws it. */
function offerFunctionCalls(runtime, port) {
	const holder = runtime;
	holder[FUNCTION_CALLS_PORT] = port;
	return () => {
		if (holder[FUNCTION_CALLS_PORT] === port) delete holder[FUNCTION_CALLS_PORT];
	};
}
//#endregion
//#region src/function-value-port.ts
/**
* Where another extension finds, on the VM's runtime, the value of the function that a `function` block
* names, without running the block. Named Values reads its constants this way.
*/
var FUNCTION_VALUES_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/function-values/v1");
/** Offers the port on the runtime; the returned function withdraws it. */
function offerFunctionValues(runtime, port) {
	const holder = runtime;
	holder[FUNCTION_VALUES_PORT] = port;
	return () => {
		if (holder[FUNCTION_VALUES_PORT] === port) delete holder[FUNCTION_VALUES_PORT];
	};
}
//#endregion
//#region src/item-blocks-port.ts
var ITEM_BLOCKS_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/item-blocks/v1");
function offerItemBlocks(runtime, port) {
	const holder = runtime;
	holder[ITEM_BLOCKS_PORT] = port;
	return () => {
		if (holder[ITEM_BLOCKS_PORT] === port) delete holder[ITEM_BLOCKS_PORT];
	};
}
//#endregion
//#region src/palette.ts
/** Blocks for arrays and comparing. They leave this palette once an extension of their own offers them. */
var ITEM_BLOCKS = [
	"mapList",
	"filterList",
	"reduceList",
	"forEachItem",
	"currentItem",
	"currentItemNumber",
	"arrayWithFunction",
	"arrayTest",
	"arrayReduce",
	"arrayForEach",
	"arrayPlain",
	"arrayWithValue",
	"arrayIncludes",
	"arraySlice",
	"arraySplice",
	"arrayReplace",
	"arraySearchFrom",
	"arrayFill",
	"arrayCopyWithin",
	"arrayFromValue",
	"arrayIsArray",
	"listAsArray",
	"shallowEquals",
	"deepEquals",
	"equalsWithFunction"
];
var PALETTE = [
	{
		label: "Make",
		labelJa: "作る",
		opcodes: [
			"defineFunctionWithArguments",
			"namedArgument",
			"returnValue"
		]
	},
	{
		label: "Call",
		labelJa: "呼び出す",
		opcodes: [
			"callFunctionWithInputs",
			"functionReference",
			"anonymousFunction",
			"lastError"
		]
	},
	{
		label: "Loops",
		labelJa: "繰り返し",
		opcodes: ["breakLoop", "continueLoop"]
	},
	{
		label: "Errors",
		labelJa: "エラー",
		opcodes: [
			"tryCatch",
			"throwError",
			"caughtError"
		]
	},
	{
		label: "Call and wait later",
		labelJa: "始めて、あとで待つ",
		opcodes: [
			"startFunctionWithInputs",
			"awaitBranches",
			"awaitedResult",
			"awaitedError",
			"awaitResult",
			"awaitAll",
			"isSettled"
		]
	},
	{
		label: "With JSON",
		labelJa: "JSON で書く",
		more: true,
		opcodes: [
			"defineFunction",
			"callFunction",
			"callFunctionFromMenu",
			"startFunction",
			"functionArgument",
			"functionArgumentsJson",
			"isDefined"
		]
	},
	{
		label: "Declare a schema",
		labelJa: "Schema を宣言する",
		more: true,
		opcodes: [
			"defineSchema",
			"schemaProperty",
			"schemaPropertySchema",
			"schemaPropertyArraySchema",
			"schemaPropertyFunction",
			"schemaConstraint",
			"schemaAllowedValues",
			"schemaAdditionalProperties",
			"schemaJson",
			"isSchemaDefined"
		]
	}
];
//#endregion
//#region src/errors-port.ts
var ERRORS_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/errors/v1");
/** Offers the port, and watches the blocks of every extension but the one with this prefix. */
function catchErrors(runtime, ownPrefix, catcher) {
	const holder = runtime;
	const port = { catches: (thread) => catcher.catches(thread) };
	holder[ERRORS_PORT] = port;
	const original = holder.getOpcodeFunction;
	const watched = /* @__PURE__ */ new WeakMap();
	let active = true;
	const watch = (primitive) => {
		let found = watched.get(primitive);
		if (found) return found;
		found = function(args, util) {
			const thread = util?.thread;
			let result;
			try {
				result = primitive.call(this, args, util);
			} catch (error) {
				if (!active || !thread || !catcher.catches(thread)) throw error;
				return catcher.fail(thread, error, false);
			}
			if (!isThenable(result) || !active || !thread || !catcher.catches(thread)) return result;
			const waiting = result;
			return { then: (done, failed) => waiting.then(done, (error) => active && catcher.catches(thread) ? catcher.fail(thread, error, true) : failed(error)) };
		};
		watched.set(primitive, found);
		return found;
	};
	const replacement = function(opcode) {
		const primitive = original.call(this, opcode);
		return primitive && isOfExtension(runtime, opcode) && !opcode.startsWith(ownPrefix) ? watch(primitive) : primitive;
	};
	if (original) holder.getOpcodeFunction = replacement;
	return () => {
		active = false;
		if (holder[ERRORS_PORT] === port) delete holder[ERRORS_PORT];
		if (holder.getOpcodeFunction === replacement) holder.getOpcodeFunction = original;
	};
}
/** The blocks of the VM itself do not fail. */
function isOfExtension(runtime, opcode) {
	return (runtime._blockInfo ?? []).some(({ id }) => opcode.startsWith(`${id}_`));
}
var isThenable = (value) => typeof value === "object" && value !== null && typeof value.then === "function";
//#endregion
//#region src/schema-port.ts
/**
* Where another extension finds, on the VM's runtime, the JSON Schema that a name or JSON text stands for, as in the
* `args schema` of a function. Named Values reads the schema declared for the items of a list this way.
*/
var SCHEMAS_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/schemas/v1");
/** Offers the port on the runtime; the returned function withdraws it. */
function offerSchemas(runtime, port) {
	const holder = runtime;
	holder[SCHEMAS_PORT] = port;
	return () => {
		if (holder[SCHEMAS_PORT] === port) delete holder[SCHEMAS_PORT];
	};
}
//#endregion
//#region node_modules/.pnpm/@kubohiroya+turbowarp-runtime-adapter@0.8.1/node_modules/@kubohiroya/turbowarp-runtime-adapter/dist/definition-icons.js
/** Drawn in a box of 16 by 16, in the colour of the text beside it. */
var PATHS = {
	general: { d: "M2.5 2.5h5l6 6-5 5-6-6zM5.4 5.4h.01" },
	event: {
		d: "M9.2 1.5 3.5 9h3.7l-.9 5.5L12.5 7H8.6z",
		filled: true
	},
	all: { d: "M6 7.5a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6M1.7 13.2c0-2.6 1.8-4 4.3-4s4.3 1.4 4.3 4M10.4 3.1a2.3 2.3 0 0 1 0 4.2M11.7 9.5c1.6.5 2.6 1.8 2.6 3.7" },
	sprite: { d: "M8 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M3.3 13.5c0-2.8 1.9-4.2 4.7-4.2s4.7 1.4 4.7 4.2" },
	stage: { d: "M2 3h12v8H2zM5.5 13.7h5M8 11v2.7" },
	missing: { d: "M8 2.2 14.3 13.3H1.7zM8 6.3v3.4M8 11.6h.01" }
};
var SVG = "http://www.w3.org/2000/svg";
function drawIcon(document, name) {
	const { d, filled } = PATHS[name];
	const svg = document.createElementNS(SVG, "svg");
	const path = document.createElementNS(SVG, "path");
	const set = (element, attributes) => {
		for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
	};
	set(svg, {
		viewBox: "0 0 16 16",
		width: "16",
		height: "16",
		"aria-hidden": "true",
		"data-icon": name
	});
	set(path, {
		d,
		fill: filled ? "currentColor" : "none",
		stroke: "currentColor",
		"stroke-width": "1.5",
		"stroke-linecap": "round",
		"stroke-linejoin": "round"
	});
	svg.append(path);
	return svg;
}
//#endregion
//#region node_modules/.pnpm/@kubohiroya+turbowarp-runtime-adapter@0.8.1/node_modules/@kubohiroya/turbowarp-runtime-adapter/dist/cascading-menu.js
var STYLE$1 = `
.kubohiroya-cascade{display:flex;max-height:300px;color:#fff;font:bold 13px "Helvetica Neue",Helvetica,sans-serif}
.kubohiroya-cascade ul{list-style:none;margin:0;padding:4px 0;overflow-y:auto;min-width:96px;max-width:240px}
.kubohiroya-cascade ul+ul{border-inline-start:1px solid rgba(255,255,255,.4)}
.kubohiroya-cascade li{padding:7px 12px;cursor:pointer;white-space:nowrap;border-radius:4px;outline:none}
.kubohiroya-cascade li{display:flex;align-items:center;gap:7px}
.kubohiroya-cascade li span{flex:1;overflow:hidden;text-overflow:ellipsis}
.kubohiroya-cascade svg{flex:none}
.kubohiroya-cascade li[aria-expanded]::after{content:"\\25B8";padding-inline-start:10px;opacity:.8}
.kubohiroya-cascade li[aria-expanded=true],.kubohiroya-cascade li[aria-checked]:hover,.kubohiroya-cascade li[aria-checked]:focus{background:rgba(0,0,0,.22)}
.kubohiroya-cascade li[aria-checked]::before{content:"";width:12px}
.kubohiroya-cascade li[aria-checked=true]::before{content:"\\2713"}`;
/**
* Opens the menus that hold definitions by owner: the owners on one side, and beside them what the chosen one
* defines. The menu itself, what it saves and what it shows stay those of ScratchBlocks, so a project is the same in an
* editor without this. Returns how to undo it, or undefined where ScratchBlocks does not have what this needs.
*/
function installCascadingMenus(blockly, read) {
	const { FieldDropdown, DropDownDiv } = blockly ?? {};
	const prototype = FieldDropdown?.prototype;
	if (typeof prototype?.showEditor_ !== "function" || typeof DropDownDiv?.show !== "function") return void 0;
	const original = prototype.showEditor_;
	let installed = true;
	const showEditor = function(...args) {
		const { sourceBlock_: block, name, fieldGroup_ } = this;
		const groups = installed && block && name && fieldGroup_ ? read(block.type, name) : void 0;
		if (!groups || groups.length < 2) return original.apply(this, args);
		open(this, block, fieldGroup_, groups, blockly);
	};
	prototype.showEditor_ = showEditor;
	return () => {
		installed = false;
		if (prototype.showEditor_ === showEditor) prototype.showEditor_ = original;
	};
}
function open(field, block, anchor, groups, { DropDownDiv, Events }) {
	DropDownDiv.hideWithoutAnimation();
	DropDownDiv.clearContent();
	const content = DropDownDiv.getContentDiv();
	const { ownerDocument: document } = content;
	const current = field.getValue();
	const style = document.createElement("style");
	style.textContent = STYLE$1;
	const menu = document.createElement("div");
	menu.className = "kubohiroya-cascade";
	menu.dir = block.RTL ? "rtl" : "ltr";
	const owners = list(document, menu);
	const items = list(document, menu);
	const choose = (value) => {
		const valid = field.callValidator ? field.callValidator(value) : value;
		if (valid !== null) field.setValue(valid);
		DropDownDiv.hide();
		Events?.setGroup(false);
	};
	const ownerRows = groups.map((group) => {
		const row = add(owners, group.text, "aria-expanded", group.icon);
		const show = () => {
			if (row.getAttribute("aria-expanded") === "true") return;
			for (const other of ownerRows) other.setAttribute("aria-expanded", String(other === row));
			items.replaceChildren();
			items.setAttribute("aria-label", group.text);
			for (const { text, value, icon } of group.items) {
				const item = add(items, text, "aria-checked", icon);
				item.setAttribute("role", "menuitemradio");
				item.setAttribute("aria-checked", String(value === current));
				item.addEventListener("click", () => choose(value));
			}
		};
		row.addEventListener("pointerenter", (event) => {
			if (event.pointerType === "mouse") row.focus();
		});
		row.addEventListener("click", show);
		row.addEventListener("focus", show);
		return row;
	});
	menu.addEventListener("keydown", (event) => {
		const row = document.activeElement;
		const inItems = row?.parentElement === items;
		const step = (to) => to?.focus();
		const [forward, back] = block.RTL ? ["ArrowLeft", "ArrowRight"] : ["ArrowRight", "ArrowLeft"];
		if (event.key === "ArrowDown") step(row?.nextElementSibling);
		else if (event.key === "ArrowUp") step(row?.previousElementSibling);
		else if (event.key === back && inItems) step(owners.querySelector("[aria-expanded=true]"));
		else if ([
			forward,
			"Enter",
			" "
		].includes(event.key) && !inItems) step(items.querySelector("[aria-checked=true]") ?? items.firstElementChild);
		else if (event.key === "Enter" || event.key === " ") row?.click();
		else if (event.key === "Escape") DropDownDiv.hide();
		else return;
		event.preventDefault();
		event.stopPropagation();
	});
	content.append(style, menu);
	const chosen = Math.max(0, groups.findIndex((group) => group.items.some(({ value }) => value === current)));
	let width = 0;
	let height = 0;
	for (const row of [...ownerRows, ownerRows[chosen]]) {
		row.click();
		width = Math.max(width, items.offsetWidth);
		height = Math.max(height, items.offsetHeight);
	}
	items.style.minWidth = `${width}px`;
	menu.style.minHeight = `${Math.max(height, owners.offsetHeight)}px`;
	field.dropDownOpen_ = true;
	DropDownDiv.setColour(block.getColour(), block.getColourTertiary());
	DropDownDiv.setCategory?.(block.getCategory?.() ?? null);
	DropDownDiv.setBoundsElement(block.workspace.getParentSvg().parentNode);
	const { left, top, width: across, bottom } = anchor.getBoundingClientRect();
	DropDownDiv.show(field, left + across / 2, bottom, left + across / 2, top, () => field.onHide?.());
	ownerRows[chosen].focus();
	if (block.getColourQuaternary) field.box_?.setAttribute("fill", block.getColourQuaternary());
}
function list(document, menu) {
	const element = document.createElement("ul");
	element.setAttribute("role", "menu");
	menu.append(element);
	return element;
}
function add(parent, text, state, icon) {
	const row = parent.ownerDocument.createElement("li");
	const label = parent.ownerDocument.createElement("span");
	label.textContent = text;
	if (icon) row.append(drawIcon(parent.ownerDocument, icon));
	row.append(label);
	row.title = text;
	row.tabIndex = -1;
	row.setAttribute("role", "menuitem");
	row.setAttribute(state, "false");
	parent.append(row);
	return row;
}
//#endregion
//#region node_modules/.pnpm/@kubohiroya+turbowarp-runtime-adapter@0.8.1/node_modules/@kubohiroya/turbowarp-runtime-adapter/dist/block-editor.js
/** Changes of blocks that the VM and undo have to follow. */
function blockEdits({ Events, Xml }) {
	return {
		/** Without telling anyone. */
		quietly(run) {
			Events.disable();
			try {
				run();
			} finally {
				Events.enable();
			}
		},
		/** One step for undo. */
		together(run, group = true) {
			const outer = Events.getGroup();
			if (!outer) Events.setGroup(group);
			try {
				run();
			} finally {
				if (!outer) Events.setGroup(false);
			}
		},
		/** Changes what a block saves, and tells the VM and undo. */
		change(block, run) {
			const before = Xml.domToText(block.mutationToDom());
			run();
			const after = Xml.domToText(block.mutationToDom());
			if (before !== after && Events.isEnabled()) Events.fire(new Events.BlockChange(block, "mutation", null, before, after));
		},
		/** Takes what is in inputs out of them. What someone put there stays beside the block. */
		empty(block, inputs) {
			for (const input of inputs) {
				const connection = block.getInput(input)?.connection;
				const child = connection?.targetBlock();
				connection?.setShadowDom(null);
				if (child?.isShadow()) child.dispose();
				else if (child) {
					child.unplug();
					child.bumpNeighbours_?.();
				}
			}
			Events.fireNow_?.();
		}
	};
}
/** The definition that the editor gave, kept on the extended one. */
var GIVEN = Symbol.for("@kubohiroya/turbowarp-runtime-adapter/given-definition");
/** What extends each block, kept on the blocks for other extensions that have a copy of this. */
var EXTENSIONS = Symbol.for("@kubohiroya/turbowarp-runtime-adapter/block-extensions");
/**
* The editor defines its blocks again after a change of language or colours, so every definition is extended. `owner` is
* the extension: loaded again, it takes the place of what it did before, while other extensions of the block stay.
*/
function extendBlock(blocks, type, owner, wrap) {
	const holder = blocks;
	if (!holder[EXTENSIONS]) Object.defineProperty(blocks, EXTENSIONS, {
		value: /* @__PURE__ */ new Map(),
		configurable: true
	});
	const all = holder[EXTENSIONS];
	const known = all.get(type);
	if (known && Object.getOwnPropertyDescriptor(blocks, type)?.set === known.set) {
		known.wraps.set(owner, wrap);
		blocks[type] = blocks[type];
		return;
	}
	const wraps = /* @__PURE__ */ new Map([[owner, wrap]]);
	let current;
	const set = (definition) => {
		const given = definition && (Reflect.get(definition, GIVEN) ?? definition);
		current = given && Object.assign([...wraps.values()].reduce((before, next) => next(before), given), { [GIVEN]: given });
	};
	set(blocks[type]);
	all.set(type, {
		wraps,
		set
	});
	Object.defineProperty(blocks, type, {
		configurable: true,
		enumerable: true,
		get: () => current,
		set
	});
}
//#endregion
//#region src/function-dialog.ts
var functionTexts = (japanese) => japanese ? {
	make: "関数を作る",
	makeTitle: (where) => `新しい関数（${where}）`,
	change: "関数を変える…",
	changeTitle: (name) => `関数「${name}」を変える`,
	name: "関数の名前",
	parameters: "引数",
	parameter: (at) => `引数${at}の名前`,
	type: (at) => `引数${at}の種類`,
	noParameters: "引数はありません。",
	add: "引数を追加",
	remove: (name) => `引数「${name}」を削除する`,
	removeShort: "削除",
	move: (name) => `引数「${name}」を並べ替える（ドラッグ、または上下の矢印キー）`,
	onlyDigits: "数字だけの引数の名前は使えません。並び順を保てないためです。",
	types: {
		number: "数値",
		integer: "整数",
		string: "テキスト",
		boolean: "真偽",
		function: "関数"
	},
	scope: "範囲",
	global: "すべて",
	sprite: "このスプライトのみ",
	stageScope: "ステージの関数の範囲は、いつも「すべて」です。",
	ok: "OK",
	cancel: "キャンセル",
	empty: "名前を入れてください。",
	taken: (name) => `「${name}」は、ここにもう定義されています。`,
	emptyParameter: "引数の名前を入れてください。",
	takenParameter: (name) => `引数「${name}」が2つあります。`,
	define: ["関数", "引数"],
	stage: "ステージ",
	within: (owner, name) => `${owner}：${name}`,
	missing: (name) => `⚠ ${name}（定義なし）`,
	missingGroup: "定義なし",
	argument: "引数"
} : {
	make: "Make a function",
	makeTitle: (where) => `New function in ${where}`,
	change: "Change function…",
	changeTitle: (name) => `Change function "${name}"`,
	name: "Name of the function",
	parameters: "Arguments",
	parameter: (at) => `Name of argument ${at}`,
	type: (at) => `Type of argument ${at}`,
	noParameters: "No arguments.",
	add: "Add an argument",
	remove: (name) => `Delete the argument "${name}"`,
	removeShort: "Delete",
	move: (name) => `Move the argument "${name}" (drag, or the up and down keys)`,
	onlyDigits: "The name of an argument cannot be only digits, as its place would not be kept.",
	types: {
		number: "number",
		integer: "integer",
		string: "text",
		boolean: "true or false",
		function: "function"
	},
	scope: "Scope",
	global: "For all sprites",
	sprite: "For this sprite only",
	stageScope: "A function of the stage is for all sprites.",
	ok: "OK",
	cancel: "Cancel",
	empty: "Enter a name.",
	taken: (name) => `"${name}" is already defined here.`,
	emptyParameter: "Enter a name for the argument.",
	takenParameter: (name) => `There are two arguments "${name}".`,
	define: ["function", "arguments"],
	stage: "Stage",
	within: (owner, name) => `${owner}: ${name}`,
	missing: (name) => `⚠ ${name} (not defined)`,
	missingGroup: "Not defined",
	argument: "argument "
};
var STYLE = `
.kubohiroya-function{box-sizing:border-box;width:min(460px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;padding:20px;border:0;border-radius:8px;background:#fff;color:#2e3440;color-scheme:light;font:14px/1.5 "Helvetica Neue",Helvetica,Arial,sans-serif;box-shadow:0 8px 32px rgba(0,0,0,.35)}
.kubohiroya-function::backdrop{background:rgba(0,0,0,.45)}
.kubohiroya-function h2{margin:0 0 12px;font-size:18px}
.kubohiroya-function .note{margin:4px 0;color:#5b6472;font-size:12px}
.kubohiroya-function .problem{min-height:1.5em;margin:4px 0;color:#b3261e}
.kubohiroya-function input[type=text],.kubohiroya-function select{box-sizing:border-box;padding:8px;border:1px solid #8a93a3;border-radius:4px;background:#fff;color:inherit;font:inherit}
.kubohiroya-function label>input[type=text]{display:block;width:100%;margin-top:4px}
.kubohiroya-function fieldset{margin:12px 0;padding:0;border:0}
.kubohiroya-function legend{padding:0;font-weight:bold}
.kubohiroya-function fieldset label{display:inline-flex;align-items:center;gap:6px;margin-inline-end:18px;padding:4px 0}
.kubohiroya-function svg{flex:none}
.kubohiroya-function .row{display:flex;gap:8px;margin:6px 0}
.kubohiroya-function .row input{flex:1;min-width:0}
.kubohiroya-function .row{position:relative;background:#fff}
.kubohiroya-function .row.dragged{z-index:1;border-radius:4px;box-shadow:0 2px 10px rgba(0,0,0,.35)}
.kubohiroya-function button.handle{flex:none;padding:0 6px;border-color:transparent;color:#5b6472;cursor:grab;touch-action:none}
.kubohiroya-function .dragged button.handle{cursor:grabbing}
.kubohiroya-function menu{display:flex;justify-content:flex-end;gap:8px;margin:16px 0 0;padding:0}
.kubohiroya-function button{padding:7px 14px;border:1px solid #8a93a3;border-radius:4px;background:#fff;color:inherit;font:inherit;cursor:pointer}
.kubohiroya-function button.main{border-color:#0b7a5a;background:#0b7a5a;color:#fff}`;
function openFunctionDialog({ document, texts, title, initial, isStage, isTaken }, onEntered) {
	const make = (tag, set = {}, ...children) => {
		const element = document.createElement(tag);
		Object.assign(element, set);
		element.append(...children);
		return element;
	};
	const dialog = make("dialog", { className: "kubohiroya-function" });
	for (const event of [
		"keydown",
		"keyup",
		"keypress"
	]) dialog.addEventListener(event, (given) => given.stopPropagation());
	dialog.addEventListener("close", () => dialog.remove());
	const name = make("input", {
		type: "text",
		value: initial.name,
		autocomplete: "off"
	});
	const problem = make("p", { className: "problem" });
	problem.setAttribute("role", "alert");
	const rows = make("div");
	let parameters = initial.parameters.map((parameter) => ({ ...parameter }));
	/** The row stays where it is in the page, and the others move around it: a touch ends when its element is moved. */
	const drag = (row, parameter, start) => {
		const { pointerId } = start;
		const handle = start.currentTarget;
		const from = row.offsetTop - dialog.scrollTop - start.clientY;
		const middle = (element) => element.offsetTop + element.offsetHeight / 2;
		row.classList.add("dragged");
		handle.setPointerCapture(pointerId);
		const move = (event) => {
			if (event.pointerId !== pointerId) return;
			const top = from + event.clientY + dialog.scrollTop;
			const centre = top + row.offsetHeight / 2;
			for (let other = row.previousElementSibling; other && centre < middle(other); other = row.previousElementSibling) row.after(other);
			for (let other = row.nextElementSibling; other && centre > middle(other); other = row.nextElementSibling) row.before(other);
			row.style.top = `0`;
			row.style.top = `${top - row.offsetTop}px`;
		};
		const end = (event) => {
			if (event.pointerId !== pointerId) return;
			handle.removeEventListener("pointermove", move);
			handle.removeEventListener("pointerup", end);
			handle.removeEventListener("pointercancel", end);
			if (event.type === "pointerup") place(parameter, [...rows.children].indexOf(row));
			else showRows();
		};
		handle.addEventListener("pointermove", move);
		handle.addEventListener("pointerup", end);
		handle.addEventListener("pointercancel", end);
	};
	const place = (parameter, index) => {
		const others = parameters.filter((other) => other !== parameter);
		others.splice(Math.max(0, Math.min(index, others.length)), 0, parameter);
		parameters = others;
		showRows();
		rows.querySelectorAll(".handle")[parameters.indexOf(parameter)]?.focus();
	};
	const showRows = (focus) => {
		const inputs = [];
		rows.replaceChildren(...parameters.map((parameter, index) => {
			const input = make("input", {
				type: "text",
				value: parameter.name,
				autocomplete: "off",
				oninput: () => {
					parameter.name = input.value;
					problem.textContent = "";
				}
			});
			input.setAttribute("aria-label", texts.parameter(index + 1));
			inputs.push(input);
			const type = make("select", { onchange: () => {
				parameter.type = type.value;
			} }, ...[
				"number",
				"string",
				"boolean",
				"function",
				...parameter.type === "integer" ? ["integer"] : []
			].map((value) => make("option", {
				value,
				selected: value === parameter.type
			}, texts.types[value])));
			type.setAttribute("aria-label", texts.type(index + 1));
			const remove = make("button", {
				type: "button",
				onclick: () => {
					parameters = parameters.filter((other) => other !== parameter);
					showRows();
				}
			}, texts.removeShort);
			remove.setAttribute("aria-label", texts.remove(parameter.name));
			const handle = make("button", {
				type: "button",
				className: "handle"
			}, "⠿");
			handle.setAttribute("aria-label", texts.move(parameter.name));
			const row = make("div", { className: "row" }, handle, input, type, remove);
			handle.addEventListener("pointerdown", (event) => {
				if (event.button === 0) drag(row, parameter, event);
			});
			handle.addEventListener("keydown", ({ key }) => {
				const step = key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0;
				if (step) place(parameter, parameters.indexOf(parameter) + step);
			});
			return row;
		}), ...parameters.length ? [] : [make("p", { className: "note" }, texts.noParameters)]);
		if (focus !== void 0) inputs[focus]?.select();
	};
	showRows();
	const add = make("button", {
		type: "button",
		onclick: () => {
			const taken = new Set(parameters.map((parameter) => parameter.name));
			let free = [..."abcdefgh"].find((letter) => !taken.has(letter));
			for (let at = parameters.length + 1; !free; at += 1) if (!taken.has(`${texts.argument}${at}`)) free = `${texts.argument}${at}`;
			parameters.push({
				name: free,
				type: "number"
			});
			showRows(parameters.length - 1);
		}
	}, texts.add);
	const scopes = [["global", "all"], ["sprite", "sprite"]].map(([scope, icon]) => {
		const input = make("input", {
			type: "radio",
			name: "scope",
			value: scope,
			checked: scope === initial.scope
		});
		return {
			scope,
			input,
			label: make("label", {}, input, drawIcon(document, icon), texts[scope])
		};
	});
	const form = make("form", { noValidate: true }, make("h2", {}, title), make("label", {}, texts.name, name), problem, make("fieldset", {}, make("legend", {}, texts.parameters), rows, add), isStage ? make("p", { className: "note" }, texts.stageScope) : make("fieldset", {}, make("legend", {}, texts.scope), ...scopes.map(({ label }) => label)), make("menu", {}, make("button", {
		type: "button",
		onclick: () => dialog.close()
	}, texts.cancel), make("button", {
		type: "submit",
		className: "main"
	}, texts.ok)));
	form.addEventListener("submit", (event) => {
		event.preventDefault();
		const entered = parameters.map((parameter) => ({
			...parameter,
			name: parameter.name.trim()
		}));
		const twice = entered.find((parameter, index) => entered.findIndex((other) => other.name === parameter.name) !== index);
		const own = name.value.trim();
		const found = !own ? texts.empty : isTaken(own) ? texts.taken(own) : entered.some((parameter) => !parameter.name) ? texts.emptyParameter : entered.some((parameter) => /^\d+$/u.test(parameter.name)) ? texts.onlyDigits : twice ? texts.takenParameter(twice.name) : void 0;
		if (found) {
			problem.textContent = found;
			return;
		}
		dialog.close();
		onEntered({
			name: own,
			parameters: entered,
			scope: isStage ? "global" : scopes.find(({ input }) => input.checked)?.scope ?? "global"
		});
	});
	dialog.append(make("style", { textContent: STYLE }), form);
	dialog.setAttribute("aria-label", title);
	document.body.append(dialog);
	dialog.showModal();
	name.select();
}
//#endregion
//#region src/function-editor.ts
/**
* Functions with an id in the editor: the dialog puts a hat into the code, the call blocks choose a function from a
* menu by owner, and everything that names a function follows a change of it. The block definitions of the editor are
* extended here, so neither TurboWarp nor TurboWarp Plus Editor has to know about them.
*/
var HEAD = "HEAD";
var FIELD = "FUNCTION";
var LINE = 16;
/** What a menu offers in a sprite, by owner. Every function that is not only for this sprite is under the one that defines it. */
function functionGroups(host, target) {
	const texts = host.texts();
	const groups = /* @__PURE__ */ new Map();
	const visible = [...host.functions(target)].sort((left, right) => Number(right.scope === "sprite") - Number(left.scope === "sprite"));
	for (const definition of visible) {
		const own = definition.scope === "sprite";
		const owner = own ? "" : definition.target.id ?? definition.targetName;
		const group = groups.get(owner) ?? (own ? {
			text: texts.sprite,
			icon: "sprite",
			items: []
		} : definition.target.isStage ? {
			text: texts.stage,
			icon: "stage",
			items: []
		} : {
			text: definition.targetName,
			icon: "all",
			items: []
		});
		groups.set(owner, group);
		group.items.push({
			text: definition.name,
			value: functionKey(definition)
		});
	}
	return [...groups.values()];
}
/** What a block shows for the function it names. */
function functionLabel(host, key, target) {
	const texts = host.texts();
	const saved = readFunctionKey(key);
	const found = saved && host.functions(target).find(({ id }) => id === saved.id);
	if (!found) return saved ? texts.missing(saved.name) : key;
	if (target && sameSprite(found.target, target)) return found.name;
	return texts.within(found.target.isStage ? texts.stage : found.targetName, found.name);
}
function installFunctionEditor(blockly, host, document) {
	const editor = blockly;
	const { Blocks, Events, Xml, FieldDropdown, FieldImage } = editor;
	const { opcodes } = host;
	const isCall = (opcode) => opcodes.calls.includes(opcode);
	/** The sprite whose blocks the workspace has. */
	const shownTarget = () => host.editedTarget();
	let lastGroup = "";
	/** What made the blocks that came last, so that the new id of a copy is one step of undo with the copy. */
	let created;
	const withItsCreation = (block, run) => {
		Events.fireNow_();
		const own = created?.ids?.includes(block.id) ? created : void 0;
		if (own) own.group || (own.group = newFunctionId());
		const outer = Events.getGroup();
		Events.setGroup(own?.group ?? true);
		try {
			run();
			Events.fireNow_();
			if (own?.xml && own.ids?.[0] === block.id) own.xml = Xml.blockToDomWithXY(block);
		} finally {
			created = void 0;
			Events.setGroup(outer || false);
		}
	};
	const { quietly, together, change: changeSaved, empty } = blockEdits(editor);
	const infoOf = (block) => JSON.parse(block.blockInfoText || "{}");
	const shapeOf = (block) => readCallShape({ mutation: { blockInfo: infoOf(block) } }, void 0);
	const valuesOf = (block) => readDefinitionValues({ blockInfo: infoOf(block) });
	const dom = (xml) => Xml.textToDom(`<xml>${xml}</xml>`).firstElementChild;
	const mutationXml = (info) => {
		const mutation = document.createElement("mutation");
		mutation.setAttribute("blockInfo", JSON.stringify(info));
		return mutation;
	};
	/** Undo has it from text made of an element of the page, so in small letters. */
	const savedText = (mutation) => mutation.getAttribute("blockInfo") ?? mutation.getAttribute("blockinfo") ?? "{}";
	const shadowOf = ({ type }) => type === "boolean" ? null : dom(type === "string" || type === "function" ? "<shadow type=\"text\"><field name=\"TEXT\"></field></shadow>" : "<shadow type=\"math_number\"><field name=\"NUM\">0</field></shadow>");
	const argumentShadow = (info) => {
		const text = JSON.stringify(info).replace(/[<>&'"]/gu, (character) => `&#${character.charCodeAt(0)};`);
		return dom(`<shadow type="${opcodes.argument}"><mutation blockInfo="${text}"></mutation></shadow>`);
	};
	const redraw = (block, run) => {
		const { rendered } = block;
		block.rendered = false;
		run();
		block.rendered = rendered;
		if (rendered && !block.isInsertionMarker()) {
			block.initSvg();
			block.render();
		}
	};
	/** Makes the inputs these, in this order. What is in one that stays is kept. */
	const showInputs = (block, inputs) => {
		const wanted = inputs.map(({ input }) => input);
		for (const input of block.functionShown) if (!wanted.includes(input)) block.removeInput(input);
		for (const { input, text, boolean } of inputs) {
			let made = block.getInput(input);
			if (!made) {
				made = block.appendValueInput(input);
				if (text !== void 0) made.appendField(label(text));
			} else if (text !== void 0) made.fieldRow.at(-1).setText(label(text));
			made.setCheck(boolean ? "Boolean" : null);
			block.moveInputBefore(input, null);
		}
		block.functionShown = wanted;
	};
	const showLabel = (block) => {
		const shape = shapeOf(block);
		const field = block.getField(FIELD);
		if (!shape || !field) return;
		const text = functionLabel(host, functionKey(shape), shownTarget());
		quietly(() => field.setText(text));
		const missing = !host.functions(shownTarget()).some(({ id }) => id === shape.id);
		block.setTooltip(missing ? text : "");
	};
	const showCall = (block) => redraw(block, () => {
		const { parameters } = shapeOf(block);
		showInputs(block, parameters.map(({ input, name, type }) => ({
			input,
			text: name,
			boolean: type === "boolean"
		})));
		showLabel(block);
	});
	const showHat = (block) => redraw(block, () => {
		const values = valuesOf(block);
		const { arguments: parameters } = host.definitionBlock(values);
		const { define: [before, after] } = host.texts();
		block.getInput(HEAD).fieldRow.at(-1).setText(`${before} ${label(values.name)}${parameters.length ? ` ${after}` : ""}`);
		showInputs(block, parameters.map(({ input, info }) => ({
			input,
			boolean: info.blockType === "Boolean"
		})));
	});
	/** Without the text, the editor sets only the form of the block. */
	const layOut = (given, block, mutation, build, show) => {
		const text = savedText(mutation);
		if (!block.functionShown) {
			given.domToMutation.call(block, mutationXml({
				...JSON.parse(text),
				text: "",
				arguments: {}
			}));
			block.functionShown = [];
			build();
		}
		block.blockInfoText = text;
		show(block);
	};
	const chooser = (block) => {
		let opening = false;
		const field = new FieldDropdown(() => {
			const shape = block.blockInfoText ? shapeOf(block) : null;
			const current = shape ? functionKey(shape) : "";
			const target = shownTarget();
			if (!opening || !target) return [[current, current]];
			const items = functionGroups(host, target).flatMap(({ items: found }) => found);
			return items.length ? items.map(({ value }) => [functionLabel(host, value, target), value]) : [[current, current]];
		}, (value) => {
			choose(block, value);
			return null;
		});
		field.SERIALIZABLE = false;
		const { showEditor_, getValue } = field;
		field.getValue = () => {
			const shape = block.blockInfoText ? shapeOf(block) : null;
			return shape ? functionKey(shape) : getValue.call(field);
		};
		field.showEditor_ = function(...args) {
			if (block.isInFlyout) return;
			opening = true;
			try {
				showEditor_.apply(this, args);
			} finally {
				opening = false;
			}
		};
		return field;
	};
	/** Changes what a block saves, and tells the VM and undo. */
	const change = (block, info, show) => {
		changeSaved(block, () => {
			block.blockInfoText = JSON.stringify(info);
			show?.(block);
		});
	};
	const fill = (block, input, shadow) => {
		const connection = block.getInput(input)?.connection;
		if (!connection || !shadow) return;
		connection.setShadowDom(shadow);
		connection.respawnShadow_();
	};
	const applyShape = (block, wanted, renames = []) => {
		const old = shapeOf(block);
		if (!old) return;
		const shape = keepInputs(old, wanted, renames);
		if (JSON.stringify(shape) === JSON.stringify(old)) return showLabel(block);
		const kept = new Set(shape.parameters.map(({ input }) => input));
		empty(block, old.parameters.flatMap(({ input }) => kept.has(input) ? [] : [input]));
		change(block, host.callInfo(block.type, shape), showCall);
		for (const parameter of shape.parameters) if (!old.parameters.some(({ input }) => input === parameter.input)) fill(block, parameter.input, shadowOf(parameter));
	};
	const choose = (block, value) => {
		const target = shownTarget();
		const found = host.functions(target).find((definition) => functionKey(definition) === value);
		const shape = found && callShapeOf(found);
		if (shape) together(() => applyShape(block, shape));
	};
	const applyValues = (hat, values, renames) => {
		const old = host.definitionBlock(valuesOf(hat));
		const next = host.definitionBlock(values);
		const changed = (left, right) => left.arguments.filter(({ input, info }) => JSON.stringify(info) !== JSON.stringify(right.arguments.find((other) => other.input === input)?.info));
		empty(hat, changed(old, next).map(({ input }) => input));
		change(hat, next.info, showHat);
		for (const { input, info } of changed(next, old)) fill(hat, input, argumentShadow(info));
		const named = new Map(renames);
		for (const block of hat.getDescendants(false)) {
			if (block.type !== opcodes.argument || block.isShadow()) continue;
			const name = named.get(String(infoOf(block).argumentName));
			const info = name === void 0 ? void 0 : next.arguments.find((argument) => argument.name === name)?.info;
			if (info) change(block, info, () => redraw(block, () => block.inputList.at(-1).fieldRow.at(-1).setText(label(name))));
		}
	};
	const isTaken = (target, name, exceptId) => host.functions().some((definition) => definition.target === target && definition.name === name && definition.id !== exceptId);
	const schemaOf = (parameters, old) => {
		const properties = old?.properties ?? {};
		return JSON.stringify({
			...old,
			type: "object",
			properties: Object.fromEntries(parameters.map(({ was, name, type }) => {
				const rule = was === void 0 ? void 0 : properties[was];
				return [name, rule && (type === "function" ? rule["x-function"] !== void 0 : rule.type === type) ? rule : type === "function" ? { "x-function": {} } : { type }];
			})),
			required: parameters.map(({ name }) => name),
			additionalProperties: false
		});
	};
	const make = () => {
		const target = shownTarget();
		if (!target) return;
		const texts = host.texts();
		openFunctionDialog({
			document,
			texts,
			title: texts.makeTitle(target.isStage ? texts.stage : target.getName?.() ?? ""),
			initial: {
				name: "",
				scope: "global",
				parameters: []
			},
			isStage: target.isStage === true,
			isTaken: (name) => isTaken(target, name)
		}, ({ name, scope, parameters }) => {
			const { info, arguments: shown } = host.definitionBlock({
				id: newFunctionId(),
				name,
				scope,
				description: "",
				schema: schemaOf(parameters),
				returns: "",
				exportAs: "none",
				runMode: "instant"
			});
			const workspace = editor.getMainWorkspace();
			const { viewLeft, viewTop } = workspace.getMetrics();
			const xml = definitionBlockXml({
				type: opcodes.hat,
				info
			}, shown.map((argument) => ({
				...argument,
				type: opcodes.argument
			})));
			together(() => {
				const block = Xml.domToBlock(dom(xml), workspace);
				block.moveBy(viewLeft / workspace.scale + 48, viewTop / workspace.scale + 48 + LINE);
				block.select?.();
			});
		});
	};
	/** The arguments may have been given a schema that this dialog has no place for, such as an optional one. */
	const editable = (hat) => {
		const id = valuesOf(hat)?.id;
		const definition = host.functions().find((other) => other.id === id);
		return definition !== void 0 && callShapeOf(definition) !== null;
	};
	const edit = (hat) => {
		const target = shownTarget();
		const values = valuesOf(hat);
		const definition = values && host.functions().find(({ id }) => id === values.id);
		const shape = definition && callShapeOf(definition);
		if (!target || !values || !shape) return;
		const texts = host.texts();
		openFunctionDialog({
			document,
			texts,
			title: texts.changeTitle(values.name),
			initial: {
				name: values.name,
				scope: values.scope,
				parameters: shape.parameters.map(({ name, type }) => ({
					was: name,
					name,
					type
				}))
			},
			isStage: target.isStage === true,
			isTaken: (name) => isTaken(target, name, values.id)
		}, ({ name, scope, parameters }) => {
			const renames = parameters.flatMap(({ was, name: now }) => was === void 0 || was === now ? [] : [[was, now]]);
			together(() => {
				applyValues(hat, {
					...values,
					name,
					scope,
					schema: schemaOf(parameters, definition.parameters)
				}, renames);
				Events.fireNow_();
				follow(renames, values.id);
			});
		});
	};
	const known = [];
	/** Makes every block that names a function show and save what its definition says now. */
	const follow = (renames = [], renamedId) => {
		if (renamedId !== void 0) for (const [from, to] of renames) known.push({
			id: renamedId,
			from,
			to
		});
		const all = host.functions();
		const byId = new Map(all.flatMap((definition) => definition.id === void 0 ? [] : [[definition.id, definition]]));
		/** Undo and redo change the names again, and tell nothing about them. */
		const renamesOf = (old, wanted) => {
			if (wanted.id === renamedId) return renames;
			const has = ({ parameters }, name) => parameters.some((parameter) => parameter.name === name);
			return known.flatMap(({ id, from, to }) => id !== wanted.id ? [] : [[from, to], [to, from]]).filter(([before, after]) => has(old, before) && !has(wanted, before) && has(wanted, after) && !has(old, after));
		};
		const nameOf = (value) => {
			const key = readFunctionKey(String(value ?? ""));
			const found = key && byId.get(key.id);
			return found && found.name !== key.name ? functionKey(found) : void 0;
		};
		const target = shownTarget();
		const workspace = editor.getMainWorkspace();
		for (const block of workspace.getAllBlocks()) {
			if (isCall(block.type) && block.functionShown) {
				const old = shapeOf(block);
				const definition = byId.get(old?.id ?? "");
				const shape = definition && callShapeOf(definition);
				if (old && shape) applyShape(block, shape, renamesOf(old, shape));
				else showLabel(block);
			}
			for (const { opcode, field } of host.menus) {
				const name = block.type === opcode ? nameOf(block.getFieldValue(field)) : void 0;
				if (name) block.setFieldValue(name, field);
			}
		}
		for (const other of host.targets()) {
			if (other === target || other.isOriginal === false) continue;
			let changed = false;
			const blocks = other.blocks._blocks;
			for (const block of Object.values(blocks)) {
				if (isCall(block.opcode)) {
					const old = readCallShape({ mutation: block.mutation }, void 0);
					const definition = byId.get(old?.id ?? "");
					const wanted = definition && callShapeOf(definition);
					if (old && wanted) changed = alignHidden(blocks, block, old, keepInputs(old, wanted, renamesOf(old, wanted)), host, removed) || changed;
				}
				for (const { opcode, field } of host.menus) {
					const saved = block.opcode === opcode ? block.fields?.[field] : void 0;
					const name = nameOf(saved?.value);
					if (saved && name) {
						saved.value = name;
						changed = true;
					}
				}
			}
			if (changed) other.blocks.resetCache?.();
		}
	};
	/** What was in the calls of the other sprites for arguments that are gone, for when undo brings these back. */
	const removed = /* @__PURE__ */ new Map();
	/** Where each function was last, so that a copy can be told from it. */
	const places = /* @__PURE__ */ new Map();
	const separateCopies = (complete) => {
		const found = /* @__PURE__ */ new Map();
		for (const target of host.targets()) {
			if (target.isOriginal === false) continue;
			for (const block of Object.values(target.blocks._blocks)) {
				const id = block.opcode === opcodes.hat ? readDefinitionValues(block.mutation)?.id : void 0;
				if (id !== void 0) found.set(id, [...found.get(id) ?? [], {
					target,
					block
				}]);
			}
		}
		for (const [id, hats] of found) {
			const place = places.get(id);
			const first = hats.find(({ target, block }) => target === place?.target && block.id === place.blockId) ?? hats[0];
			places.set(id, {
				target: first.target,
				blockId: first.block.id
			});
			for (const hat of hats) if (hat !== first) separate(id, hat, first.target, complete);
		}
	};
	const separate = (id, { target, block }, from, complete) => {
		const shown = target === shownTarget() ? editor.getMainWorkspace().getBlockById(block.id) : null;
		if (shown && !complete && !created?.ids?.includes(block.id)) return;
		const values = readDefinitionValues(block.mutation);
		const blocks = target.blocks._blocks;
		const taken = new Set(Object.values(blocks).flatMap((other) => other.id !== block.id && other.opcode === opcodes.hat ? [readDefinitionValues(other.mutation)?.name] : []));
		let { name } = values;
		const base = name.replace(/\d+$/u, "");
		for (let number = 2; taken.has(name); number += 1) name = `${base}${number}`;
		const copy = {
			...values,
			id: newFunctionId(),
			name
		};
		places.set(copy.id, {
			target,
			blockId: block.id
		});
		const everywhere = target !== from && values.scope === "sprite";
		const rename = (value) => readFunctionKey(String(value ?? ""))?.id === id ? functionKey(copy) : void 0;
		if (shown?.functionShown && valuesOf(shown)?.id === id) {
			withItsCreation(shown, () => {
				change(shown, host.definitionBlock(copy).info, showHat);
				for (const inside of shown.getDescendants(false)) {
					const shape = isCall(inside.type) ? shapeOf(inside) : null;
					if (shape?.id === id) change(inside, host.callInfo(inside.type, {
						...shape,
						id: copy.id,
						name
					}), showLabel);
					for (const { opcode, field } of host.menus) {
						const value = inside.type === opcode ? rename(inside.getFieldValue(field)) : void 0;
						if (value) inside.setFieldValue(value, field);
					}
				}
			});
			return;
		}
		block.mutation = {
			...block.mutation,
			blockInfo: host.definitionBlock(copy).info
		};
		for (const inside of everywhere ? Object.values(blocks) : descendantsOf(blocks, block)) {
			const shape = isCall(inside.opcode) ? readCallShape({ mutation: inside.mutation }, void 0) : null;
			if (shape?.id === id) inside.mutation = {
				...inside.mutation,
				blockInfo: host.callInfo(inside.opcode, {
					...shape,
					id: copy.id,
					name
				})
			};
			for (const { opcode, field } of host.menus) {
				const saved = inside.opcode === opcode ? inside.fields?.[field] : void 0;
				const value = rename(saved?.value);
				if (saved && value) saved.value = value;
			}
		}
		target.blocks.resetCache?.();
	};
	const hasId = (mutation, key) => {
		return JSON.parse(savedText(mutation))[key]?.id !== void 0;
	};
	const extend = (type, wrap) => extendBlock(Blocks, type, extensionConfig.id, (given) => ({
		...given,
		...wrap(given)
	}));
	for (const opcode of opcodes.calls) extend(opcode, (given) => ({ domToMutation(mutation) {
		if (!this.functionShown && !hasId(mutation, "namedFunction")) return given.domToMutation.call(this, mutation);
		layOut(given, this, mutation, () => {
			const [before, after] = host.callWords(opcode);
			const head = this.appendDummyInput(HEAD);
			if (before) head.appendField(before);
			head.appendField(chooser(this), FIELD);
			if (after) head.appendField(after);
		}, showCall);
	} }));
	extend(opcodes.hat, (given) => ({
		domToMutation(mutation) {
			if (!this.functionShown && !hasId(mutation, "namedDefinition")) return given.domToMutation.call(this, mutation);
			layOut(given, this, mutation, () => {
				this.appendDummyInput(HEAD).appendField(new FieldImage(host.icon, 24, 24, "")).appendField("-");
			}, showHat);
		},
		customContextMenu(options) {
			if (!this.isInFlyout && this.functionShown) options.push({
				text: host.texts().change,
				enabled: editable(this),
				callback: () => edit(this)
			});
		}
	}));
	extend(opcodes.argument, (given) => ({ domToMutation(mutation) {
		if (!this.blockInfoText || this.blockInfoText === "{}") return given.domToMutation.call(this, mutation);
		this.blockInfoText = savedText(mutation);
		redraw(this, () => this.inputList.at(-1).fieldRow.at(-1).setText(label(String(infoOf(this).argumentName))));
	} }));
	const removeMenus = installCascadingMenus(blockly, (opcode, field) => {
		const target = shownTarget();
		return (isCall(opcode) && field === FIELD || host.menus.some((menu) => menu.opcode === opcode && menu.field === field)) && target ? functionGroups(host, target) : void 0;
	});
	const removeCopying = letArgumentsBeCopied(blockly, opcodes);
	const note = (event) => {
		if (event.type === "create" && event.recordUndo !== false) created = event;
		if (event.type !== "ui" && event.group) lastGroup = event.group;
	};
	/** An editor may open another workspace. */
	let listening = null;
	const listen = (to) => {
		if (to === listening) return;
		listening?.removeChangeListener(note);
		to?.addChangeListener(note);
		listening = to;
	};
	listen(editor.getMainWorkspace());
	return {
		make,
		separateCopies() {
			listen(editor.getMainWorkspace());
			separateCopies(false);
		},
		follow() {
			const workspace = editor.getMainWorkspace();
			listen(workspace);
			if (!workspace) return true;
			if (workspace.isDragging?.()) return false;
			separateCopies(true);
			together(() => follow(), lastGroup || true);
			return true;
		},
		dispose() {
			listen(null);
			removeMenus?.();
			removeCopying?.();
		}
	};
}
/** The wanted shape, with the inputs of the old one for the arguments that it already had. */
function keepInputs(old, wanted, renames = []) {
	const was = new Map(renames.map(([from, to]) => [to, from]));
	const reused = wanted.parameters.map(({ name, type }) => old.parameters.find((parameter) => parameter.name === (was.get(name) ?? name) && parameter.type === "boolean" === (type === "boolean"))?.input);
	const taken = /* @__PURE__ */ new Set([...reused, ...old.parameters.map(({ input }) => input)]);
	let number = 0;
	const free = () => {
		do
			number += 1;
		while (taken.has(`ARG${number}`));
		return `ARG${number}`;
	};
	return {
		...wanted,
		parameters: wanted.parameters.map((parameter, index) => ({
			...parameter,
			input: reused[index] ?? free()
		}))
	};
}
function descendantsOf(blocks, top) {
	const found = [];
	const visit = (id) => {
		const block = id ? blocks[id] : void 0;
		if (!block) return;
		found.push(block);
		for (const input of Object.values(block.inputs ?? {})) visit(input.block);
		visit(block.next);
	};
	visit(top.id);
	return found;
}
/** Changes a call in a sprite that is not shown. A value for an argument that is gone goes with it, and comes back with it. */
function alignHidden(blocks, block, old, shape, host, removed) {
	if (JSON.stringify(old) === JSON.stringify(shape)) return false;
	block.mutation = {
		...block.mutation,
		blockInfo: host.callInfo(block.opcode, shape)
	};
	const place = ({ name, type }, { id }) => JSON.stringify([
		block.id,
		id,
		name,
		type
	]);
	const contents = (input) => [.../* @__PURE__ */ new Set([input.block, input.shadow])].flatMap((id) => {
		const top = id ? blocks[id] : void 0;
		return top ? descendantsOf(blocks, top) : [];
	});
	const inputs = {};
	for (const parameter of old.parameters) {
		const input = block.inputs?.[parameter.input];
		if (!input || shape.parameters.some((other) => other.input === parameter.input)) continue;
		const inside = contents(input);
		removed.set(place(parameter, old), {
			input,
			blocks: inside
		});
		for (const { id } of inside) delete blocks[id];
	}
	for (const parameter of shape.parameters) {
		const { input: name, type } = parameter;
		const kept = old.parameters.some(({ input }) => input === name) ? block.inputs?.[name] : void 0;
		const back = kept ? void 0 : removed.get(place(parameter, shape));
		if (kept) inputs[name] = kept;
		else if (back && back.blocks.every(({ id }) => !blocks[id])) {
			for (const inside of back.blocks) blocks[inside.id] = inside;
			inputs[name] = {
				...back.input,
				name
			};
		} else if (type !== "boolean") {
			const id = newFunctionId().slice(0, 20);
			const [opcode, field, value] = type === "string" || type === "function" ? [
				"text",
				"TEXT",
				""
			] : [
				"math_number",
				"NUM",
				"0"
			];
			blocks[id] = {
				id,
				opcode,
				fields: { [field]: {
					name: field,
					value
				} },
				inputs: {},
				next: null,
				parent: block.id,
				shadow: true,
				topLevel: false
			};
			inputs[name] = {
				name,
				block: id,
				shadow: id
			};
		}
	}
	block.inputs = inputs;
	return true;
}
/** A drag of an argument out of its hat takes a copy, as in a custom block. TurboWarp Plus Editor does the same itself. */
function letArgumentsBeCopied(blockly, { argument, hat }) {
	const { scratchBlocksUtils: utils, RenderedConnection: connections, INPUT_VALUE } = blockly;
	if (!utils?.isShadowArgumentReporter || !connections) return void 0;
	const { isShadowArgumentReporter } = utils;
	const isReporter = (block) => isShadowArgumentReporter(block) || block.isShadow() && block.type === argument;
	utils.isShadowArgumentReporter = isReporter;
	const { prototype } = connections;
	const { isConnectionAllowed } = prototype;
	const allowed = function(candidate, ...rest) {
		return !(candidate.type === INPUT_VALUE && candidate.getSourceBlock().type === hat) && isConnectionAllowed.call(this, candidate, ...rest);
	};
	prototype.isConnectionAllowed = allowed;
	return () => {
		if (utils.isShadowArgumentReporter === isReporter) utils.isShadowArgumentReporter = isShadowArgumentReporter;
		if (prototype.isConnectionAllowed === allowed) prototype.isConnectionAllowed = isConnectionAllowed;
	};
}
var block_editor_fixed_inputs_schema_default = {
	$schema: "https://json-schema.org/draft/2020-12/schema",
	$id: "https://kubohiroya.github.io/turbowarp-named-functions/schemas/block-editor-fixed-inputs.schema.json",
	$defs: { "defineFunction": {
		"type": "object",
		"properties": {
			"NAME": {
				"type": "string",
				"pattern": "^[A-Za-z0-9_-]{1,64}$"
			},
			"SCOPE": {
				"type": "string",
				"enum": ["global", "sprite"]
			},
			"EXPORT": {
				"type": "string",
				"enum": ["none", "tool"]
			},
			"RUN": {
				"type": "string",
				"enum": ["instant", "frames"]
			},
			"DESCRIPTION": {
				"type": "string",
				"maxLength": 1024
			},
			"SCHEMA": { "anyOf": [{
				"type": "string",
				"minLength": 1
			}, { "type": "object" }] },
			"RETURNS": { "anyOf": [{ "type": "string" }, { "type": "object" }] }
		},
		"required": ["EXPORT"],
		"additionalProperties": true
	} }
};
//#endregion
//#region src/fixed-input-schema.ts
var FIXED_INPUT_CONTRACT_REVISION = "fixed-inputs-v4";
/** The on-disk owner Schema is canonical; each bundle is its single-field projection. */
function fixedInputSchemaBundle(argument) {
	const source = {
		repository: "turbowarp-named-functions",
		path: "schemas/block-editor-fixed-inputs.schema.json",
		symbol: `#/$defs/defineFunction/properties/${argument}`
	};
	return {
		identity: {
			ownerId: "turbowarp-named-functions",
			contractId: `defineFunction.${argument}`,
			revision: FIXED_INPUT_CONTRACT_REVISION,
			variantId: "default"
		},
		dialect: "2020-12",
		root: {
			retrievalUri: `https://kubohiroya.github.io/turbowarp-named-functions/schemas/defineFunction-${argument}.schema.json`,
			document: block_editor_fixed_inputs_schema_default.$defs.defineFunction.properties[argument],
			artifact: {
				role: "canonical-schema",
				source
			}
		},
		resources: [],
		provenance: {
			canonicalSources: [source, {
				repository: "turbowarp-named-functions",
				path: "src/function-registry.ts",
				symbol: "readDefinition"
			}],
			generatedFiles: [{
				repository: "turbowarp-named-functions",
				path: "site/schemas/block-editor-fixed-inputs.schema.json"
			}],
			referenceSchemas: [],
			generationSources: [{
				repository: "turbowarp-named-functions",
				path: "scripts/generate-fixed-input-docs.mjs"
			}]
		}
	};
}
//#endregion
//#region src/japanese-labels.ts
/**
* The Japanese labels, by opcode. They are chosen here rather than registered with
* `Scratch.translate.setup`, which replaces every registered message: extensions bundled into one
* share that function, and would erase each other's labels.
*/
var japaneseLabels = {
	defineFunction: "関数 [NAME] を定義する 範囲 [SCOPE] 説明 [DESCRIPTION] 引数の Schema [SCHEMA] 戻り値の Schema [RETURNS] 公開 [EXPORT] 実行 [RUN]",
	defineSchema: "Schema [NAME] 版 [VERSION] を定義する",
	schemaProperty: "プロパティ [NAME] 型 [TYPE] [PRESENCE]",
	schemaPropertySchema: "プロパティ [NAME] Schema [SCHEMA] [PRESENCE]",
	schemaPropertyArraySchema: "プロパティ [NAME] Schema [SCHEMA] の配列 [PRESENCE]",
	schemaPropertyFunction: "プロパティ [NAME] 関数 引数 [ARGS] 戻り値 [RETURNS] [PRESENCE]",
	schemaConstraint: "[KEYWORD] を [VALUE] に制限する",
	schemaAllowedValues: "許可する値 [VALUES]",
	schemaAdditionalProperties: "宣言していないプロパティを許可する [ALLOW]",
	schemaJson: "Schema [NAME] の JSON",
	isSchemaDefined: "Schema [NAME] が定義されている",
	functionArgument: "関数の引数 [PATH]",
	functionArgumentsJson: "関数の引数の JSON",
	returnValue: "[VALUE] を返す",
	breakLoop: "繰り返しを抜ける",
	continueLoop: "次の回へ進む",
	tryCatch: "試す\n失敗したら",
	throwError: "エラー [VALUE] を投げる",
	caughtError: "受け取ったエラーの [PART]",
	callFunction: "関数 [NAME] を引数 [ARGS] で呼び出す",
	callFunctionFromMenu: "[FUNCTION] を引数 [ARGS] で呼び出す",
	mapList: "[LIST] の各項目を [FUNCTION] で変換する",
	filterList: "[LIST] から [FUNCTION] が真になる項目を選ぶ",
	reduceList: "[LIST] を [FUNCTION] で1つにまとめる 初期値 [INITIAL]",
	forEachItem: "[LIST] の各項目について繰り返す",
	currentItem: "現在の項目",
	currentItemNumber: "現在の番号",
	functionReference: "関数 [FUNCTION]",
	anonymousFunction: "無名関数 引数 [PARAMETERS]",
	arrayWithFunction: "[LIST] の [METHOD] 関数 [FUNCTION]",
	arrayTest: "[LIST] の [METHOD] 関数 [FUNCTION]",
	arrayReduce: "[LIST] の [METHOD] 関数 [FUNCTION] 初期値 [INITIAL]",
	arrayForEach: "[LIST] の各項目で [FUNCTION] を実行する（forEach）",
	arrayPlain: "[LIST] の [METHOD]",
	arrayWithValue: "[LIST] の [METHOD] 値 [VALUE]",
	arrayIncludes: "[LIST] に [VALUE] が含まれる（includes）",
	arraySlice: "[LIST] の [START] 番から [END] 番の手前まで（slice）",
	arraySplice: "[LIST] の [START] 番から [COUNT] 個を [ITEMS] で置き換える（splice）",
	arrayReplace: "[LIST] の [INDEX] 番を [VALUE] にする（with）",
	arraySearchFrom: "[LIST] の [METHOD] 値 [VALUE] を [START] 番から探す",
	arrayFill: "[LIST] の [START] 番から [END] 番の手前までを [VALUE] にする（fill）",
	arrayCopyWithin: "[LIST] の [TARGET] 番以降に [START] 番から [END] 番の手前までを写す（copyWithin）",
	arrayFromValue: "[VALUE] から配列を作る（Array.from）",
	arrayIsArray: "[VALUE] が配列である（isArray）",
	shallowEquals: "[A] と [B] が等しい（シャロー）",
	deepEquals: "[A] と [B] が等しい（ディープ）",
	equalsWithFunction: "[A] と [B] が等しい 判定 [FUNCTION]",
	listAsArray: "リスト [NAME] の配列",
	startFunction: "関数 [NAME] を引数 [ARGS] で開始する",
	awaitResult: "[PROMISE] の結果を待つ",
	awaitBranches: "[PROMISE] の結果を待ち、届いたら\n失敗したら",
	awaitedResult: "待った結果",
	awaitedError: "失敗の理由",
	awaitAll: "[PROMISES] のすべての結果を待つ",
	isSettled: "[PROMISE] が終わった",
	isDefined: "関数 [NAME] が定義されている",
	lastError: "最後の関数のエラー"
};
/** Menu texts whose saved value is separate, by their English text. */
var japaneseMenuTexts = {
	"all sprites": "すべてのスプライト",
	"this sprite only": "このスプライトのみ",
	"all at once": "一気に",
	"frame by frame": "画面を更新しながら",
	message: "メッセージ",
	code: "コード",
	value: "値",
	"(no functions)": "（関数がありません）",
	"(no lists)": "（リストがありません）"
};
/** The inputs of the definition form, named as in the label of `define function`. */
var japaneseInputLabels = {
	NAME: "名前",
	SCOPE: "範囲",
	DESCRIPTION: "説明",
	SCHEMA: "引数の Schema",
	RETURNS: "戻り値の Schema",
	EXPORT: "公開",
	RUN: "実行"
};
/** The block shows the saved EXPORT values themselves, so the form keeps them next to the Japanese. */
var japaneseExportLabels = {
	none: "なし（none）",
	tool: "ツール（tool）"
};
//#endregion
//#region src/fixed-input-editors.ts
var exportChoices = ["none", "tool"];
var scopeChoices = ["global", "sprite"];
var runChoices = ["instant", "frames"];
var literalString = (value) => {
	if (typeof value !== "string") throw new TypeError("Expected literal text.");
	return value;
};
var choiceBinding = (argument, choices, labels) => fixedChoiceBinding({
	argument,
	schemaBundle: fixedInputSchemaBundle(argument),
	label: argument,
	choices: choices.map((value) => ({
		value,
		label: labels[value] ?? value
	}))
});
var literalAt = (snapshot, name) => {
	const slot = snapshot.arguments[name];
	return slot?.kind === "literal" ? String(slot.value) : "";
};
/** EXPORT `tool` needs a description and `all sprites`, as `readDefinition` requires. */
var exportBinding = () => {
	const base = choiceBinding("EXPORT", exportChoices, {});
	return {
		...base,
		validateCandidate(value, context, snapshot) {
			const issues = base.validateCandidate(value, context, snapshot);
			if (issues.length || value !== "tool") return issues;
			if (snapshot.arguments.DESCRIPTION?.kind === "literal" && literalAt(snapshot, "DESCRIPTION").trim() === "") return [{
				path: "/inputs/DESCRIPTION",
				message: "A function exported as a tool needs a description."
			}];
			return literalAt(snapshot, "SCOPE") === "sprite" ? [{
				path: "/inputs/SCOPE",
				message: "A function exported as a tool must be for all sprites."
			}] : [];
		}
	};
};
var descriptionBinding = () => ({
	argument: "DESCRIPTION",
	schemaBundle: fixedInputSchemaBundle("DESCRIPTION"),
	control: {
		kind: "text",
		label: "DESCRIPTION"
	},
	read: literalString,
	encode(value) {
		if (typeof value !== "string") throw new TypeError("Expected a description.");
		return value;
	},
	validateCandidate(value) {
		return typeof value === "string" && value.trim().length <= 1024 ? [] : [{
			path: "/inputs/DESCRIPTION",
			message: `Descriptions are at most ${MAX_DESCRIPTION_LENGTH} characters.`
		}];
	}
});
/**
* SCHEMA and RETURNS hold JSON Schema text or a schema name. The dialog value is the parsed object
* for JSON text and the text itself otherwise, so a string always means a name.
*/
var schemaBinding = (argument, schemas) => {
	const label = argument === "SCHEMA" ? "args schema" : "returns schema";
	return {
		argument,
		schemaBundle: fixedInputSchemaBundle(argument),
		control: {
			kind: "json",
			label: argument,
			basic: "json-schema"
		},
		read(value) {
			const text = literalString(value);
			try {
				const parsed = JSON.parse(text);
				return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed : text;
			} catch {
				return text;
			}
		},
		encode(value) {
			if (typeof value === "string") return value.trim();
			if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError(`Unsupported ${argument}.`);
			return JSON.stringify(value);
		},
		listNames: () => schemas.list(),
		validateCandidate(value) {
			if (argument === "RETURNS" && value === "") return [];
			try {
				parseSchema(typeof value === "string" ? value.trim() : JSON.stringify(value), label, argument === "SCHEMA", { resolveSchema: schemas.resolve });
				return [];
			} catch (error) {
				return [{
					path: `/inputs/${argument}`,
					message: error instanceof Error ? error.message : String(error)
				}];
			}
		}
	};
};
/** NAME is checked against the other hats in the scope the dialog currently selects. */
var nameBinding = (scope, conflicts, anyName) => ({
	argument: "NAME",
	schemaBundle: fixedInputSchemaBundle("NAME"),
	control: {
		kind: "text",
		label: "NAME"
	},
	read: literalString,
	encode(value) {
		if (typeof value !== "string") throw new TypeError("Expected a function name.");
		return value.trim();
	},
	validateCandidate(value, _context, snapshot) {
		if (typeof value !== "string" || !value.trim() || !anyName(snapshot) && !FUNCTION_NAME_PATTERN.test(value)) return [{
			path: "/inputs/NAME",
			message: "Function names are 1-64 letters, digits, \"_\" or \"-\"."
		}];
		return conflicts({
			targetId: snapshot.targetId,
			blockId: snapshot.blockId
		}, value, scope) ? [{
			path: "/inputs/NAME",
			message: "A function with this name already exists in this scope."
		}] : [];
	}
});
/** Names the hat by its function; its own labels are long and leave the name out. */
var functionTitle = (name, japanese) => {
	if (!name) return japanese ? "関数の定義" : "function definition";
	return japanese ? `関数 ${name}` : `function ${name}`;
};
/** Changes only what the form shows; the saved values stay the same. */
var inJapanese = (binding) => {
	const { argument, control } = binding;
	if (!control) return binding;
	const choiceLabel = (value, label) => (argument === "EXPORT" ? japaneseExportLabels[value] : japaneseMenuTexts[label]) ?? label;
	return {
		...binding,
		control: {
			...control,
			label: japaneseInputLabels[argument] ?? argument,
			...control.choices ? { choices: control.choices.map(({ value, label }) => ({
				value,
				label: choiceLabel(String(value), label ?? String(value))
			})) } : {}
		}
	};
};
/**
* The dialog of a hat that defines a function: every input in one save. NAME is validated against the
* scope chosen in the dialog, so a name already used in that scope disables Save. SCHEMA and RETURNS are
* edited by name, in a form, or as JSON text. The hat that shows its arguments keeps the same values in
* its mutation, and `definitionBlock` makes that block from them.
*/
function createFixedInputEditorDefinitions(conflicts, schemas, definitionBlock, japanese = false, inProject = (opcode) => opcode, argumentRenames = new ArgumentRenames(), anyName = () => false) {
	const localize = japanese ? inJapanese : (binding) => binding;
	const dialog = (hat) => ({
		apiVersion: 1,
		extensionId: extensionConfig.id,
		editorId: `${hat}-fixed-inputs`,
		opcodes: [`${extensionConfig.id}_${hat}`],
		contractId: `turbowarp-named-functions:${hat}`,
		contractRevision: FIXED_INPUT_CONTRACT_REVISION,
		bindings: [
			nameBinding("global", conflicts, anyName),
			choiceBinding("SCOPE", scopeChoices, {
				global: "all sprites",
				sprite: "this sprite only"
			}),
			descriptionBinding(),
			schemaBinding("SCHEMA", schemas),
			schemaBinding("RETURNS", schemas),
			exportBinding(),
			choiceBinding("RUN", runChoices, {
				instant: "all at once",
				frames: "frame by frame"
			})
		].map(localize),
		dependencies: [{
			selector: "SCOPE",
			dependents: ["NAME"]
		}],
		branchPolicies: [{
			selector: "SCOPE",
			cases: [{
				values: ["global"],
				activeDependents: ["NAME"],
				bindings: [localize(nameBinding("global", conflicts, anyName))]
			}, {
				values: ["sprite"],
				activeDependents: ["NAME"],
				bindings: [localize(nameBinding("sprite", conflicts, anyName))]
			}]
		}],
		validationContext: () => ({
			consumerId: extensionConfig.id,
			nowMs: Date.now(),
			settings: null
		})
	});
	return [{
		...dialog("defineFunction"),
		blockName: (snapshot) => functionTitle(literalAt(snapshot, "NAME").trim(), japanese)
	}, {
		...dialog("defineFunctionWithArguments"),
		store: {
			read: (blockInfo) => {
				const values = readDefinitionValues({ blockInfo });
				return values && {
					NAME: values.name,
					SCOPE: values.scope,
					DESCRIPTION: values.description,
					SCHEMA: values.schema,
					RETURNS: values.returns,
					EXPORT: values.exportAs,
					RUN: values.runMode ?? "instant"
				};
			},
			write: (blockInfo, values, renames) => {
				const own = readDefinitionValues({ blockInfo });
				const { info, arguments: parameters } = definitionBlock({
					...own?.id === void 0 ? {} : { id: own.id },
					name: String(values.NAME),
					scope: values.SCOPE === "sprite" ? "sprite" : "global",
					description: String(values.DESCRIPTION),
					schema: String(values.SCHEMA),
					returns: String(values.RETURNS),
					exportAs: values.EXPORT === "tool" ? "tool" : "none",
					runMode: values.RUN === "frames" ? "frames" : "instant"
				});
				const opcode = inProject(`${extensionConfig.id}_namedArgument`);
				const old = readDefinitionValues({ blockInfo });
				const before = old ? definitionBlock(old).arguments.map(({ name }) => name) : [];
				const after = parameters.map(({ name }) => name);
				const renamedNow = renames?.SCHEMA ?? renamedArguments(before, after);
				argumentRenames.note(String(values.NAME), before, after, renamedNow);
				const renamed = new Map(renamedNow);
				return {
					blockInfo: info,
					shadows: parameters.map((parameter) => ({
						input: parameter.input,
						opcode,
						blockInfo: parameter.info
					})),
					follow: (type, own) => type === opcode ? parameters.find(({ name }) => name === (renamed.get(own.argumentName) ?? own.argumentName))?.info ?? null : null
				};
			}
		}
	}];
}
//#endregion
//#region src/project-opcode.ts
/**
* The opcode a block of this extension has in the project. It differs from the one declared here when
* the extension is bundled with others into one: sb3-toolchain then renames the blocks and offers
* `projectOpcode`. Use it to find or compare saved blocks. `getInfo()` and the registration of block
* editors keep the declared opcode, which the bundle renames itself.
*/
function projectOpcode(opcode, scratch) {
	return scratch.extensions?.projectOpcode?.(opcode) ?? opcode;
}
//#endregion
//#region src/json-input-editors.ts
/**
* JSON editors for the inputs that hold JSON text, opened from the block's editor icon.
*
* `define function` is not here: the editor registry allows one editor per opcode, and that block
* already has the fixed-input editor for EXPORT.
*/
var PROMISE_REF_SCHEMA = {
	type: "object",
	properties: { $promise: {
		type: "string",
		pattern: "^p_[0-9]+$"
	} },
	required: ["$promise"],
	additionalProperties: false
};
var SCHEMAS = {
	args: { type: "object" },
	promise: PROMISE_REF_SCHEMA,
	promises: {
		type: "array",
		items: PROMISE_REF_SCHEMA
	}
};
function bundle(key, document = SCHEMAS[key]) {
	const source = {
		repository: "turbowarp-named-functions",
		path: "src/json-input-editors.ts",
		symbol: `SCHEMAS.${key}`
	};
	return {
		identity: {
			ownerId: "turbowarp-named-functions",
			contractId: `json-input.${key}`,
			revision: "json-inputs-v1",
			variantId: "default"
		},
		dialect: "2020-12",
		root: {
			retrievalUri: `https://kubohiroya.github.io/turbowarp-named-functions/schemas/json-input-${key}.schema.json`,
			document,
			artifact: {
				role: "canonical-schema",
				source
			}
		},
		resources: [],
		provenance: {
			canonicalSources: [source],
			generatedFiles: [],
			referenceSchemas: [],
			generationSources: []
		}
	};
}
/** Keywords whose value the form schema takes over as it is. */
var COPIED_KEYWORDS = [
	"title",
	"description",
	"type",
	"enum",
	"const",
	"required",
	"additionalProperties",
	"minimum",
	"maximum",
	"minLength",
	"maxLength",
	"minItems",
	"maxItems"
];
/**
* The part of a function's args schema that calls are checked against, plus its labels. A call
* ignores every other keyword, such as `format` or `$ref`, so the form must not refuse a value, or
* fail to open, because of one.
*/
function formSchema(rule) {
	const schema = {};
	for (const keyword of COPIED_KEYWORDS) {
		if (rule[keyword] === void 0) continue;
		if ((keyword === "title" || keyword === "description") && typeof rule[keyword] !== "string") continue;
		const value = rule[keyword];
		schema[keyword] = (keyword === "type" || keyword === "required") && Array.isArray(value) ? [...new Set(value)] : value;
	}
	if (rule.properties !== void 0) schema.properties = Object.fromEntries(Object.entries(rule.properties).map(([name, child]) => [name, formSchema(child)]));
	if (rule.items !== void 0) schema.items = formSchema(rule.items);
	return schema;
}
/** The function's name, or undefined when a reporter supplies it or the GUI does not report it. */
function calledName(snapshot, input) {
	const slot = snapshot.contextArguments?.[input];
	const name = slot?.kind === "literal" ? String(slot.value).trim() : void 0;
	return name?.startsWith("{") ? void 0 : name;
}
function calledFunction(snapshot, input, functions) {
	const name = calledName(snapshot, input);
	return name === void 0 ? void 0 : functions(snapshot.targetId).find((candidate) => candidate.name === name);
}
/** Checks call arguments against the schema of the function the block names in `input`. */
function validateCallArguments(data, snapshot, input, functions) {
	const name = calledName(snapshot, input);
	if (name === void 0) return [];
	const definition = calledFunction(snapshot, input, functions);
	if (!definition) return [{ message: `Unknown function: ${name}` }];
	return validateAgainstSchema(data, definition.parameters).map((message) => ({ message }));
}
function jsonInputEditorDefinitions(functions) {
	const common = {
		apiVersion: 1,
		extensionId: extensionConfig.id,
		format: "json",
		validationContext: () => ({
			consumerId: extensionConfig.id,
			nowMs: Date.now(),
			settings: null
		})
	};
	const id = (opcode) => `${extensionConfig.id}_${opcode}`;
	const callArguments = (editorId, opcodes, input) => ({
		...common,
		editorId,
		opcodes: opcodes.map(id),
		argument: "ARGS",
		contextArguments: [input],
		schemaBundle: bundle("args"),
		resolveSchemaBundle: (snapshot) => {
			const definition = calledFunction(snapshot, input, functions);
			return definition ? bundle("args", formSchema(definition.parameters)) : null;
		},
		validateData: (data, snapshot) => validateCallArguments(data, snapshot, input, functions)
	});
	return [
		callArguments("call-arguments", ["callFunction", "startFunction"], "NAME"),
		callArguments("call-arguments-from-menu", ["callFunctionFromMenu"], "FUNCTION"),
		{
			...common,
			editorId: "promise-reference",
			opcodes: [
				id("awaitResult"),
				id("awaitBranches"),
				id("isSettled")
			],
			argument: "PROMISE",
			schemaBundle: bundle("promise")
		},
		{
			...common,
			editorId: "promise-references",
			opcodes: [id("awaitAll")],
			argument: "PROMISES",
			schemaBundle: bundle("promises")
		}
	];
}
var block_definitions_default = {
	extensionName: "Named Functions",
	blocks: [
		{
			"opcode": "defineFunction",
			"blockType": "HAT",
			"text": "define function [NAME] for [SCOPE] description [DESCRIPTION] args schema [SCHEMA] returns schema [RETURNS] export as [EXPORT] run [RUN]",
			"description": "Defines a named function. NAME, DESCRIPTION, and SCHEMA must be literal text. SCOPE `this sprite only` (the default for new hats) makes the function callable only from scripts of this sprite or the stage that defines it, and its clones; `all sprites` makes it callable from everywhere, including tools. Hats saved before SCOPE existed are for all sprites. SCHEMA and RETURNS each take JSON Schema text or the name of a `define schema` hat, optionally pinned as Name@1.0.0. RETURNS is optional; leave it blank to disable return validation. RUN decides how the script runs on the TurboWarp Plus runtime: `all at once` finishes inside the calling block, compiled even when the compiler is off, and suits calculation and recursion; `frame by frame` runs it as its own script, so motion and other changes on the stage are drawn along the way, and the caller waits. Hats saved before RUN existed run all at once.",
			"descriptionJa": "名前を持つ関数を定義します。NAME、DESCRIPTION、SCHEMAには文字列を直接書く必要があります。SCOPEを`this sprite only`（新しく置いたハットの既定値）にすると、定義したスプライトまたは背景と、そのクローンのスクリプトからだけ呼べます。`all sprites`にすると、ほかのスプライトや背景、ツールからも呼べます。SCOPEができる前に保存したハットは`all sprites`として扱います。SCHEMAとRETURNSには、JSON Schema文字列、または`define schema`ハットの名前（Name@1.0.0の形でバージョン固定も可）を書けます。RETURNSは任意で、空欄なら戻り値を検証しません。RUNは、TurboWarp Plusのランタイムでのスクリプトの動かし方です。`all at once`は、呼び出したブロックの中で最後まで一気に実行します。コンパイラを使わない設定でもその関数はコンパイルするので、計算や再帰に向きます。`frame by frame`は独立したスクリプトとして動かすので、動きなどの途中の変化が画面に描かれ、呼び出し側は終わるまで待ちます。RUNができる前に保存したハットは`all at once`として扱います。",
			"arguments": {
				"NAME": {
					"type": "STRING",
					"defaultValue": "add"
				},
				"SCOPE": {
					"type": "STRING",
					"defaultValue": "sprite",
					"menu": "functionScopes"
				},
				"DESCRIPTION": {
					"type": "STRING",
					"defaultValue": "Adds two numbers."
				},
				"SCHEMA": {
					"type": "STRING",
					"defaultValue": "{\"type\":\"object\",\"properties\":{\"a\":{\"type\":\"number\"},\"b\":{\"type\":\"number\"}},\"required\":[\"a\",\"b\"]}"
				},
				"RETURNS": {
					"type": "STRING",
					"defaultValue": ""
				},
				"EXPORT": {
					"type": "STRING",
					"defaultValue": "none",
					"menu": "exportModes"
				},
				"RUN": {
					"type": "STRING",
					"defaultValue": "instant",
					"menu": "runModes"
				}
			}
		},
		{
			"opcode": "defineFunctionWithArguments",
			"blockType": "HAT",
			"dynamic": true,
			"text": "define my_function [ARG1] [ARG2]",
			"description": "Defines a function and shows its arguments as blocks. The \"Make a function\" button of the palette makes this hat, with the name, arguments, and scope from its dialog and a unique id, so calls stay connected when these change. \"Change function…\" in the menu of the hat opens the dialog again. Drag an argument out of the hat to use its value in the script, as with a custom block; a boolean argument is hexagonal. In TurboWarp Plus Editor, the form behind the icon also sets the description, schemas, export, and run mode. A hat saved without an id is found by its name, as with `define function`, which keeps working.",
			"descriptionJa": "関数を定義し、引数をブロックとして並べます。パレットの「関数を作る」ボタンのダイアログで名前、引数、範囲を決めると、このハットができます。固有IDが付くので、あとで名前や引数を変えても、呼び出しは切れません。変えるときは、ハットのメニューの「関数を変える…」を使います。カスタムブロックと同じように、引数をハットからドラッグして取り出し、その値をスクリプトで使えます。真偽値の引数は六角形になります。TurboWarp Plus Editorでは、アイコンから開くフォームで、説明、Schema、公開、実行も設定できます。IDなしで保存したハットは、`define function`と同じく名前で探します。`define function`も引き続き使えます。",
			"arguments": {
				"ARG1": {
					"type": "STRING",
					"defaultValue": "a"
				},
				"ARG2": {
					"type": "STRING",
					"defaultValue": "b"
				}
			}
		},
		{
			"opcode": "defineSchema",
			"blockType": "HAT",
			"text": "define schema [NAME] version [VERSION]",
			"description": "Declares a named JSON Schema from the property blocks stacked under it. NAME and VERSION must be literal text, and VERSION must be a complete SemVer value. The stack is read as a declaration and never run; the result is the same canonical JSON Schema that schema text produces.",
			"descriptionJa": "下に積まれたpropertyブロックから、名前付きJSON Schemaを宣言します。NAMEとVERSIONには文字列を直接書く必要があり、VERSIONは完全なSemVer値でなければなりません。この積み木は宣言として読まれるだけで実行されず、結果はSchema文字列と同じcanonical JSON Schemaになります。",
			"arguments": {
				"NAME": {
					"type": "STRING",
					"defaultValue": "Player"
				},
				"VERSION": {
					"type": "STRING",
					"defaultValue": "1.0.0"
				}
			}
		},
		{
			"opcode": "schemaProperty",
			"blockType": "COMMAND",
			"text": "property [NAME] type [TYPE] [PRESENCE]",
			"description": "Inside a `define schema` stack, declares one property of the schema.",
			"descriptionJa": "`define schema`の積み木の中で、Schemaのプロパティを1つ宣言します。",
			"arguments": {
				"NAME": {
					"type": "STRING",
					"defaultValue": "name"
				},
				"TYPE": {
					"type": "STRING",
					"defaultValue": "string",
					"menu": "propertyTypes"
				},
				"PRESENCE": {
					"type": "STRING",
					"defaultValue": "required",
					"menu": "presenceModes"
				}
			}
		},
		{
			"opcode": "schemaPropertySchema",
			"blockType": "COMMAND",
			"text": "property [NAME] schema [SCHEMA] [PRESENCE]",
			"description": "Declares a property whose value follows another named schema. SCHEMA is a `define schema` name, optionally pinned as Name@1.0.0.",
			"descriptionJa": "別の名前付きSchemaに従う値を持つプロパティを宣言します。SCHEMAには`define schema`の名前を書き、Name@1.0.0の形でバージョンを固定できます。",
			"arguments": {
				"NAME": {
					"type": "STRING",
					"defaultValue": "profile"
				},
				"SCHEMA": {
					"type": "STRING",
					"defaultValue": "Profile"
				},
				"PRESENCE": {
					"type": "STRING",
					"defaultValue": "required",
					"menu": "presenceModes"
				}
			}
		},
		{
			"opcode": "schemaPropertyArraySchema",
			"blockType": "COMMAND",
			"text": "property [NAME] array of schema [SCHEMA] [PRESENCE]",
			"description": "Declares a property holding an array whose items follow another named schema.",
			"descriptionJa": "項目が別の名前付きSchemaに従う配列を持つプロパティを宣言します。",
			"arguments": {
				"NAME": {
					"type": "STRING",
					"defaultValue": "items"
				},
				"SCHEMA": {
					"type": "STRING",
					"defaultValue": "Item"
				},
				"PRESENCE": {
					"type": "STRING",
					"defaultValue": "optional",
					"menu": "presenceModes"
				}
			}
		},
		{
			"opcode": "schemaPropertyFunction",
			"blockType": "COMMAND",
			"text": "property [NAME] function args [ARGS] returns [RETURNS] [PRESENCE]",
			"description": "Declares a property that holds a function. ARGS lists the types of the arguments it is called with, in order and separated by commas; RETURNS is the type of its result, or empty when any result will do. A type is `any`, a type of the `property` block such as `array of number`, or the name of a `define schema` hat.",
			"descriptionJa": "関数を値に持つプロパティを宣言します。ARGSには、呼び出すときに渡す引数の型を、順にカンマ区切りで書きます。RETURNSは戻り値の型で、何でもよいときは空欄にします。型には、`any`、`array of number`のような`property`ブロックの型、または`define schema`の名前を書けます。",
			"arguments": {
				"NAME": {
					"type": "STRING",
					"defaultValue": "compare"
				},
				"ARGS": {
					"type": "STRING",
					"defaultValue": "number, number"
				},
				"RETURNS": {
					"type": "STRING",
					"defaultValue": "number"
				},
				"PRESENCE": {
					"type": "STRING",
					"defaultValue": "required",
					"menu": "presenceModes"
				}
			}
		},
		{
			"opcode": "schemaConstraint",
			"blockType": "COMMAND",
			"text": "limit [KEYWORD] to [VALUE]",
			"description": "Adds a limit to the property declared just above. `minItems` and `maxItems` apply to an array property itself; the other limits apply to each of its items.",
			"descriptionJa": "すぐ上で宣言したプロパティに制約を加えます。`minItems`と`maxItems`は配列そのものに、その他の制約は配列の各項目に適用されます。",
			"arguments": {
				"KEYWORD": {
					"type": "STRING",
					"defaultValue": "minimum",
					"menu": "constraintKeywords"
				},
				"VALUE": {
					"type": "NUMBER",
					"defaultValue": "0"
				}
			}
		},
		{
			"opcode": "schemaAllowedValues",
			"blockType": "COMMAND",
			"text": "allowed values [VALUES]",
			"description": "Restricts the property declared just above to an enum. VALUES is a JSON array, or a comma-separated list of strings.",
			"descriptionJa": "すぐ上で宣言したプロパティの値をenumに制限します。VALUESにはJSON配列、またはカンマ区切りの文字列を書きます。",
			"arguments": { "VALUES": {
				"type": "STRING",
				"defaultValue": "red, green, blue"
			} }
		},
		{
			"opcode": "schemaAdditionalProperties",
			"blockType": "COMMAND",
			"text": "allow undeclared properties [ALLOW]",
			"description": "Sets whether the schema accepts properties it does not declare. Left out, undeclared properties are accepted, as in JSON Schema.",
			"descriptionJa": "宣言していないプロパティをSchemaが受け入れるかどうかを設定します。省略した場合は、JSON Schemaと同じく受け入れます。",
			"arguments": { "ALLOW": {
				"type": "STRING",
				"defaultValue": "no",
				"menu": "allowModes"
			} }
		},
		{
			"opcode": "schemaJson",
			"blockType": "REPORTER",
			"text": "schema [NAME] JSON",
			"description": "Reports the canonical JSON Schema a `define schema` hat lowers to, or an empty string if it is unknown or invalid.",
			"descriptionJa": "`define schema`ハットが変換されたcanonical JSON Schemaを返します。未定義または不正な場合は空文字列を返します。",
			"arguments": { "NAME": {
				"type": "STRING",
				"defaultValue": "Player"
			} }
		},
		{
			"opcode": "isSchemaDefined",
			"blockType": "BOOLEAN",
			"text": "schema [NAME] defined?",
			"description": "True when a valid `define schema` hat has that name. A name may be pinned as Name@1.0.0.",
			"descriptionJa": "その名前の正しい`define schema`ハットがあればtrueを返します。Name@1.0.0の形でバージョンを固定できます。",
			"arguments": { "NAME": {
				"type": "STRING",
				"defaultValue": "Player"
			} }
		},
		{
			"opcode": "functionArgument",
			"blockType": "REPORTER",
			"text": "function argument [PATH]",
			"description": "Inside a function, reports the argument at a dotted path such as a or items.0.name.",
			"descriptionJa": "関数の中で、aやitems.0.nameのようなドット区切りのパスにある引数を返します。",
			"arguments": { "PATH": {
				"type": "STRING",
				"defaultValue": "a"
			} }
		},
		{
			"opcode": "namedArgument",
			"blockType": "REPORTER",
			"dynamic": true,
			"text": "a",
			"description": "The value of one argument, by its name. The palette has one for each argument of the functions that the edited sprite defines (`a` is an example), whichever hat defines them. You can also drag one out of the hat that shows its arguments. Outside a running function, or when the definition no longer has the argument, it is empty.",
			"descriptionJa": "名前の付いた引数1つの値です。編集中のスプライトが定義している関数の引数ごとに、1つずつパレットに並びます（`a` は例です）。どちらの定義ハットで作った関数でも使えます。引数を並べたハットからドラッグして取り出すこともできます。実行中の関数の外で使ったときと、定義からその引数がなくなったときは、空になります。",
			"arguments": {}
		},
		{
			"opcode": "functionArgumentsJson",
			"blockType": "REPORTER",
			"text": "function arguments JSON",
			"description": "Inside a function, reports all arguments as JSON text.",
			"descriptionJa": "関数の中で、すべての引数をJSONテキストとして返します。",
			"arguments": {}
		},
		{
			"opcode": "returnValue",
			"blockType": "COMMAND",
			"text": "return [VALUE]",
			"description": "Inside a function, returns a value and ends the script. JSON text is returned as JSON; other text is returned as a string.",
			"descriptionJa": "関数の中で値を返し、スクリプトを終了します。JSONテキストはJSONとして、それ以外のテキストは文字列として返します。",
			"arguments": { "VALUE": {
				"type": "STRING",
				"defaultValue": "0"
			} }
		},
		{
			"opcode": "breakLoop",
			"blockType": "COMMAND",
			"text": "break out of loop",
			"description": "Ends the innermost loop around this block and goes on with the block after the loop, also from inside `if`. Works in the loop blocks of Control and in `for each item of`. It does not leave a custom block or a function: outside a loop, or in a loop or wrapping block of another extension, it does nothing, and `last function error` says why. A `scope` of Named Values may be in between. TurboWarp Plus compiles a script that holds this block. In stock TurboWarp it runs without the compiler, so it is slower.",
			"descriptionJa": "このブロックを囲むいちばん内側の繰り返しを終え、繰り返しの次のブロックへ進みます。`もし`の中からも使えます。「制御」の繰り返しブロックと`for each item of`で使えます。カスタムブロックや関数の外へは抜けません。繰り返しの外や、ほかの拡張の繰り返し・囲むブロックの中では何もせず、`last function error`に理由を入れます。Named Valuesの`scope`は間にあってもかまいません。TurboWarp Plusでは、このブロックを含むスクリプトもコンパイルします。通常のTurboWarpではコンパイラを使わずに動くため、遅くなります。",
			"arguments": {}
		},
		{
			"opcode": "continueLoop",
			"blockType": "COMMAND",
			"text": "continue with next round of loop",
			"description": "Skips the rest of the blocks in the innermost loop around this block and goes on with its next round, if there is one. Otherwise the same as `break out of loop`.",
			"descriptionJa": "このブロックを囲むいちばん内側の繰り返しで、残りのブロックを飛ばして次の回へ進みます。次の回がなければ繰り返しを終えます。そのほかは`break out of loop`と同じです。",
			"arguments": {}
		},
		{
			"opcode": "tryCatch",
			"blockType": "CONDITIONAL",
			"branchCount": 2,
			"text": "try\nif it fails",
			"description": "Runs the upper blocks. As soon as `throw error` runs in them, or a block fails, the rest of them is skipped and the lower blocks run, where `caught error` tells what happened. Errors also come from custom blocks and from the functions called inside, through every function in between, which ends there. Without an error the lower blocks are skipped. A block of this extension fails when its call, or the result it awaits, fails. A block of another extension fails when it throws an error or its promise is rejected. One that handles its failures itself, and for example only keeps them for a `last error` block, is not caught unless that extension supports `try`. TurboWarp Plus compiles a script that holds this block. In stock TurboWarp it runs without the compiler, so it is slower.",
			"descriptionJa": "上のブロックを実行します。その中で`throw error`が実行されるか、ブロックが失敗すると、残りを飛ばして下のブロックを実行します。何が起きたかは`caught error`で分かります。中で使ったカスタムブロックや、呼び出した関数の中のエラーも受け取ります。間にある関数は、そこで終わります。エラーがなければ、下のブロックは実行しません。この拡張のブロックは、関数の呼び出しや、待っている結果が失敗したときに失敗します。ほかの拡張のブロックは、エラーを投げるか、Promiseが失敗したときに失敗します。失敗を自分で処理し、`last error`のようなブロックに残すだけの拡張の失敗は、その拡張が`try`に対応しているときだけ受け取ります。TurboWarp Plusでは、このブロックを含むスクリプトもコンパイルします。通常のTurboWarpではコンパイラを使わずに動くため、遅くなります。",
			"arguments": {}
		},
		{
			"opcode": "throwError",
			"blockType": "COMMAND",
			"text": "throw error [VALUE]",
			"description": "Skips everything up to the `try` around it, also one in a script that waits for this function. VALUE is text or JSON. An object can have a `message` and a `code`, as in {\"code\":\"EMPTY\",\"message\":\"The box is empty\"}. When no `try` is around it, this script ends, and `last function error` has the message; in a function, the call then reports empty text, and its script goes on. To throw a caught error again, give this block the `value` of `caught error`.",
			"descriptionJa": "このブロックを囲む`try`まで、残りをすべて飛ばします。この関数を待っているスクリプトの`try`にも届きます。VALUEはテキストかJSONです。{\"code\":\"EMPTY\",\"message\":\"箱が空です\"}のように、`message`と`code`を持つオブジェクトにもできます。囲む`try`がなければ、このスクリプトを終え、`last function error`にメッセージを入れます。関数の中なら、呼び出しは空文字列を返し、呼び出したスクリプトは続きます。受け取ったエラーをもう一度投げるには、`caught error`の`value`を渡します。",
			"arguments": { "VALUE": {
				"type": "STRING",
				"defaultValue": "Something went wrong"
			} }
		},
		{
			"opcode": "caughtError",
			"blockType": "REPORTER",
			"disableMonitor": true,
			"text": "caught error [PART]",
			"description": "In the lower blocks of `try`, tells about the error. `message` is its text. `code` is the `code` of a thrown object, `THROWN` for anything else thrown, or the reason a call failed, such as `NOT_FOUND` or `INVALID_ARGUMENTS`. For a block of another extension it is the code of its error, or `CALL_FAILED`. `value` is what was thrown, or an object with the code and message of a failed call. Empty elsewhere, also in a custom block or function called from there.",
			"descriptionJa": "`try`の下のブロックの中で、エラーの内容を返します。`message`は説明の文です。`code`は、投げたオブジェクトの`code`です。なければ`THROWN`です。呼び出しの失敗では、`NOT_FOUND`や`INVALID_ARGUMENTS`などの理由です。ほかの拡張の失敗では、そのエラーのコードか`CALL_FAILED`です。`value`は投げた値そのものです。呼び出しの失敗では、`code`と`message`を持つオブジェクトです。それ以外の場所では空です。そこから呼び出したカスタムブロックや関数の中でも空です。",
			"arguments": { "PART": {
				"type": "STRING",
				"defaultValue": "message",
				"menu": "errorParts"
			} }
		},
		{
			"opcode": "functionReference",
			"blockType": "REPORTER",
			"text": "function [FUNCTION]",
			"description": "Reports a function as a value, such as {\"$function\":\"add\"}, without calling it. Keep it in a variable, pass it to a function, or plug it into a block that calls a function. The value of a function with a unique id has the id before the name, and still works after a rename. Without an id, the value of a function for this sprite only also names the sprite. Only that sprite can call a function for this sprite only.",
			"descriptionJa": "関数を呼び出さずに、{\"$function\":\"add\"}のような値として返します。変数に入れたり、関数に渡したり、関数を呼び出すブロックに差し込んだりできます。固有IDを持つ関数の値は、名前の前にIDが入り、名前を変えたあとも使えます。IDのない「このスプライトのみ」の関数の値には、スプライト名も入ります。「このスプライトのみ」の関数は、そのスプライトだけが呼べます。",
			"arguments": { "FUNCTION": {
				"type": "STRING",
				"defaultValue": "",
				"menu": "functionNames"
			} }
		},
		{
			"opcode": "anonymousFunction",
			"blockType": "REPORTER",
			"disableMonitor": true,
			"branchCount": 1,
			"shape": "square",
			"text": "anonymous function [PARAMETERS]",
			"description": "A function without a name. Put its blocks inside; they do not run here. The block reports the function as a value, to plug into a block that calls a function, such as `[LIST] [METHOD] with [FUNCTION]` or `call function`, or to keep in a variable. PARAMETERS lists the names of the arguments, separated by commas, as literal text; read them with `function argument` or the argument blocks in the palette, and use `return` for the result. Arguments follow the order of PARAMETERS; those left out are empty, and extra ones are dropped. The function runs all at once, as the sprite that holds the block, and other sprites can call it through its value. It can read the arguments of the functions around it, `current item`, and the variables of the scopes of Named Values around it, as they were when this block ran. The value stands for this block, so it stops working when the block is deleted. On stock TurboWarp, the script that holds this block runs without the compiler, so it is slower; on the TurboWarp Plus runtime, this block does not keep it from being compiled. The blocks inside are compiled on both.",
			"descriptionJa": "名前のない関数です。中に関数のブロックを入れます。中のブロックは、その場では実行しません。このブロックは関数を値として返すので、`[LIST] [METHOD] with [FUNCTION]`や`call function`など、関数を呼び出すブロックに差し込むか、変数に入れて使います。PARAMETERSには引数の名前をカンマ区切りで直接書きます。引数は`function argument`か、パレットに並ぶ引数のブロックで読み、結果は`return`で返します。引数はPARAMETERSの順に渡され、足りない引数は空になり、余った引数は捨てられます。関数は、このブロックを置いたスプライトとして一気に実行します。値を受け取れば、ほかのスプライトからも呼べます。外側の関数の引数と`current item`も、このブロックを実行した時点の値で読めます。値はこのブロックを指すので、ブロックを消すと使えなくなります。素のTurboWarpでは、このブロックを置いたスクリプトはコンパイラを使わずに動くため、遅くなります。TurboWarp Plusのランタイムでは、このブロックがあってもコンパイルされます。中のブロックは、どちらでもコンパイルされます。",
			"arguments": { "PARAMETERS": {
				"type": "STRING",
				"defaultValue": "x"
			} }
		},
		{
			"opcode": "callFunction",
			"blockType": "REPORTER",
			"text": "call function [NAME] with [ARGS]",
			"description": "Calls a function by name and waits for its result. The name is looked up among this sprite's own functions, then the functions for all sprites. NAME can also be a function value. ARGS is JSON text, an object or a list of the arguments in order, and is checked against the args schema. On the TurboWarp Plus runtime a function that does not wait finishes within the call; on stock TurboWarp a call takes at least one frame.",
			"descriptionJa": "名前で関数を呼び出し、結果を待って返します。名前は、このスプライト自身の関数、すべてのスプライト用の関数の順に探します。NAMEには関数の値も使えます。ARGSはJSONテキストで、オブジェクトか、引数を順に並べた配列を書き、args schemaで検査されます。TurboWarp Plusのランタイムでは待ちのない関数は呼び出しの中で終わり、素のTurboWarpでは少なくとも1フレームかかります。",
			"arguments": {
				"NAME": {
					"type": "STRING",
					"defaultValue": "add"
				},
				"ARGS": {
					"type": "STRING",
					"defaultValue": "{\"a\":1,\"b\":2}"
				}
			}
		},
		{
			"opcode": "callFunctionFromMenu",
			"blockType": "REPORTER",
			"text": "call [FUNCTION] with [ARGS]",
			"description": "Calls a function chosen from the functions this sprite can call: its own functions and the functions for all sprites. Otherwise the same as `call function`.",
			"descriptionJa": "このスプライトが呼べる関数（このスプライト自身の関数と、すべてのスプライト用の関数）から選んで呼び出します。それ以外は`call function`と同じです。",
			"arguments": {
				"FUNCTION": {
					"type": "STRING",
					"defaultValue": "",
					"menu": "functionNames"
				},
				"ARGS": {
					"type": "STRING",
					"defaultValue": "{}"
				}
			}
		},
		{
			"opcode": "callFunctionWithInputs",
			"blockType": "REPORTER",
			"dynamic": true,
			"text": "call add a [ARG1] b [ARG2]",
			"description": "Calls a function with one input per argument, so variables and other blocks can be plugged in directly. The palette shows one such block for each function the edited sprite can call; `add` with `a` and `b` is an example. A function appears when all of its arguments are required and each is a number, integer, string, boolean, or function. Press the function name to choose another function. A call of a function with a unique id follows changes of its name and arguments in every sprite, and shows \"not defined\" when the hat is gone. For a function without an id, TurboWarp Plus Editor updates placed blocks when the arguments change in the definition; on stock TurboWarp, or after renaming the function, replace them with new ones from the palette. Otherwise the same as `call function`.",
			"descriptionJa": "引数ごとの差し込み口を持つ呼び出しブロックです。変数や計算のブロックをそのまま入れられます。編集中のスプライトから呼べる関数ごとに、1つずつパレットに並びます（`add` と `a`、`b` は例です）。並ぶのは、引数がすべて必須で、それぞれの型が数値、整数、文字列、真偽値、関数のどれか1つの関数です。関数名を押すと、別の関数を選べます。固有IDを持つ関数の呼び出しは、名前や引数の変更に、すべてのスプライトで合わせて変わり、ハットがなくなると「定義なし」と表示します。IDのない関数では、定義の側で引数を変えると、TurboWarp Plus Editorが置いたブロックの形も更新します。本家のTurboWarpで変えたときと、関数名を変えたときは、パレットから新しいブロックを出して置き換えてください。それ以外は`call function`と同じです。",
			"arguments": {
				"ARG1": {
					"type": "NUMBER",
					"defaultValue": "0"
				},
				"ARG2": {
					"type": "NUMBER",
					"defaultValue": "0"
				}
			}
		},
		{
			"opcode": "mapList",
			"blockType": "REPORTER",
			"text": "map [LIST] with [FUNCTION]",
			"description": "Calls the function for each item of a JSON array, in order, and reports a JSON array of the results. The first argument of the function receives the item, and the second, if it has one, the number of the item from 0.",
			"descriptionJa": "JSON配列の項目ごとに関数を順に呼び出し、結果を並べたJSON配列を返します。関数の1番目の引数に項目を、2番目の引数があれば0から数えた番号を渡します。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"FUNCTION": {
					"type": "STRING",
					"defaultValue": "",
					"menu": "functionNames"
				}
			}
		},
		{
			"opcode": "filterList",
			"blockType": "REPORTER",
			"text": "filter [LIST] with [FUNCTION]",
			"description": "Calls the function for each item of a JSON array, in order, and reports a JSON array of the items for which it returned true. The function receives the same arguments as with `map` and must return true or false; any other result is an error.",
			"descriptionJa": "JSON配列の項目ごとに関数を順に呼び出し、結果が真の項目だけを並べたJSON配列を返します。関数に渡す引数は`map`と同じです。関数は真か偽を返す必要があり、それ以外の結果はエラーになります。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"FUNCTION": {
					"type": "STRING",
					"defaultValue": "",
					"menu": "functionNames"
				}
			}
		},
		{
			"opcode": "reduceList",
			"blockType": "REPORTER",
			"text": "reduce [LIST] with [FUNCTION] from [INITIAL]",
			"description": "Combines the items of a JSON array into one value. The first argument of the function receives the result so far, which starts as INITIAL, and the second receives the item; what it returns is the next result. An empty array reports INITIAL.",
			"descriptionJa": "JSON配列の項目を1つの値にまとめます。関数の1番目の引数にそれまでの結果（最初はINITIAL）を、2番目の引数に項目を渡し、返した値を次の結果にします。空の配列では、INITIALを返します。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"FUNCTION": {
					"type": "STRING",
					"defaultValue": "",
					"menu": "functionNames"
				},
				"INITIAL": {
					"type": "STRING",
					"defaultValue": "0"
				}
			}
		},
		{
			"opcode": "forEachItem",
			"blockType": "LOOP",
			"text": "for each item of [LIST]",
			"description": "Runs the blocks inside it once for each item of a JSON array, in order. Inside it, `current item` and `current item number` report the item. The array is read once, at the start, and the number of items is not limited. When LIST is not a JSON array, the blocks inside do not run, and `last function error` says why.",
			"descriptionJa": "JSON配列の項目ごとに、囲んだブロックを順に実行します。中では`current item`と`current item number`で項目と番号を取り出せます。配列は始めに1回だけ読み、件数の上限はありません。LISTがJSON配列でないときは、囲んだブロックを実行せず、`last function error`に理由を入れます。",
			"arguments": { "LIST": {
				"type": "STRING",
				"defaultValue": "[1,2,3]"
			} }
		},
		{
			"opcode": "currentItem",
			"blockType": "REPORTER",
			"disableMonitor": true,
			"text": "current item",
			"description": "The item that `for each item of` is at; in nested loops, that of the innermost one. An object or an array is reported as JSON text. Empty outside a loop. A named function called in the loop runs as its own script, so give it the item as an argument.",
			"descriptionJa": "`for each item of`が処理している項目を返します。入れ子では、いちばん内側の項目です。オブジェクトと配列はJSON文字列で返します。繰り返しの外では空です。中から呼び出した名前付き関数は別のスクリプトとして動くので、項目は引数で渡してください。",
			"arguments": {}
		},
		{
			"opcode": "currentItemNumber",
			"blockType": "REPORTER",
			"disableMonitor": true,
			"text": "current item number",
			"description": "The number of the item, from 0, that `for each item of` is at; in nested loops, that of the innermost one. Empty outside a loop.",
			"descriptionJa": "`for each item of`が処理している項目の、0から数えた番号を返します。入れ子では、いちばん内側の番号です。繰り返しの外では空です。",
			"arguments": {}
		},
		{
			"opcode": "arrayWithFunction",
			"blockType": "REPORTER",
			"text": "[LIST] [METHOD] with [FUNCTION]",
			"description": "Calls the array method of the same name in JavaScript, with a named function as its callback. FUNCTION is chosen from the menu, or is a function value or a name from another block. The function receives an item and its number from 0; for `sort`, it receives two items and returns a negative number, 0, or a positive number. The test of `filter` and the `find` methods must return true or false. `find` reports empty text when nothing is found, and the `Index` methods report -1. `groupBy` is `Object.groupBy`: it reports a JSON object of arrays, by the key the function returns. The given array never changes. `reduce` and `reduceRight` start with the first item they reach, so an empty array is an error; use the block with INITIAL to start from another value.",
			"descriptionJa": "JavaScriptの同じ名前の配列メソッドを、名前付き関数をコールバックにして呼び出します。FUNCTIONはメニューから選ぶか、関数の値や関数名を返すブロックを差し込みます。関数には、項目と、0から数えた番号を渡します。`sort`では2つの項目を渡し、関数は負の数、0、正の数のどれかを返します。`filter`と`find`系の関数は、真か偽を返す必要があります。見つからないとき、`find`は空文字、`Index`の付くメソッドは-1を返します。`groupBy`は`Object.groupBy`と同じで、関数が返したキーごとに項目の配列をまとめたJSONオブジェクトを返します。元の配列は変わりません。`reduce`と`reduceRight`は最初に読む項目から始めるので、空の配列ではエラーになります。別の値から始めるには、INITIALのあるブロックを使います。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"METHOD": {
					"type": "STRING",
					"defaultValue": "find",
					"menu": "arrayFunctionMethods"
				},
				"FUNCTION": {
					"type": "STRING",
					"defaultValue": "",
					"menu": "functionValues"
				}
			}
		},
		{
			"opcode": "arrayTest",
			"blockType": "BOOLEAN",
			"text": "[LIST] [METHOD] with [FUNCTION] ?",
			"description": "`some` is true when the function returns true for at least one item, and `every` when it does so for all of them. As in JavaScript, it stops as soon as the answer is known, and for an empty array `some` is false and `every` is true.",
			"descriptionJa": "`some`は関数が真を返す項目が1つでもあるとき、`every`はすべての項目で真を返すときに真になります。JavaScriptと同じく、答えが決まったところで止まり、空の配列では`some`は偽、`every`は真です。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"METHOD": {
					"type": "STRING",
					"defaultValue": "some",
					"menu": "arrayTestMethods"
				},
				"FUNCTION": {
					"type": "STRING",
					"defaultValue": "",
					"menu": "functionValues"
				}
			}
		},
		{
			"opcode": "arrayReduce",
			"blockType": "REPORTER",
			"text": "[LIST] [METHOD] with [FUNCTION] from [INITIAL]",
			"description": "Combines the items into one value, as the `reduce` block does; `reduceRight` starts at the last item. FUNCTION also accepts a function value from another block.",
			"descriptionJa": "`reduce`ブロックと同じく、項目を1つの値にまとめます。`reduceRight`は最後の項目から始めます。FUNCTIONには、関数の値を返すブロックも差し込めます。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"METHOD": {
					"type": "STRING",
					"defaultValue": "reduce",
					"menu": "arrayReduceMethods"
				},
				"FUNCTION": {
					"type": "STRING",
					"defaultValue": "",
					"menu": "functionValues"
				},
				"INITIAL": {
					"type": "STRING",
					"defaultValue": "0"
				}
			}
		},
		{
			"opcode": "arrayForEach",
			"blockType": "COMMAND",
			"text": "[LIST] forEach [FUNCTION]",
			"description": "Calls the function for each item, in order, and ignores what it returns.",
			"descriptionJa": "項目ごとに関数を順に呼び出します。戻り値は使いません。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"FUNCTION": {
					"type": "STRING",
					"defaultValue": "",
					"menu": "functionValues"
				}
			}
		},
		{
			"opcode": "arrayPlain",
			"blockType": "REPORTER",
			"text": "[LIST] [METHOD]",
			"description": "`length` is the number of items. `sort` and `reverse` report a new array, as `toSorted` and `toReversed` do in JavaScript. Without a function, `sort` compares items as text, so [10,9,1] becomes [1,10,9]; to sort numbers, use the block with a function. `keys` reports the item numbers, and `entries` pairs of number and item. `pop` and `shift` report the array without its last or first item; to read that item, use `at` with -1 or 0. `values` reports the items, `toString` joins them with commas, and `toLocaleString` does so with numbers written as in the language of the browser.",
			"descriptionJa": "`length`は項目の数です。`sort`と`reverse`は、JavaScriptの`toSorted`・`toReversed`と同じく、新しい配列を返します。関数を使わない`sort`は項目を文字として比べるので、[10,9,1]は[1,10,9]になります。数の順に並べるには、関数を指定するブロックを使います。`keys`は項目の番号、`entries`は番号と項目の組を並べた配列を返します。`pop`は最後の項目を、`shift`は最初の項目を除いた配列を返します。除く項目を読むには、`at`に-1か0を指定します。`values`は項目を並べた配列、`toString`は項目をカンマでつないだ文字です。`toLocaleString`は、数をブラウザーの言語の書き方にしてつなぎます。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"METHOD": {
					"type": "STRING",
					"defaultValue": "length",
					"menu": "arrayPlainMethods"
				}
			}
		},
		{
			"opcode": "arrayWithValue",
			"blockType": "REPORTER",
			"text": "[LIST] [METHOD] [VALUE]",
			"description": "Calls an array method that takes one value. `at`: the item with this number from 0; a negative number counts from the end. `indexOf` and `lastIndexOf`: the number of the item equal to VALUE, or -1. `concat`: the array with VALUE added at the end; the items of VALUE when it is an array. `join`: the items as text, with VALUE between them. `flat`: nested arrays opened up, VALUE levels deep. VALUE is read as JSON, so 1 is a number and \"1\" is text; anything else is text. Arrays and objects are equal when their contents are. `push` and `unshift`: the array with VALUE as one more item at the end or at the start, also when it is an array.",
			"descriptionJa": "値を1つ取る配列メソッドを呼び出します。`at`は0から数えた番号の項目で、負の数は後ろから数えます。`indexOf`・`lastIndexOf`は、VALUEと等しい項目の番号か-1です。`concat`は、VALUEを後ろに加えた配列です（VALUEが配列なら、その項目を加えます）。`join`は、VALUEを間に挟んで項目をつないだ文字です。`flat`は、入れ子の配列をVALUE段まで開きます。VALUEはJSONとして読むので、1は数、\"1\"は文字です。JSONでなければ文字です。配列とオブジェクトは、中身が同じなら等しいとみなします。`push`は後ろに、`unshift`は前に、VALUEを1つの項目として加えた配列です。VALUEが配列でも、開かずに加えます。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"METHOD": {
					"type": "STRING",
					"defaultValue": "indexOf",
					"menu": "arrayValueMethods"
				},
				"VALUE": {
					"type": "STRING",
					"defaultValue": "2"
				}
			}
		},
		{
			"opcode": "arrayIncludes",
			"blockType": "BOOLEAN",
			"text": "[LIST] includes [VALUE] ?",
			"description": "Whether the array has an item equal to VALUE. Values are compared as with `indexOf`.",
			"descriptionJa": "VALUEと等しい項目が配列にあるかを返します。比べ方は`indexOf`と同じです。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"VALUE": {
					"type": "STRING",
					"defaultValue": "2"
				}
			}
		},
		{
			"opcode": "arraySlice",
			"blockType": "REPORTER",
			"text": "[LIST] slice from [START] to [END]",
			"description": "Reports the items from number START up to, but not including, number END. Numbers start at 0, and negative ones count from the end. An empty END means the end of the array.",
			"descriptionJa": "START番からEND番の手前までの項目を、配列で返します。番号は0から数え、負の数は後ろから数えます。ENDが空欄なら最後までです。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"START": {
					"type": "STRING",
					"defaultValue": "0"
				},
				"END": {
					"type": "STRING",
					"defaultValue": "2"
				}
			}
		},
		{
			"opcode": "arraySplice",
			"blockType": "REPORTER",
			"text": "[LIST] splice at [START] remove [COUNT] insert [ITEMS]",
			"description": "Reports a new array in which COUNT items from number START are replaced by the items of the JSON array ITEMS, as `toSpliced` does in JavaScript.",
			"descriptionJa": "START番からCOUNT個の項目を、JSON配列ITEMSの項目で置き換えた新しい配列を返します。JavaScriptの`toSpliced`と同じです。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"START": {
					"type": "STRING",
					"defaultValue": "1"
				},
				"COUNT": {
					"type": "STRING",
					"defaultValue": "1"
				},
				"ITEMS": {
					"type": "STRING",
					"defaultValue": "[]"
				}
			}
		},
		{
			"opcode": "arrayReplace",
			"blockType": "REPORTER",
			"text": "[LIST] with item [INDEX] as [VALUE]",
			"description": "Reports a new array in which the item with number INDEX from 0 is VALUE, as `with` does in JavaScript. A number outside the array is an error.",
			"descriptionJa": "0から数えたINDEX番の項目をVALUEに置き換えた新しい配列を返します。JavaScriptの`with`と同じです。範囲外の番号はエラーです。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"INDEX": {
					"type": "STRING",
					"defaultValue": "0"
				},
				"VALUE": {
					"type": "STRING",
					"defaultValue": "9"
				}
			}
		},
		{
			"opcode": "arraySearchFrom",
			"blockType": "REPORTER",
			"text": "[LIST] [METHOD] [VALUE] from item [START]",
			"description": "The number of the item equal to VALUE, or -1. `indexOf` looks from number START to the end, and `lastIndexOf` from number START back to the first item. Numbers start at 0, and negative ones count from the end. An empty START searches the whole array.",
			"descriptionJa": "VALUEと等しい項目の番号か、-1を返します。`indexOf`はSTART番から後ろへ、`lastIndexOf`はSTART番から前へ探します。番号は0から数え、負の数は後ろから数えます。STARTが空欄なら全体を探します。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,1]"
				},
				"METHOD": {
					"type": "STRING",
					"defaultValue": "indexOf",
					"menu": "arraySearchMethods"
				},
				"VALUE": {
					"type": "STRING",
					"defaultValue": "1"
				},
				"START": {
					"type": "STRING",
					"defaultValue": "1"
				}
			}
		},
		{
			"opcode": "arrayFill",
			"blockType": "REPORTER",
			"text": "[LIST] fill [VALUE] from [START] to [END]",
			"description": "Reports a new array in which the items from number START up to, but not including, number END are VALUE. Numbers start at 0, and negative ones count from the end. An empty START or END means the start or the end of the array.",
			"descriptionJa": "START番からEND番の手前までの項目を、VALUEにした新しい配列を返します。番号は0から数え、負の数は後ろから数えます。STARTが空欄なら最初から、ENDが空欄なら最後までです。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"VALUE": {
					"type": "STRING",
					"defaultValue": "0"
				},
				"START": {
					"type": "STRING",
					"defaultValue": "0"
				},
				"END": {
					"type": "STRING",
					"defaultValue": ""
				}
			}
		},
		{
			"opcode": "arrayCopyWithin",
			"blockType": "REPORTER",
			"text": "[LIST] copyWithin to [TARGET] from [START] to [END]",
			"description": "Reports a new array of the same length, in which the items from number START up to, but not including, number END are written over those from number TARGET on. Numbers start at 0, and negative ones count from the end. An empty END means the end of the array.",
			"descriptionJa": "START番からEND番の手前までの項目を、TARGET番以降に上書きした、同じ長さの新しい配列を返します。番号は0から数え、負の数は後ろから数えます。ENDが空欄なら最後までです。",
			"arguments": {
				"LIST": {
					"type": "STRING",
					"defaultValue": "[1,2,3,4,5]"
				},
				"TARGET": {
					"type": "STRING",
					"defaultValue": "0"
				},
				"START": {
					"type": "STRING",
					"defaultValue": "3"
				},
				"END": {
					"type": "STRING",
					"defaultValue": ""
				}
			}
		},
		{
			"opcode": "arrayFromValue",
			"blockType": "REPORTER",
			"text": "array from [VALUE]",
			"description": "Makes an array, as `Array.from` does in JavaScript: the characters of a text, or, from {\"length\":3}, an array of three empty (null) items. With `keys`, that gives the numbers from 0 to 2. An array is reported as it is.",
			"descriptionJa": "JavaScriptの`Array.from`と同じく、配列を作ります。文字からは1文字ずつの配列、{\"length\":3}からは空（null）の項目が3つの配列ができます。これに`keys`を使うと、0から2までの数が並びます。配列はそのまま返します。",
			"arguments": { "VALUE": {
				"type": "STRING",
				"defaultValue": "abc"
			} }
		},
		{
			"opcode": "arrayIsArray",
			"blockType": "BOOLEAN",
			"text": "[VALUE] is an array ?",
			"description": "Whether VALUE is a JSON array, as `Array.isArray` tells in JavaScript.",
			"descriptionJa": "VALUEがJSON配列かを返します。JavaScriptの`Array.isArray`と同じです。",
			"arguments": { "VALUE": {
				"type": "STRING",
				"defaultValue": "[1,2,3]"
			} }
		},
		{
			"opcode": "shallowEquals",
			"blockType": "BOOLEAN",
			"text": "[A] equals [B] (shallow)",
			"description": "Whether two values are the same, comparing one level of JSON arrays and objects. Text must be the same to the letter, so Apple and apple differ, and so do 1.0 and 1. The number 3 and the text \"3\" are the same, because a project cannot see the difference. As in JavaScript, an array or object inside another is never equal to one made separately, so [[1]] and [[1]] differ; use the deep block for those.",
			"descriptionJa": "2つの値が等しいかを、JSON配列とオブジェクトの1段目だけを比べて返します。文字は大文字小文字も含めて同じでなければならず、Appleとapple、1.0と1は等しくありません。数の3と文字の\"3\"は、作品の中では見分けられないので等しいとみなします。中に入った配列やオブジェクトは、JavaScriptで別々に作ったものと同じく等しくなりません。[[1]]と[[1]]も等しくないので、その場合はディープのブロックを使います。",
			"arguments": {
				"A": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"B": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				}
			}
		},
		{
			"opcode": "deepEquals",
			"blockType": "BOOLEAN",
			"text": "[A] equals [B] (deep)",
			"description": "Whether two values are the same, comparing JSON arrays and objects at every depth. The order of the keys of an object does not matter; the order of the items of an array does. Text and numbers are compared as in the shallow block.",
			"descriptionJa": "2つの値が等しいかを、JSON配列とオブジェクトの中まで、すべての段を比べて返します。オブジェクトのキーの順番は問いません。配列の項目の順番は問います。文字と数の比べ方は、シャローのブロックと同じです。",
			"arguments": {
				"A": {
					"type": "STRING",
					"defaultValue": "[1,[2,3]]"
				},
				"B": {
					"type": "STRING",
					"defaultValue": "[1,[2,3]]"
				}
			}
		},
		{
			"opcode": "equalsWithFunction",
			"blockType": "BOOLEAN",
			"text": "[A] equals [B] with [FUNCTION]",
			"description": "Whether two values are the same by a function that you choose, such as an anonymous function. The function receives two values and must return true or false. For two arrays, it receives the items at the same place, pair by pair, and stops at the first false; arrays of different lengths, and an array and another value, are not equal. Any other two values are given to the function as they are. When the function fails, the block reports false and `last function error` has the reason.",
			"descriptionJa": "2つの値が等しいかを、無名関数など、選んだ関数で判定します。関数は2つの値を受け取り、真か偽を返す必要があります。配列どうしなら、同じ位置の項目を1組ずつ渡し、偽が返ったところで止まります。長さの違う配列や、配列とほかの値は等しくありません。それ以外は、2つの値をそのまま関数に渡します。関数が失敗すると偽を返し、理由は`last function error`で読めます。",
			"arguments": {
				"A": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"B": {
					"type": "STRING",
					"defaultValue": "[1,2,3]"
				},
				"FUNCTION": {
					"type": "STRING",
					"defaultValue": "",
					"menu": "functionValues"
				}
			}
		},
		{
			"opcode": "listAsArray",
			"blockType": "REPORTER",
			"text": "list [NAME] as array",
			"description": "Reports a Scratch list as a JSON array, for the blocks that take an array. Items that read as a number, true, false, or a JSON array or object become one; any other item is text, including 007 and 1.0.",
			"descriptionJa": "Scratchのリストを、配列を受け取るブロックに渡せるJSON配列にして返します。数、true、false、JSONの配列やオブジェクトと読める項目はその値になります。007や1.0を含め、ほかの項目は文字です。",
			"arguments": { "NAME": {
				"type": "STRING",
				"menu": "listNames"
			} }
		},
		{
			"opcode": "startFunctionWithInputs",
			"blockType": "REPORTER",
			"dynamic": true,
			"text": "start add a [ARG1] b [ARG2]",
			"description": "Starts a function without waiting, with one input per argument, and reports a promise reference for `await … then`, `await`, and `await all`. The palette shows one such block for each function that has a `call` block with inputs; `add` with `a` and `b` is an example. It follows changes of the function as that block does, in TurboWarp Plus Editor also for a function without an id. Otherwise the same as `start function`.",
			"descriptionJa": "引数ごとの差し込み口を持つ、関数を待たずに開始するブロックです。`await … then`、`await`、`await all`に渡すPromiseへの参照を返します。差し込み口を持つ`call`ブロックと同じ関数が、1つずつパレットに並びます（`add` と `a`、`b` は例です）。関数の変更には、`call`ブロックと同じように合わせて変わります。IDのない関数の引数の変更に合わせるのは、TurboWarp Plus Editorだけです。それ以外は`start function`と同じです。",
			"arguments": {
				"ARG1": {
					"type": "NUMBER",
					"defaultValue": "0"
				},
				"ARG2": {
					"type": "NUMBER",
					"defaultValue": "0"
				}
			}
		},
		{
			"opcode": "startFunction",
			"blockType": "REPORTER",
			"text": "start function [NAME] with [ARGS]",
			"description": "Starts a function without waiting and reports a promise reference as JSON text.",
			"descriptionJa": "関数を待たずに開始し、Promiseへの参照をJSONテキストで返します。",
			"arguments": {
				"NAME": {
					"type": "STRING",
					"defaultValue": "add"
				},
				"ARGS": {
					"type": "STRING",
					"defaultValue": "{\"a\":1,\"b\":2}"
				}
			}
		},
		{
			"opcode": "awaitBranches",
			"blockType": "CONDITIONAL",
			"branchCount": 2,
			"text": "await [PROMISE], then\nif it fails",
			"description": "Waits for a promise reference from `start function`, then runs the first script inside it, or the second one when the call failed. Inside them, `awaited result` and `reason of the failure` tell the outcome. The blocks below go on after that script. Put `start function` itself into PROMISE, or a variable that holds its reference; the result of `call function` is not a reference, and runs the second script.",
			"descriptionJa": "`start function`が返したPromiseへの参照を待ち、結果が届いたら上の枠を、呼び出しが失敗したら下の枠を実行します。枠の中では、`awaited result`で結果を、`reason of the failure`で失敗の理由を取り出せます。下に続くブロックは、枠の実行が終わってから動きます。PROMISEには、`start function`を直接差し込むか、参照を入れた変数を使います。`call function`の結果は参照ではないので、下の枠を実行します。",
			"arguments": { "PROMISE": {
				"type": "STRING",
				"defaultValue": "{\"$promise\":\"p_1\"}"
			} }
		},
		{
			"opcode": "awaitedResult",
			"blockType": "REPORTER",
			"disableMonitor": true,
			"text": "awaited result",
			"description": "The result that the `await … then` around this block waited for; with one inside another, that of the innermost one. An object or an array is reported as JSON text. Empty in the script for a failure, and outside the block. A custom block or a named function called from there does not have it, so give it the result as an argument.",
			"descriptionJa": "このブロックを囲む`await … then`が待った結果を返します。入れ子では、いちばん内側の結果です。オブジェクトと配列はJSON文字列で返します。失敗したときの枠の中と、`await … then`の外では空です。中から呼び出したブロック定義や名前付き関数では読めないので、結果は引数で渡してください。",
			"arguments": {}
		},
		{
			"opcode": "awaitedError",
			"blockType": "REPORTER",
			"disableMonitor": true,
			"text": "reason of the failure",
			"description": "Why the call that the `await … then` around this block waited for failed, such as the message of `throw error`. Empty when it did not fail, and outside the block. Unlike `last function error`, no other script changes it.",
			"descriptionJa": "このブロックを囲む`await … then`が待った呼び出しの、失敗の理由を返します。`throw error`で終わった関数なら、投げたエラーのメッセージです。失敗していないときと、`await … then`の外では空です。`last function error`と違い、ほかのスクリプトに書き換えられません。",
			"arguments": {}
		},
		{
			"opcode": "awaitResult",
			"blockType": "REPORTER",
			"text": "await [PROMISE]",
			"description": "Waits for a promise reference from start function and reports its result.",
			"descriptionJa": "start functionが返したPromiseへの参照を待ち、その結果を返します。",
			"arguments": { "PROMISE": {
				"type": "STRING",
				"defaultValue": "{\"$promise\":\"p_1\"}"
			} }
		},
		{
			"opcode": "awaitAll",
			"blockType": "REPORTER",
			"text": "await all [PROMISES]",
			"description": "Waits for a JSON array of promise references and reports a JSON array of results. Failed calls become {\"$error\": message}.",
			"descriptionJa": "Promiseへの参照のJSON配列をすべて待ち、結果のJSON配列を返します。失敗した呼び出しは{\"$error\": メッセージ}になります。",
			"arguments": { "PROMISES": {
				"type": "STRING",
				"defaultValue": "[]"
			} }
		},
		{
			"opcode": "isSettled",
			"blockType": "BOOLEAN",
			"text": "[PROMISE] settled?",
			"description": "Reports whether a started function has finished, without waiting.",
			"descriptionJa": "開始した関数が終わったかを、待たずに返します。",
			"arguments": { "PROMISE": {
				"type": "STRING",
				"defaultValue": "{\"$promise\":\"p_1\"}"
			} }
		},
		{
			"opcode": "isDefined",
			"blockType": "BOOLEAN",
			"text": "function [NAME] defined?",
			"description": "Reports whether this sprite can call a function with this name: one of its own functions or a function for all sprites.",
			"descriptionJa": "このスプライトがこの名前の関数を呼べるか（このスプライト自身の関数、またはすべてのスプライト用の関数があるか）を返します。",
			"arguments": { "NAME": {
				"type": "STRING",
				"defaultValue": "add"
			} }
		},
		{
			"opcode": "lastError",
			"blockType": "REPORTER",
			"text": "last function error",
			"description": "Reports the most recent function error, or an empty string.",
			"descriptionJa": "直近の関数のエラーを返します。エラーがなければ空文字列を返します。",
			"arguments": {}
		}
	],
	menus: {
		"exportModes": {
			"acceptReporters": false,
			"items": ["none", "tool"]
		},
		"errorParts": {
			"acceptReporters": false,
			"items": [
				{
					"text": "message",
					"value": "message"
				},
				{
					"text": "code",
					"value": "code"
				},
				{
					"text": "value",
					"value": "value"
				}
			]
		},
		"functionScopes": {
			"acceptReporters": false,
			"items": [{
				"text": "all sprites",
				"value": "global"
			}, {
				"text": "this sprite only",
				"value": "sprite"
			}]
		},
		"runModes": {
			"acceptReporters": false,
			"items": [{
				"text": "all at once",
				"value": "instant"
			}, {
				"text": "frame by frame",
				"value": "frames"
			}]
		},
		"functionNames": {
			"acceptReporters": false,
			"items": "functionMenu"
		},
		"propertyTypes": {
			"acceptReporters": false,
			"items": [
				"string",
				"number",
				"integer",
				"boolean",
				"null",
				"object",
				"array",
				"array of string",
				"array of number",
				"array of integer",
				"array of boolean",
				"array of object"
			]
		},
		"presenceModes": {
			"acceptReporters": false,
			"items": ["required", "optional"]
		},
		"constraintKeywords": {
			"acceptReporters": false,
			"items": [
				"minimum",
				"maximum",
				"minLength",
				"maxLength",
				"minItems",
				"maxItems"
			]
		},
		"allowModes": {
			"acceptReporters": false,
			"items": ["no", "yes"]
		},
		"functionValues": {
			"acceptReporters": true,
			"items": "functionMenu"
		},
		"listNames": {
			"acceptReporters": false,
			"items": "listMenu"
		},
		"arrayFunctionMethods": {
			"acceptReporters": false,
			"items": [
				"map",
				"flatMap",
				"filter",
				"find",
				"findIndex",
				"findLast",
				"findLastIndex",
				"groupBy",
				{
					"text": "sort",
					"value": "toSorted"
				},
				"reduce",
				"reduceRight"
			]
		},
		"arrayTestMethods": {
			"acceptReporters": false,
			"items": ["some", "every"]
		},
		"arrayReduceMethods": {
			"acceptReporters": false,
			"items": ["reduce", "reduceRight"]
		},
		"arrayPlainMethods": {
			"acceptReporters": false,
			"items": [
				"length",
				"pop",
				"shift",
				{
					"text": "reverse",
					"value": "toReversed"
				},
				{
					"text": "sort",
					"value": "toSorted"
				},
				"keys",
				"values",
				"entries",
				"toString",
				"toLocaleString"
			]
		},
		"arrayValueMethods": {
			"acceptReporters": false,
			"items": [
				"at",
				"push",
				"unshift",
				"concat",
				"flat",
				"indexOf",
				"join",
				"lastIndexOf"
			]
		},
		"arraySearchMethods": {
			"acceptReporters": false,
			"items": ["indexOf", "lastIndexOf"]
		}
	}
};
//#endregion
//#region src/schema-builder.ts
/**
* Lowers `define schema` block stacks into the canonical JSON Schema objects consumed by
* `validateAgainstSchema`.
*
* The builder is declarative: it reads literal block fields before any script runs and never
* executes the blocks it reads. Every schema it produces is checked with `validateSchemaDefinition`,
* so a block-built schema and a hand-written JSON one go through one validator and one diagnostic
* format.
*/
var SCHEMA_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,128}$/u;
/** Complete SemVer, as the named-data schema identity contract requires. */
var SCHEMA_VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;
var PROPERTY_TYPES = {
	string: () => ({ type: "string" }),
	number: () => ({ type: "number" }),
	integer: () => ({ type: "integer" }),
	boolean: () => ({ type: "boolean" }),
	null: () => ({ type: "null" }),
	object: () => ({ type: "object" }),
	array: () => ({ type: "array" }),
	"array of string": () => ({
		type: "array",
		items: { type: "string" }
	}),
	"array of number": () => ({
		type: "array",
		items: { type: "number" }
	}),
	"array of integer": () => ({
		type: "array",
		items: { type: "integer" }
	}),
	"array of boolean": () => ({
		type: "array",
		items: { type: "boolean" }
	}),
	"array of object": () => ({
		type: "array",
		items: { type: "object" }
	})
};
var CONSTRAINT_KEYWORDS = /* @__PURE__ */ new Set([
	"minimum",
	"maximum",
	"minLength",
	"maxLength",
	"minItems",
	"maxItems"
]);
/** Keywords that describe the array itself rather than each of its items. */
var ARRAY_LEVEL_KEYWORDS = /* @__PURE__ */ new Set(["minItems", "maxItems"]);
/**
* Reads every `define schema` hat in the project and lowers it to a canonical JSON Schema.
* A hat that cannot be read is reported in `errors` and left out of `schemas`.
*/
function scanSchemaDefinitions(targets, opcodes) {
	const drafts = [];
	const errors = [];
	const seen = /* @__PURE__ */ new Map();
	for (const target of targets) {
		if (target.isOriginal === false) continue;
		const targetName = target.getName?.() ?? (target.isStage ? "Stage" : "sprite");
		const blocks = target.blocks._blocks;
		for (const block of Object.values(blocks)) {
			if (block.opcode !== opcodes.hat || block.topLevel === false) continue;
			const where = `${targetName} (block ${block.id})`;
			try {
				const draft = readDraft(block, blocks, opcodes, targetName);
				const key = `${draft.name}@${draft.version}`;
				const previous = seen.get(key);
				if (previous !== void 0) throw new Error(`schema "${key}" is already defined in ${previous}`);
				seen.set(key, where);
				drafts.push(draft);
			} catch (error) {
				errors.push(`${where}: ${messageOf$2(error)}`);
			}
		}
	}
	const byKey = new Map(drafts.map((draft) => [`${draft.name}@${draft.version}`, draft]));
	const schemas = [];
	for (const draft of drafts) try {
		const schema = lowerDraft(draft, byKey, []);
		validateSchemaDefinition(schema, `schema ${draft.name}`);
		schemas.push({
			name: draft.name,
			version: draft.version,
			schema,
			targetName: draft.targetName,
			blockId: draft.blockId
		});
	} catch (error) {
		errors.push(`${draft.targetName} (block ${draft.blockId}): ${messageOf$2(error)}`);
	}
	schemas.sort((left, right) => compare(`${left.name}@${left.version}`, `${right.name}@${right.version}`));
	return {
		schemas,
		errors
	};
}
/** Parses `Name` or `Name@1.2.3`. */
function parseSchemaReference(text, label) {
	const trimmed = text.trim();
	const at = trimmed.lastIndexOf("@");
	const name = at > 0 ? trimmed.slice(0, at) : trimmed;
	const version = at > 0 ? trimmed.slice(at + 1) : void 0;
	if (!SCHEMA_NAME_PATTERN.test(name)) throw new Error(`${label} must be 1-128 letters, digits, ".", "_" or "-"`);
	if (version !== void 0 && !SCHEMA_VERSION_PATTERN.test(version)) throw new Error(`${label} version "${version}" must be a complete SemVer value such as 1.0.0`);
	return version === void 0 ? { name } : {
		name,
		version
	};
}
/**
* Resolves a `Name` or `Name@1.2.3` reference against scanned schemas. An unknown name or version
* fails; a name with several versions and no pinned version is ambiguous rather than guessed.
*/
function resolveSchemaReference(schemas, text, label) {
	const reference = parseSchemaReference(text, label);
	const matches = schemas.filter((candidate) => candidate.name === reference.name);
	if (matches.length === 0) throw new Error(`${label} refers to unknown schema "${reference.name}"`);
	if (reference.version !== void 0) {
		const exact = matches.find((candidate) => candidate.version === reference.version);
		if (!exact) {
			const available = matches.map((candidate) => candidate.version).join(", ");
			throw new Error(`${label} refers to unknown version "${reference.version}" of schema "${reference.name}" (defined: ${available})`);
		}
		return exact.schema;
	}
	if (matches.length > 1) {
		const available = matches.map((candidate) => candidate.version).join(", ");
		throw new Error(`${label} refers to schema "${reference.name}", which has several versions (${available}); pin one as "${reference.name}@${matches[0]?.version}"`);
	}
	return matches[0].schema;
}
function readDraft(hat, blocks, opcodes, targetName) {
	const name = readLiteralInput(hat, blocks, "NAME").trim();
	if (!SCHEMA_NAME_PATTERN.test(name)) throw new Error("schema name must be 1-128 letters, digits, \".\", \"_\" or \"-\"");
	const version = readLiteralInput(hat, blocks, "VERSION").trim();
	if (!SCHEMA_VERSION_PATTERN.test(version)) throw new Error(`schema version "${version}" must be a complete SemVer value such as 1.0.0`);
	const draft = {
		name,
		version,
		properties: [],
		targetName,
		blockId: hat.id
	};
	const declared = /* @__PURE__ */ new Set();
	for (const block of stackBelow(hat, blocks)) if (block.opcode === opcodes.property) draft.properties.push(readProperty(block, blocks, declared));
	else if (block.opcode === opcodes.propertySchema || block.opcode === opcodes.propertyArraySchema) draft.properties.push(readReferenceProperty(block, blocks, declared, block.opcode === opcodes.propertyArraySchema));
	else if (block.opcode === opcodes.propertyFunction) draft.properties.push(readFunctionProperty(block, blocks, declared));
	else if (block.opcode === opcodes.constraint) applyConstraint(block, blocks, draft);
	else if (block.opcode === opcodes.allowedValues) applyAllowedValues(block, blocks, draft);
	else if (block.opcode === opcodes.additionalProperties) {
		if (draft.additionalProperties !== void 0) throw new Error("\"allow undeclared properties\" is used more than once in this schema");
		draft.additionalProperties = readMenuField(block, "ALLOW") === "yes";
	} else throw new Error(`${block.opcode} cannot be used inside a "define schema" stack`);
	return draft;
}
function readProperty(block, blocks, declared) {
	const name = readPropertyName(block, blocks, declared);
	const typeName = readMenuField(block, "TYPE");
	const build = PROPERTY_TYPES[typeName];
	if (!build) throw new Error(`property "${name}" has unsupported type "${typeName}"`);
	return {
		name,
		required: readPresence(block),
		schema: build()
	};
}
function readReferenceProperty(block, blocks, declared, asArray) {
	const name = readPropertyName(block, blocks, declared);
	const reference = parseSchemaReference(readLiteralInput(block, blocks, "SCHEMA"), `property "${name}" schema`);
	return {
		name,
		required: readPresence(block),
		reference,
		referenceIsArray: asArray
	};
}
function readFunctionProperty(block, blocks, declared) {
	const name = readPropertyName(block, blocks, declared);
	const read = (text, label) => {
		if (text === "any") return { schema: {} };
		const build = Object.hasOwn(PROPERTY_TYPES, text) ? PROPERTY_TYPES[text] : void 0;
		return build ? { schema: build() } : { reference: parseSchemaReference(text, `${label} of function property "${name}"`) };
	};
	const args = readLiteralInput(block, blocks, "ARGS").trim();
	const returns = readLiteralInput(block, blocks, "RETURNS").trim();
	return {
		name,
		required: readPresence(block),
		signature: {
			args: args === "" ? [] : args.split(",").map((text, index) => read(text.trim(), `argument ${index + 1}`)),
			...returns === "" ? {} : { returns: read(returns, "the result") }
		}
	};
}
function readPropertyName(block, blocks, declared) {
	const name = readLiteralInput(block, blocks, "NAME").trim();
	if (name.length === 0) throw new Error("a property needs a name");
	if (declared.has(name)) throw new Error(`property "${name}" is declared more than once`);
	declared.add(name);
	return name;
}
function readPresence(block) {
	return readMenuField(block, "PRESENCE") === "required";
}
function applyConstraint(block, blocks, draft) {
	const keyword = readMenuField(block, "KEYWORD");
	if (!CONSTRAINT_KEYWORDS.has(keyword)) throw new Error(`unsupported limit "${keyword}"`);
	const target = constraintTarget(draft, `limit "${keyword}"`, keyword);
	const raw = readLiteralInput(block, blocks, "VALUE").trim();
	const value = Number(raw);
	if (raw.length === 0 || !Number.isFinite(value)) throw new Error(`limit "${keyword}" needs a number, not "${raw}"`);
	if (target[keyword] !== void 0) throw new Error(`limit "${keyword}" is set more than once on property "${lastProperty(draft).name}"`);
	target[keyword] = value;
}
function applyAllowedValues(block, blocks, draft) {
	const target = constraintTarget(draft, "\"allowed values\"", "enum");
	const property = lastProperty(draft);
	if (target.enum !== void 0) throw new Error(`"allowed values" is set more than once on property "${property.name}"`);
	const values = parseAllowedValues(readLiteralInput(block, blocks, "VALUES"), property.name);
	const type = target.type;
	if (type !== void 0) {
		for (const value of values) if (validateAgainstSchema(value, { type }).length > 0) throw new Error(`allowed value ${JSON.stringify(value)} does not match the declared type of property "${property.name}"`);
	}
	target.enum = values;
}
/**
* Where a limit or an allowed-values list belongs. For an array property the item keywords describe
* each item, while `minItems`/`maxItems` describe the array.
*/
function constraintTarget(draft, label, keyword) {
	const property = lastProperty(draft, label);
	if (!property.schema) throw new Error(`${label} cannot be used on property "${property.name}", which ${property.signature ? "holds a function" : "uses another schema"}`);
	if (!(property.schema.type === "array")) {
		if (ARRAY_LEVEL_KEYWORDS.has(keyword)) throw new Error(`${label} can only be used on an array property, not "${property.name}"`);
		return property.schema;
	}
	if (ARRAY_LEVEL_KEYWORDS.has(keyword)) return property.schema;
	const items = property.schema.items;
	if (items === void 0 || typeof items !== "object" || items === null || Array.isArray(items)) throw new Error(`${label} needs property "${property.name}" to declare an item type, such as "array of number"`);
	return items;
}
function lastProperty(draft, label = "this block") {
	const property = draft.properties.at(-1);
	if (!property) throw new Error(`${label} must come after a property block`);
	return property;
}
/** JSON array text, or a comma-separated list of strings. */
function parseAllowedValues(text, propertyName) {
	const trimmed = text.trim();
	if (trimmed.length === 0) throw new Error(`"allowed values" for property "${propertyName}" is empty`);
	if (trimmed.startsWith("[")) {
		let parsed;
		try {
			parsed = JSON.parse(trimmed);
		} catch {
			throw new Error(`"allowed values" for property "${propertyName}" must be valid JSON`);
		}
		if (!Array.isArray(parsed) || parsed.length === 0) throw new Error(`"allowed values" for property "${propertyName}" must be a non-empty JSON array`);
		return parsed;
	}
	const values = trimmed.split(",").map((value) => value.trim()).filter((value) => value.length > 0);
	if (values.length === 0) throw new Error(`"allowed values" for property "${propertyName}" is empty`);
	return values;
}
function lowerDraft(draft, byKey, stack) {
	const key = `${draft.name}@${draft.version}`;
	if (stack.includes(key)) throw new Error(`schema reference cycle: ${[...stack, key].join(" -> ")}`);
	if (stack.length >= 16) throw new Error(`schema references nest deeper than 16 levels`);
	const nextStack = [...stack, key];
	const properties = {};
	const required = [];
	for (const property of draft.properties) {
		if (property.signature) {
			const { args, returns } = property.signature;
			const lower = (type) => "schema" in type ? type.schema : lowerReference({
				...property,
				...type
			}, draft, byKey, nextStack);
			properties[property.name] = {
				type: "object",
				properties: {
					$function: { type: "string" },
					sprite: { type: "string" }
				},
				required: ["$function"],
				[FUNCTION_TYPE_KEYWORD]: {
					args: args.map(lower),
					...returns ? { returns: lower(returns) } : {}
				}
			};
		} else properties[property.name] = property.reference ? lowerReference(property, draft, byKey, nextStack) : property.schema;
		if (property.required) required.push(property.name);
	}
	return {
		type: "object",
		properties,
		...required.length > 0 ? { required } : {},
		...draft.additionalProperties === void 0 ? {} : { additionalProperties: draft.additionalProperties }
	};
}
function lowerReference(property, draft, byKey, stack) {
	const reference = property.reference;
	const lowered = lowerDraft(findDraft(byKey, reference, `property "${property.name}" of schema ${draft.name}`), byKey, stack);
	return property.referenceIsArray ? {
		type: "array",
		items: lowered
	} : lowered;
}
function findDraft(byKey, reference, label) {
	if (reference.version !== void 0) {
		const exact = byKey.get(`${reference.name}@${reference.version}`);
		if (!exact) throw new Error(`${label} refers to unknown schema "${reference.name}@${reference.version}"`);
		return exact;
	}
	const matches = [...byKey.values()].filter((candidate) => candidate.name === reference.name);
	if (matches.length === 0) throw new Error(`${label} refers to unknown schema "${reference.name}"`);
	if (matches.length > 1) {
		const available = matches.map((candidate) => candidate.version).join(", ");
		throw new Error(`${label} refers to schema "${reference.name}", which has several versions (${available}); pin one as "${reference.name}@${matches[0]?.version}"`);
	}
	return matches[0];
}
function compare(left, right) {
	return left < right ? -1 : left > right ? 1 : 0;
}
function messageOf$2(error) {
	return error instanceof Error ? error.message : String(error);
}
//#endregion
//#region src/definition-catalog.ts
/**
* Keeps what the `define function` and `define schema` hats of the project say, so that a call does not
* read every block again.
*
* What is kept is used only while the project is known to be unchanged. Before each use, the sprites are
* compared with the ones that were read: which they are, their order and names, their block tables, and the
* version of each table. The VM replaces `blocks._cache.scripts` with a new object at every change of a
* block (`Blocks.resetCache`), at once, and also where it reports no change; that object is the version.
* The comparison takes time for each sprite and clone, and none for blocks.
*
* `PROJECT_CHANGED` alone is not enough: the VM adds a duplicated sprite, and the sprites of a project
* being loaded, without it. It is still followed, because the VM reports a changed field before it resets
* its cache, and for tools that write a block themselves and then only report it.
*
* Where block tables have no version, nothing is kept.
*/
var CHANGE_EVENTS = [
	"PROJECT_CHANGED",
	"PROJECT_LOADED",
	"RUNTIME_DISPOSED"
];
var DefinitionCatalog = class {
	constructor(runtime, hatOpcodes, schemaOpcodes) {
		this.runtime = runtime;
		this.hatOpcodes = hatOpcodes;
		this.schemaOpcodes = schemaOpcodes;
		this.kept = null;
		this.forget = () => {
			this.kept = null;
		};
		for (const event of CHANGE_EVENTS) if (runtime.prependListener) runtime.prependListener(event, this.forget);
		else runtime.on(event, this.forget);
	}
	/** The definitions of the project as it is now. */
	current() {
		if (this.kept && isUnchanged(this.kept.from, this.runtime.targets)) return this.kept.definitions;
		const from = readTargets(this.runtime.targets);
		const definitions = this.read();
		this.kept = from && {
			definitions,
			from
		};
		return definitions;
	}
	release() {
		for (const event of CHANGE_EVENTS) this.runtime.off?.(event, this.forget);
		this.forget();
	}
	read() {
		const { targets } = this.runtime;
		const schemas = this.schemaOpcodes ? scanSchemaDefinitions(targets, this.schemaOpcodes) : {
			schemas: [],
			errors: []
		};
		const functions = scanFunctionDefinitions(targets, this.hatOpcodes, this.schemaOpcodes ? { resolveSchema: (reference, label) => resolveSchemaReference(schemas.schemas, reference, label) } : {});
		const byName = /* @__PURE__ */ new Map();
		const byId = /* @__PURE__ */ new Map();
		for (const definition of functions.functions) {
			if (definition.id !== void 0 && !byId.has(definition.id)) byId.set(definition.id, definition);
			const named = byName.get(definition.name);
			if (named) named.push(definition);
			else byName.set(definition.name, [definition]);
		}
		return {
			functions,
			schemas,
			byName,
			byId
		};
	}
};
/** What to compare later, or null when a block table has no version. Clones share the blocks of their sprite. */
function readTargets(targets) {
	const read = [];
	for (const target of targets) {
		if (target.isOriginal === false) continue;
		const version = target.blocks._cache?.scripts;
		if (!version) return null;
		read.push({
			target,
			name: target.getName?.(),
			blocks: target.blocks._blocks,
			version
		});
	}
	return read;
}
function isUnchanged(read, targets) {
	let index = 0;
	for (const target of targets) {
		if (target.isOriginal === false) continue;
		const before = read[index++];
		if (before?.target !== target || before.version !== target.blocks._cache?.scripts || before.blocks !== target.blocks._blocks || before.name !== target.getName?.()) return false;
	}
	return index === read.length;
}
//#endregion
//#region src/composition.ts
/**
* Composition API: named functions without TurboWarp block definitions.
*
* A consumer extension owns its `define function` hat (and its opcode) and forwards the hat
* predicate and the argument/return blocks here. Importing this module does not register a
* TurboWarp extension and does not touch the `Scratch` global.
*/
function createNamedFunctions(options) {
	return new NamedFunctionsImpl(options);
}
var NamedFunctionsImpl = class {
	constructor(options) {
		this.options = options;
		this.promises = /* @__PURE__ */ new Map();
		this.waiting = [];
		this.inFlight = 0;
		this.nextPromiseId = 1;
		this.forgetPromises = () => this.promises.clear();
		this.maxInFlight = Math.max(1, options.maxInFlight ?? 8);
		this.maxRetained = Math.max(1, options.maxRetainedPromises ?? 256);
		const hatOpcodes = [options.functionHatOpcode, ...options.functionHatWithArgumentsOpcode ? [options.functionHatWithArgumentsOpcode] : []];
		this.catalog = new DefinitionCatalog(options.runtime, hatOpcodes, options.schemaBlockOpcodes);
		const dispatcherOptions = {
			...options.compileFunctions === void 0 ? {} : { compileFunctions: options.compileFunctions },
			...options.timeoutMs === void 0 ? {} : { timeoutMs: options.timeoutMs },
			...options.setTimer ? { setTimer: options.setTimer } : {},
			...options.clearTimer ? { clearTimer: options.clearTimer } : {}
		};
		this.dispatcher = new FunctionDispatcher(options.runtime, dispatcherOptions);
		options.runtime.on("PROJECT_STOP_ALL", this.forgetPromises);
	}
	scan() {
		const { functions, errors } = this.catalog.current().functions;
		return {
			functions: functions.map(copyDefinition),
			errors: [...errors]
		};
	}
	schemas() {
		const { schemas, errors } = this.catalog.current().schemas;
		return {
			schemas: schemas.map((entry) => ({
				...entry,
				schema: structuredClone(entry.schema)
			})),
			errors: [...errors]
		};
	}
	tools() {
		const { functions, schemas } = this.catalog.current();
		const errors = [...schemas.errors, ...functions.errors];
		if (errors.length > 0) throw new Error(`Invalid function definitions: ${errors.join("; ")}`);
		return toFunctionTools(functions.functions.map(copyDefinition));
	}
	isDefined(name, caller) {
		try {
			return this.find(name, caller) !== void 0;
		} catch {
			return false;
		}
	}
	resolve(callee, caller) {
		const resolved = this.find(callee, caller);
		return resolved && {
			...resolved,
			definition: copyDefinition(resolved.definition)
		};
	}
	reference(name, caller) {
		const functions = this.named(name);
		const resolved = resolveCallee(functions, name, caller);
		if (!resolved) throw new Error(unknownFunctionMessage(functions, name, caller));
		return toFunctionRef(resolved.definition);
	}
	anonymousReference(blockId, target, captured) {
		const block = target.blocks._blocks[blockId];
		if (!block || block.opcode !== this.options.anonymousFunctionOpcode) throw new Error("This block is not an anonymous function.");
		return {
			...toFunctionRef(readAnonymousFunction(target, block)),
			...captured ? { with: captured } : {}
		};
	}
	visible(caller) {
		const functions = visibleFunctions(this.catalog.current().functions.functions, caller).map(copyDefinition);
		return [...functions.filter((definition) => definition.scope === "sprite"), ...functions.filter((definition) => definition.scope === "global")];
	}
	get runsSynchronously() {
		return this.dispatcher.runsSynchronously;
	}
	call(callee, args, options = {}) {
		return outcomeToPromise(this.callNow(callee, args, options));
	}
	callNow(given, givenArgs, options = {}) {
		return this.invoke(given, givenArgs, options, false);
	}
	/** `background` is for a script that goes on without the result. */
	invoke(given, givenArgs, options, background) {
		if (options.signal?.aborted) return rejected("The call was stopped before it began.", "CANCELLED");
		const ref = readFunctionRef(given);
		const callee = ref ?? given;
		const caller = options.caller ? options.caller.target : options.target;
		let resolved;
		try {
			resolved = this.find(callee, caller);
		} catch (error) {
			return rejected(messageOf$1(error), "NOT_FOUND");
		}
		if (!resolved) {
			const named = this.named(callee);
			return rejected(unknownFunctionMessage(named, callee, caller), unknownFunctionProblem(named, callee, caller));
		}
		const { definition, runAs } = resolved;
		const { name } = definition;
		if (options.exportedOnly && definition.exportAs !== "tool") return rejected(`Function ${name} is not exported as a tool.`, "OUT_OF_SCOPE");
		const args = namedArguments(givenArgs, definition);
		const checkFunctions = (value, schema) => hasFunctionType(schema) ? checkFunctionValues(value, schema, (ref) => this.find(ref, runAs)?.definition ?? unknownFunctionMessage(this.named(ref), ref, runAs)) : [];
		const errors = validateAgainstSchema(args, definition.parameters);
		if (errors.length === 0) errors.push(...checkFunctions(args, definition.parameters));
		if (errors.length > 0) return rejected(`Invalid arguments for ${name}: ${errors.join("; ")}`, "INVALID_ARGUMENTS");
		const { anonymous } = definition;
		if (anonymous && anonymous.firstBlockId === null) return {
			state: "fulfilled",
			value: null
		};
		return this.dispatcher.invokeNow({
			name,
			anonymous: anonymous !== void 0,
			args,
			captured: ref?.with,
			caller: options.caller,
			returnSchema: definition.returns,
			checkReturn: (value) => checkFunctions(value, definition.returns ?? {}),
			script: {
				target: runAs,
				blockId: anonymous?.firstBlockId ?? definition.blockId
			},
			runMode: definition.runMode,
			onThread: options.onThread,
			owner: caller,
			signal: options.signal,
			background
		});
	}
	start(callee, args, options = {}) {
		const call = () => outcomeToPromise(this.invoke(callee, args, options, true));
		return this.adopt(this.dispatcher.runsFunction(options.caller) ? Promise.resolve().then(call) : this.acquireSlot().then(() => call().finally(() => this.releaseSlot())));
	}
	adopt(promise) {
		const id = `p_${this.nextPromiseId++}`;
		const entry = {
			promise,
			settled: false
		};
		promise.then(() => entry.settled = true, () => entry.settled = true);
		this.promises.set(id, entry);
		this.evictSettled();
		return { $promise: id };
	}
	await(ref) {
		const entry = this.lookup(ref);
		return entry ? entry.promise : Promise.reject(/* @__PURE__ */ new Error("Unknown or expired promise reference."));
	}
	async awaitAll(refs) {
		if (!Array.isArray(refs)) throw new Error("await all needs a JSON array of promise references.");
		return (await Promise.allSettled(refs.map((ref) => this.await(ref)))).map((result) => result.status === "fulfilled" ? result.value : { $error: messageOf$1(result.reason) });
	}
	isSettled(ref) {
		return this.lookup(ref)?.settled ?? false;
	}
	matchHat(name, thread) {
		return this.dispatcher.matchHat(name, thread);
	}
	argumentsFor(thread) {
		return this.dispatcher.argumentsFor(thread);
	}
	capturedFor(thread) {
		return this.dispatcher.capturedFor(thread);
	}
	returnFrom(thread, value) {
		this.dispatcher.returnFrom(thread, value);
	}
	callerOf(thread) {
		return this.dispatcher.callerOf(thread);
	}
	failFrom(thread, error) {
		return this.dispatcher.failFrom(thread, error);
	}
	wake(thread) {
		this.dispatcher.wake(thread);
	}
	cancelAll(reason) {
		this.dispatcher.cancelAll(reason);
	}
	release() {
		this.dispatcher.release();
		this.catalog.release();
		this.options.runtime.off?.("PROJECT_STOP_ALL", this.forgetPromises);
		this.promises.clear();
	}
	/** The function with or without a name that `caller` can call. Throws for a broken one without a name. */
	find(callee, caller) {
		const ref = readFunctionRef(callee);
		const id = ref && anonymousFunctionId(ref.$function);
		if (!ref || id === null) return resolveCallee(this.named(callee), callee, caller);
		const { anonymousFunctionOpcode: opcode, runtime } = this.options;
		return opcode === void 0 ? void 0 : resolveAnonymousFunction(runtime.targets, opcode, id, ref.sprite, caller);
	}
	/** Every function of the name that is called, whichever sprites can call it. */
	named(callee) {
		const { byId, byName } = this.catalog.current();
		const name = calleeName(callee);
		const key = readFunctionKey(name);
		const found = key && byId.get(key.id);
		return key ? found ? [found] : [] : byName.get(name) ?? [];
	}
	lookup(ref) {
		const id = typeof ref === "object" && ref !== null && typeof ref.$promise === "string" ? ref.$promise : void 0;
		return id ? this.promises.get(id) : void 0;
	}
	acquireSlot() {
		if (this.inFlight < this.maxInFlight) {
			this.inFlight += 1;
			return Promise.resolve();
		}
		return new Promise((resolve) => this.waiting.push(() => {
			this.inFlight += 1;
			resolve();
		}));
	}
	releaseSlot() {
		this.inFlight -= 1;
		this.waiting.shift()?.();
	}
	evictSettled() {
		if (this.promises.size <= this.maxRetained) return;
		for (const [id, entry] of this.promises) {
			if (this.promises.size <= this.maxRetained) break;
			if (entry.settled) this.promises.delete(id);
		}
	}
};
/** The sprite stays the one of the VM; the schemas are the caller's to change. */
function copyDefinition(definition) {
	return {
		...definition,
		parameters: structuredClone(definition.parameters),
		...definition.returns ? { returns: structuredClone(definition.returns) } : {}
	};
}
function calleeName(callee) {
	return readFunctionRef(callee)?.$function ?? String(callee).trim();
}
function resolveCallee(functions, callee, caller) {
	const ref = readFunctionRef(callee);
	return ref ? resolveFunctionRef(functions, ref, caller) : resolveFunction(functions, String(callee).trim(), caller);
}
/** Names the sprite that owns a function the caller cannot see, so the fix is obvious. */
function unknownFunctionMessage(functions, callee, caller) {
	const ref = readFunctionRef(callee);
	if (ref && anonymousFunctionId(ref.$function) !== null) return "The anonymous function is gone. Run the block that makes it again: it was deleted, or its sprite was renamed, or the value is from an older version of this extension.";
	const key = readFunctionKey(calleeName(callee));
	const name = key?.name ?? calleeName(callee);
	const named = functions.filter((definition) => key ? definition.id === key.id : definition.name === name);
	if (!key && named.length > 1 && named.every(({ id, scope }) => id !== void 0 && scope === "global")) return `Several sprites define a function ${name}. Choose one from the menu of a block.`;
	const elsewhere = (ref?.sprite === void 0 ? void 0 : named.find(({ targetName }) => targetName === ref.sprite)) ?? named[0];
	if (elsewhere && ref && caller && ref.sprite !== elsewhere.targetName && sameSprite(elsewhere.target, caller)) return `Function ${name} belongs to ${elsewhere.targetName}; a function value for it is ${JSON.stringify(toFunctionRef(elsewhere))}.`;
	if (!elsewhere) return `Unknown function: ${name}`;
	return caller ? `Function ${name} belongs to ${elsewhere.targetName}; make it for all sprites to call it from here.` : `Function ${name} belongs to ${elsewhere.targetName}; only functions for all sprites can be called from outside.`;
}
/** What `unknownFunctionMessage` says, as a code. */
function unknownFunctionProblem(functions, callee, caller) {
	const ref = readFunctionRef(callee);
	const meant = ref?.sprite === void 0 ? functions : functions.filter(({ targetName }) => targetName === ref.sprite);
	if (meant.some(({ scope }) => scope === "global")) return "AMBIGUOUS_NAME";
	return meant.some(({ target }) => !caller || !sameSprite(target, caller)) ? "OUT_OF_SCOPE" : "NOT_FOUND";
}
function rejected(message, code) {
	return {
		state: "rejected",
		error: new CallFailure(code, message)
	};
}
function messageOf$1(error) {
	return error instanceof Error ? error.message : String(error);
}
//#endregion
//#region src/block-notes-port.ts
/**
* Where an editor finds, on the VM's runtime, what is wrong with the blocks of any sprite, to list it for the
* whole project. This extension draws its own icons on the blocks, so a reader does not mark them again.
*/
var BLOCK_NOTES_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/block-notes/v1");
/** Offers the port on the runtime; the returned function withdraws it. */
function offerBlockNotes(runtime, port) {
	const holder = runtime;
	holder[BLOCK_NOTES_PORT] = port;
	return () => {
		if (holder[BLOCK_NOTES_PORT] === port) delete holder[BLOCK_NOTES_PORT];
	};
}
var BRANCH_INPUTS = /* @__PURE__ */ new Set([ANONYMOUS_BODY, `${ANONYMOUS_BODY}2`]);
var isBranchInput = (name) => BRANCH_INPUTS.has(name);
/** `Thread.STATUS_RUNNING` and `Thread.STATUS_PROMISE_WAIT` of the VM. */
var RUNNING$1 = 0;
var PROMISE_WAIT$1 = 1;
/**
* Gives the VM what makes it wait, and then run the script with the number that `branch` resolves to.
*
* Compiled code takes the promise of the number. The interpreter does not: it would go on after the first
* block of the script, as it takes the promise for that of a command. So it gets a thenable that starts the
* script itself, and tells the VM only when there is none, which then goes on after the block.
*/
function waitForBranch(util, branch) {
	const { thread, sequencer } = util;
	if (!thread || thread.isCompiled || !sequencer) return branch;
	const running = thread.peekStack?.();
	const resume = (number, goOn) => {
		if (thread.status !== PROMISE_WAIT$1) return;
		if (!(running ? thread.target?.blocks._blocks[running] : void 0)?.inputs?.[number === 1 ? "SUBSTACK" : `SUBSTACK${number}`]?.block) {
			goOn(void 0);
			return;
		}
		sequencer.stepToBranch(thread, number, false);
		thread.status = RUNNING$1;
	};
	return { then: (goOn) => branch.then((number) => resume(number, goOn)) };
}
/** What each script has awaited, by the block that did. */
var AwaitedResults = class {
	constructor(isAwait, isAnonymousFunction) {
		this.isAwait = isAwait;
		this.isAnonymousFunction = isAnonymousFunction;
		this.byThread = /* @__PURE__ */ new WeakMap();
	}
	keep(thread, blockId, awaited) {
		const results = this.byThread.get(thread) ?? /* @__PURE__ */ new Map();
		this.byThread.set(thread, results.set(blockId, awaited));
	}
	/**
	* Of the innermost `await` that the running block is inside. Undefined when there is none in its function:
	* a function without a name has that in what it captured.
	*/
	around(thread) {
		const blocks = thread?.target?.blocks._blocks;
		let id = thread?.peekStack?.();
		while (blocks && id) {
			const parentId = blocks[id]?.parent;
			const parent = parentId ? blocks[parentId] : void 0;
			if (!parent) return void 0;
			const inBranch = Object.entries(parent.inputs ?? {}).some(([name, input]) => isBranchInput(name) && input.block === id);
			if (inBranch && this.isAnonymousFunction(parent.opcode)) return void 0;
			if (inBranch && this.isAwait(parent.opcode)) return this.byThread.get(thread)?.get(parent.id);
			id = parent.id;
		}
	}
};
//#endregion
//#region src/block-warnings.ts
/** Keeps the warnings of this extension apart from those of others on the same block. */
var WARNING_ID = "kubohiroyanamedfunctions";
var DELAY_MS = 100;
/** The colours of an open warning. Both are set, as a dark theme makes the text of the editor light. */
var BACKGROUND = "#fff7d6";
var TEXT = "#1f2430";
var LINE_HEIGHT_EM = 1.4;
/** `read` gives the texts for the sprite that is edited, by block id. */
function showBlockWarnings(blockly, read) {
	const workspace = () => blockly?.getMainWorkspace?.();
	/** The blocks themselves: the editor makes new ones when it shows another sprite. */
	let shown = /* @__PURE__ */ new Map();
	let listening = null;
	let timer = null;
	const schedule = () => {
		if (timer !== null) clearTimeout(timer);
		timer = setTimeout(() => {
			timer = null;
			refresh();
		}, DELAY_MS);
	};
	const refresh = () => {
		const main = workspace();
		if (!main) return;
		if (main !== listening) {
			listening?.removeChangeListener?.(schedule);
			main.addChangeListener?.(schedule);
			listening = main;
		}
		if (main.isDragging?.()) return schedule();
		const next = /* @__PURE__ */ new Map();
		for (const [id, text] of read()) {
			const block = main.getBlockById(id);
			if (block?.setWarningText) next.set(block, text);
		}
		for (const block of shown.keys()) if (!next.has(block)) setText(block, null);
		for (const [block, text] of next) if (shown.get(block) !== text) setText(block, text);
		shown = next;
	};
	schedule();
	return {
		schedule,
		dispose() {
			if (timer !== null) clearTimeout(timer);
			listening?.removeChangeListener?.(schedule);
			for (const block of shown.keys()) setText(block, null);
			shown.clear();
		}
	};
}
function setText(block, text) {
	block.bumpNeighbours_ = () => void 0;
	try {
		const before = block.warning;
		block.setWarningText(text, WARNING_ID);
		if (block.warning && block.warning !== before) {
			openWithoutRunning(block.warning);
			makeReadable(block.warning);
		}
	} catch {} finally {
		delete block.bumpNeighbours_;
	}
}
/** A click on the icon is also a click on the block, which would run the script. */
function openWithoutRunning(icon) {
	const group = icon.iconGroup_;
	if (!group) return;
	for (const event of [
		"mousedown",
		"pointerdown",
		"touchstart"
	]) group.addEventListener(event, (given) => given.stopPropagation());
	group.addEventListener("click", () => icon.setVisible(!icon.isVisible()));
}
/** The editor gives the bubble the colour of its block, which can be close to that of the text. It calls this when it opens one. */
function makeReadable(icon) {
	icon.updateColour = () => {
		const bubble = icon.bubble_;
		if (!bubble) return;
		bubble.setColour?.(BACKGROUND);
		const text = bubble.content_;
		if (!text?.style) return;
		text.style.fill = TEXT;
		const before = text.getBBox().height;
		for (const line of [...text.children].slice(1)) line.setAttribute("dy", `${LINE_HEIGHT_EM}em`);
		const size = bubble.getBubbleSize?.();
		if (size) bubble.setBubbleSize?.(size.width, size.height + text.getBBox().height - before);
	};
}
//#endregion
//#region src/closures.ts
/**
* What a function without a name keeps from the script around it.
*
* An anonymous function runs as a script of its own, later and maybe in another sprite. So its value
* carries a copy of what its blocks read from outside: the arguments of the functions around it,
* `current item`, and what an `await` around it gave. No block can change those, so a copy cannot be told from the original. With Named Values,
* it also has the variables of the scopes around it, as they were when the block ran; see `closures-port.ts`.
* The value is still JSON text, and nothing has to be freed.
*
* The script that runs the block is the one written around it, so its arguments, and what it captured
* itself, are what the blocks inside mean by those names.
*/
/** What the blocks inside an anonymous function read from outside it, at any depth. */
function freeReads(block, blocks, opcodes) {
	const names = /* @__PURE__ */ new Set();
	let any = false;
	let item = false;
	let awaited = false;
	const visit = (id, bound, inLoop, inAwait) => {
		for (let at = id ? blocks[id] : void 0; at; at = at.next ? blocks[at.next] : void 0) {
			const { opcode } = at;
			if (opcode === opcodes.argumentPath || opcode === opcodes.argumentNamed) {
				const name = opcode === opcodes.argumentNamed ? shownName(at) : literalName(at, blocks);
				if (name === void 0) any = true;
				else if (name !== "" && !bound.has(name)) names.add(name);
			} else if (!inLoop && opcodes.currentItem.has(opcode)) item = true;
			else if (!inAwait && opcodes.awaited.has(opcode)) awaited = true;
			const inner = opcode === opcodes.anonymousFunction ? /* @__PURE__ */ new Set([...bound, ...parametersOf(at, blocks)]) : bound;
			for (const [name, input] of Object.entries(at.inputs ?? {})) {
				const body = name === ANONYMOUS_BODY;
				visit(input.block, body ? inner : bound, inLoop || body && opcodes.forEachItem.has(opcode), inAwait || isBranchInput(name) && opcode === opcodes.awaitBranches);
			}
		}
	};
	visit(block.inputs?.[ANONYMOUS_BODY]?.block, new Set(parametersOf(block, blocks)), false, false);
	return {
		names,
		any,
		item,
		awaited
	};
}
/** Picks what is read out of what is there. Undefined when that is nothing. */
function capture({ names, any, item, awaited }, around) {
	const outer = asRecord(around.captured?.args);
	const own = asRecord(around.args);
	const args = [...any ? /* @__PURE__ */ new Set([
		...names,
		...Object.keys(outer),
		...Object.keys(own)
	]) : names].flatMap((name) => {
		const holder = Object.hasOwn(own, name) ? own : outer;
		const value = Object.hasOwn(holder, name) ? holder[name] : void 0;
		return value === void 0 ? [] : [[name, readFunctionRef(value) ?? value]];
	});
	const loop = item ? around.item ?? around.captured?.item : void 0;
	const settled = awaited ? around.awaited ?? around.captured?.awaited : void 0;
	if (args.length === 0 && !loop && !settled) return void 0;
	return {
		...args.length > 0 ? { args: Object.fromEntries(args) } : {},
		...loop ? { item: [loop[0] ?? null, loop[1]] } : {},
		...settled ? { awaited: "error" in settled ? settled : { value: readFunctionRef(settled.value) ?? settled.value ?? null } } : {}
	};
}
/** Reads an argument of the function, or one it captured. Its own ones hide the others. */
function readVisibleArgument(args, captured, path) {
	const name = path.trim().split(".")[0];
	const outer = asRecord(captured?.args);
	return readArgumentPath(Object.hasOwn(outer, name) && !Object.hasOwn(asRecord(args), name) ? outer : args, path);
}
/** The argument that a `function argument` block names; undefined when another block chooses it. */
function literalName(block, blocks) {
	try {
		return readLiteralInput(block, blocks, "PATH").trim().split(".")[0];
	} catch {
		return;
	}
}
/** The argument that a block of its own stands for. */
function shownName(block) {
	const name = block.mutation?.blockInfo?.argumentName;
	return typeof name === "string" ? name : "";
}
/** No arguments while they cannot be read, such as during an edit. */
function parametersOf(block, blocks) {
	try {
		return anonymousParameters(block, blocks);
	} catch {
		return [];
	}
}
function asRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
}
//#endregion
//#region src/closure-issues.ts
/**
* Two things that look as if an anonymous function could do them, found by reading its blocks.
*
* - It cannot read the arguments of a custom block around it: it runs as a script of its own, where Scratch
*   reports 0 for them. This is always a mistake.
* - It cannot keep a value of its own that it changes, such as a counter. No block changes an argument, so
*   what is written instead is a variable named like one. That changes the variable, which every call
*   shares, and may be meant. A variable with any other name cannot be told from ordinary use.
*/
/** Names that report something else outside a custom block, by the VM, in lower case. */
var OTHER_REPORTS = /* @__PURE__ */ new Set([
	"last key pressed",
	"is compiled?",
	"is turbowarp?"
]);
/** `argumentsOf` gives the arguments that a hat defines. */
function closureIssues(blocks, anonymousFunctionOpcode, argumentsOf) {
	const issues = [];
	/** `names` are the arguments of the functions around these blocks; `inside` is whether one has no name. */
	const visit = (id, names, inside) => {
		for (let block = id ? blocks[id] : void 0; block; block = block.next ? blocks[block.next] : void 0) {
			const { opcode } = block;
			if (inside && (opcode === "argument_reporter_string_number" || opcode === "argument_reporter_boolean")) {
				const name = fieldOf(block, "VALUE");
				if (!OTHER_REPORTS.has(name.toLowerCase())) issues.push({
					kind: "custom-block-argument",
					blockId: block.id,
					name
				});
			} else if (inside && (opcode === "data_setvariableto" || opcode === "data_changevariableby")) {
				const name = fieldOf(block, "VARIABLE");
				if (names.has(name)) issues.push({
					kind: "assigned-argument",
					blockId: block.id,
					name
				});
			}
			const anonymous = opcode === anonymousFunctionOpcode;
			const inner = anonymous ? /* @__PURE__ */ new Set([...names, ...parametersOf(block, blocks)]) : names;
			for (const [name, input] of Object.entries(block.inputs ?? {})) {
				const body = anonymous && name === "SUBSTACK";
				visit(input.block, body ? inner : names, inside || body);
			}
		}
	};
	for (const block of Object.values(blocks)) if (block.topLevel) visit(block.id, new Set(argumentsOf(block)), false);
	return issues;
}
var fieldOf = (block, name) => String(block.fields?.[name]?.value ?? "");
/** Only one of the two is always a mistake. */
var isClosureError = ({ kind }) => kind === "custom-block-argument";
/** Lines, as the bubble of a block does not wrap its text. */
function closureIssueMessage({ kind, name }, japanese) {
	if (kind === "custom-block-argument") return japanese ? `無名関数の中では、ブロック定義の引数「${name}」を読めません。\n値は0になります。先に変数へ入れるか、「関数を定義する」の引数を使ってください。` : `An anonymous function cannot read "${name}", an argument of a custom block.\nIt is 0 here. Keep it in a variable first, or use an argument of "define function".`;
	return japanese ? `変数「${name}」を変えても、引数「${name}」は変わりません。\n変数はすべての呼び出しで共有され、関数ごとの状態にはなりません。` : `This changes the variable "${name}", not the argument "${name}".\nEvery call shares the variable; a function has no state of its own.`;
}
/** The message for the bubble, whose icon looks the same for both. */
function closureIssueText(issue, japanese) {
	const level = isClosureError(issue) ? japanese ? "エラー" : "Error" : japanese ? "警告" : "Warning";
	const message = closureIssueMessage(issue, japanese);
	return `${level}: ${message.charAt(0).toLowerCase()}${message.slice(1)}`;
}
//#endregion
//#region src/closures-port.ts
/**
* How the variables of the `scope` blocks of Named Values (`kubohiroya/turbowarp-named-values`) get into anonymous
* functions. Named Values knows which variables a block means, and this extension keeps them in the value of the
* function. Each offers one half on the VM's runtime. Without the other half, a function has none of them.
*/
var CLOSURES_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/closures/v1");
/** Offered by Named Values. */
var SCOPES_PORT = Symbol.for("@kubohiroya/turbowarp-named-values/scopes/v1");
/** Offers the port on the runtime; the returned function withdraws it. */
function offerClosures(runtime, port) {
	const holder = runtime;
	holder[CLOSURES_PORT] = port;
	return () => {
		if (holder[CLOSURES_PORT] === port) delete holder[CLOSURES_PORT];
	};
}
/** Looked up at each use, as the other extension can be loaded later. The values are ready to be written as JSON. */
function captureScopes(runtime, blockId, thread) {
	const values = runtime[SCOPES_PORT]?.capture(blockId, thread);
	return values && mapValues(values, toJsonValue);
}
var readScopes = (kept) => kept && mapValues(kept, (value) => readFunctionRef(value) ? JSON.stringify(value) : value);
/** JSON has no NaN, Infinity or -0, but as text they mean the same to every block. A function is not kept as text; see `capture`. */
function toJsonValue(value) {
	if (typeof value === "number") return Object.is(value, -0) ? "-0" : Number.isFinite(value) ? value : String(value);
	return readFunctionRef(value) ?? value;
}
var mapValues = (values, change) => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, change(value)]));
//#endregion
//#region src/extension.ts
var blockDefinitions = block_definitions_default.blocks;
var menuDefinitions = block_definitions_default.menus;
var DEFINE_FUNCTION_OPCODE = `${extensionConfig.id}_defineFunction`;
var DEFINE_SCHEMA_OPCODE = `${extensionConfig.id}_defineSchema`;
/** Opcode of the call blocks with one input per argument. */
var CALL_WITH_INPUTS_OPCODE = `${extensionConfig.id}_callFunctionWithInputs`;
/** Opcode of the blocks that start a function, with one input per argument. */
var START_WITH_INPUTS_OPCODE = `${extensionConfig.id}_startFunctionWithInputs`;
/** Opcode of the hat that shows the arguments of its function as blocks. */
var DEFINE_WITH_ARGUMENTS_OPCODE = `${extensionConfig.id}_defineFunctionWithArguments`;
/** Opcode of the blocks that stand for one argument, in that hat and in the script under it. */
var NAMED_ARGUMENT_OPCODE = `${extensionConfig.id}_namedArgument`;
/** Opcode of the block that reports a function as a value. */
var FUNCTION_REFERENCE_OPCODE = `${extensionConfig.id}_functionReference`;
/** Opcode of the block that holds a function without a name and reports it as a value. */
var ANONYMOUS_FUNCTION_OPCODE = `${extensionConfig.id}_anonymousFunction`;
/** Opcode of the block that waits for a call and runs one of its two scripts. */
var AWAIT_BRANCHES_OPCODE = `${extensionConfig.id}_awaitBranches`;
/** Every hat that defines a function. */
var FUNCTION_HAT_OPCODES = [DEFINE_FUNCTION_OPCODE, DEFINE_WITH_ARGUMENTS_OPCODE];
var callBlockDefinition = blockDefinitions.find(({ opcode }) => opcode === "callFunctionWithInputs");
var startBlockDefinition = blockDefinitions.find(({ opcode }) => opcode === "startFunctionWithInputs");
/** What the hat in the palette defines. */
var NO_ARGUMENTS = JSON.stringify({
	type: "object",
	properties: {},
	required: [],
	additionalProperties: false
});
var NEW_DEFINITION = {
	name: "my_function",
	scope: "global",
	description: "",
	schema: JSON.stringify({
		type: "object",
		properties: {
			a: { type: "number" },
			b: { type: "number" }
		},
		required: ["a", "b"],
		additionalProperties: false
	}),
	returns: "",
	exportAs: "none",
	runMode: "instant"
};
/** The blocks that call a function for items; without an operation, their METHOD names it. */
var ITEM_CALLS = {
	mapList: { operation: "map" },
	filterList: { operation: "filter" },
	reduceList: { operation: "reduce" },
	arrayWithFunction: {},
	arrayTest: { test: true },
	arrayReduce: {},
	arrayForEach: { operation: "forEach" }
};
/** Blocks that change the stack of their script, which only the interpreter has. */
var INTERPRETED_OPCODES = /* @__PURE__ */ new Set([
	"breakLoop",
	"continueLoop",
	"tryCatch"
]);
/** `Thread.STATUS_*` of the VM. */
var RUNNING = 0;
var PROMISE_WAIT = 1;
/** For a block whose script goes on elsewhere. */
var never = () => new Promise(() => void 0);
var ITEM_OPCODES = new Set(ITEM_BLOCKS);
var PALETTE_REFRESH_DELAY_MS = 100;
var FOLLOW_DELAY_MS = 150;
/** `Scratch.BlockShape.SQUARE`, which hosts other than TurboWarp may lack. */
var SQUARE_BLOCK_SHAPE = 3;
/** Opcodes of the blocks that make up a `define schema` stack. */
var SCHEMA_BLOCK_OPCODES = {
	hat: DEFINE_SCHEMA_OPCODE,
	property: `${extensionConfig.id}_schemaProperty`,
	propertySchema: `${extensionConfig.id}_schemaPropertySchema`,
	propertyArraySchema: `${extensionConfig.id}_schemaPropertyArraySchema`,
	propertyFunction: `${extensionConfig.id}_schemaPropertyFunction`,
	constraint: `${extensionConfig.id}_schemaConstraint`,
	allowedValues: `${extensionConfig.id}_schemaAllowedValues`,
	additionalProperties: `${extensionConfig.id}_schemaAdditionalProperties`
};
var ITEM_LOOP = "namedFunctionsItemLoop";
/** Block surface over the named-functions composition. */
var NamedFunctionsExtension = class {
	/** The page's `Scratch` is read on every use, and is absent where only the functions are used. */
	get scratch() {
		return this.givenScratch ?? (typeof Scratch === "undefined" ? {} : Scratch);
	}
	constructor({ scratch, ...deps }) {
		this.error = { last: "" };
		this.itemLoops = /* @__PURE__ */ new WeakMap();
		this.awaited = new AwaitedResults((opcode) => opcode === this.inProject(AWAIT_BRANCHES_OPCODE), (opcode) => opcode === this.inProject(ANONYMOUS_FUNCTION_OPCODE));
		this.passedOn = /* @__PURE__ */ new WeakMap();
		this.inProject = (opcode) => projectOpcode(opcode, this.scratch);
		this.scopeChecked = /* @__PURE__ */ new WeakSet();
		this.runModeChecked = /* @__PURE__ */ new WeakSet();
		this.upgradeHats = () => {
			upgradeLegacyScopes(this.runtime.targets, this.inProject(DEFINE_FUNCTION_OPCODE), this.scopeChecked);
			upgradeLegacyRunModes(this.runtime.targets, this.inProject(DEFINE_FUNCTION_OPCODE), this.runModeChecked);
			identifyAnonymousFunctions(this.runtime.targets, this.inProject(ANONYMOUS_FUNCTION_OPCODE));
		};
		this.paletteShapes = "";
		this.paletteTimer = null;
		this.schedulePaletteRefresh = () => {
			if (this.paletteTimer !== null) clearTimeout(this.paletteTimer);
			this.paletteTimer = setTimeout(() => {
				this.paletteTimer = null;
				if (this.paletteKey() === this.paletteShapes) return;
				this.runtime.extensionManager?.refreshBlocks?.(extensionConfig.id)?.catch(() => void 0);
			}, PALETTE_REFRESH_DELAY_MS);
		};
		this.disposed = false;
		this.adopted = /* @__PURE__ */ new Set();
		this.showsMore = false;
		this.argumentRenames = new ArgumentRenames();
		this.formsInJapanese = false;
		this.settling = false;
		this.settleFunctions = () => {
			if (this.settling) return;
			this.settling = true;
			queueMicrotask(() => {
				this.settling = false;
				if (!this.disposed) this.functionEditor?.separateCopies();
			});
			this.followFunctions();
		};
		this.followTimer = null;
		this.followFunctions = () => {
			if (this.followTimer !== null) clearTimeout(this.followTimer);
			this.followTimer = setTimeout(() => {
				this.followTimer = null;
				if (!this.disposed && this.functionEditor?.follow() === false) this.followFunctions();
			}, FOLLOW_DELAY_MS);
		};
		this.spriteCount = 0;
		this.settleNow = () => {
			const count = this.runtime.targets.filter(({ isOriginal }) => isOriginal !== false).length;
			if (count === this.spriteCount) return;
			this.spriteCount = count;
			this.functionEditor?.separateCopies();
			this.followFunctions();
		};
		this.refreshWarnings = () => this.warnings?.schedule();
		this.makeEditorHost = () => ({
			opcodes: {
				hat: this.inProject(DEFINE_WITH_ARGUMENTS_OPCODE),
				calls: [this.inProject(CALL_WITH_INPUTS_OPCODE), this.inProject(START_WITH_INPUTS_OPCODE)],
				argument: this.inProject(NAMED_ARGUMENT_OPCODE)
			},
			menus: [...blockDefinitions.flatMap(({ opcode, arguments: given }) => Object.entries(given).flatMap(([field, { menu }]) => menu !== void 0 && menuDefinitions[menu]?.items === "functionMenu" && !menuDefinitions[menu].acceptReporters ? [{
				opcode: this.inProject(`${extensionConfig.id}_${opcode}`),
				field
			}] : [])), ...Object.entries(menuDefinitions).flatMap(([menu, { items, acceptReporters }]) => items === "functionMenu" && acceptReporters ? [{
				opcode: this.inProject(`${extensionConfig.id}_menu_${menu}`),
				field: menu
			}] : [])],
			icon: extensionConfig.blockIconURI,
			texts: () => functionTexts(isJapanese(this.scratch)),
			targets: () => this.runtime.targets,
			editedTarget: () => this.runtime.getEditingTarget?.() ?? void 0,
			functions: (target) => {
				try {
					return target ? this.functions.visible(target) : this.functions.scan().functions;
				} catch {
					return [];
				}
			},
			callInfo: (opcode, shape) => this.toCallBlock(this.withInputs(opcode), shape),
			callWords: (opcode) => this.callWords(this.withInputs(opcode)),
			definitionBlock: (values) => this.definitionBlock(values)
		});
		this.givenScratch = scratch;
		this.runtime = deps.runtime;
		this.editorHost = this.makeEditorHost();
		this.formsInJapanese = isJapanese(this.scratch);
		this.inputEditors = this.registerInputEditors();
		try {
			this.functions = createNamedFunctions({
				...deps,
				functionHatOpcode: this.inProject(DEFINE_FUNCTION_OPCODE),
				functionHatWithArgumentsOpcode: this.inProject(DEFINE_WITH_ARGUMENTS_OPCODE),
				anonymousFunctionOpcode: this.inProject(ANONYMOUS_FUNCTION_OPCODE),
				schemaBlockOpcodes: Object.fromEntries(Object.entries(SCHEMA_BLOCK_OPCODES).map(([role, opcode]) => [role, this.inProject(opcode)]))
			});
		} catch (error) {
			this.inputEditors?.dispose();
			throw error;
		}
		this.withdrawCallBlocks = offerCallBlocks(this.runtime, {
			opcode: this.inProject(CALL_WITH_INPUTS_OPCODE),
			opcodes: [this.inProject(CALL_WITH_INPUTS_OPCODE), this.inProject(START_WITH_INPUTS_OPCODE)],
			callBlocks: (targetId, opcode = this.inProject(CALL_WITH_INPUTS_OPCODE)) => {
				const target = this.runtime.getTargetById?.(targetId);
				return target ? this.callShapes(target).filter(({ id }) => id === void 0).map((shape) => this.toCallBlock(this.withInputs(opcode), shape)) : [];
			},
			renamedArguments: (name, before, after) => this.argumentRenames.find(name, before, after)
		});
		this.withdrawDefinitionBlocks = offerDefinitionBlocks(this.runtime, {
			hatOpcode: this.inProject(DEFINE_WITH_ARGUMENTS_OPCODE),
			argumentOpcode: this.inProject(NAMED_ARGUMENT_OPCODE),
			definitionBlock: (values) => this.definitionBlock(values),
			newDefinition: (targetId, name) => {
				const { info, arguments: parameters } = this.definitionBlock({
					id: newFunctionId(),
					name,
					scope: this.runtime.getTargetById?.(targetId)?.isStage ? "global" : "sprite",
					description: "",
					schema: NO_ARGUMENTS,
					returns: "",
					exportAs: "none",
					runMode: "instant"
				});
				const type = this.inProject(NAMED_ARGUMENT_OPCODE);
				return definitionBlockXml({
					type: this.inProject(DEFINE_WITH_ARGUMENTS_OPCODE),
					info
				}, parameters.map((argument) => ({
					...argument,
					type
				})));
			}
		});
		this.withdrawFunctionValues = offerFunctionValues(this.runtime, {
			opcode: this.inProject(FUNCTION_REFERENCE_OPCODE),
			functionValue: (targetId, name) => {
				const target = this.runtime.getTargetById?.(targetId);
				try {
					return target && JSON.stringify(this.functions.reference(name, target));
				} catch {
					return;
				}
			}
		});
		this.withdrawSchemas = offerSchemas(this.runtime, { schema: (text) => this.withSchemas((resolveSchema) => parseSchema(text, "schema", false, { resolveSchema })) });
		this.withdrawFunctionCalls = this.offerCalls();
		this.stopCatching = catchErrors(this.runtime, this.inProject(`${extensionConfig.id}_`), {
			catches: (thread) => thread !== void 0 && this.isCaught(thread),
			fail: (thread, error, waited) => this.failed(thread, error, waited)
		});
		this.withdrawClosures = offerClosures(this.runtime, { scopeVariables: (thread) => readScopes(this.functions.capturedFor(thread)?.scope) });
		this.withdrawBlockNotes = offerBlockNotes(this.runtime, { notes: (targetId, locale) => {
			const target = this.runtime.getTargetById?.(targetId);
			const japanese = isJapanese({ translate: { language: locale } });
			return target ? this.issuesOf(target).map((issue) => ({
				blockId: issue.blockId,
				message: closureIssueMessage(issue, japanese),
				level: isClosureError(issue) ? "problem" : "caution"
			})) : [];
		} });
		const each = Object.fromEntries(Object.entries(ITEM_CALLS).map(([name, call]) => [this.inProject(`${extensionConfig.id}_${name}`), call]));
		const commands = /* @__PURE__ */ new Set([this.inProject(`${extensionConfig.id}_arrayForEach`)]);
		const moreMenus = /* @__PURE__ */ new Set();
		this.withdrawItemBlocks = offerItemBlocks(this.runtime, {
			run: (opcode, args, util) => ITEM_OPCODES.has(opcode) ? this[opcode](args, util) : "",
			menu: (name, targetId) => name === "listNames" ? this.listMenu(targetId) : this.functionMenu(targetId),
			adopt: (opcodeOf) => {
				const menu = {
					opcode: opcodeOf("menu_functionValues"),
					field: "functionValues"
				};
				for (const [name, call] of Object.entries(ITEM_CALLS)) each[opcodeOf(name)] = call;
				commands.add(opcodeOf("arrayForEach"));
				moreMenus.add(menu.opcode);
				this.editorHost.menus.push(menu);
				this.adopted.add(opcodeOf);
				this.refreshPalette();
				return () => {
					for (const name of Object.keys(ITEM_CALLS)) delete each[opcodeOf(name)];
					commands.delete(opcodeOf("arrayForEach"));
					moreMenus.delete(menu.opcode);
					this.editorHost.menus.splice(this.editorHost.menus.indexOf(menu), 1);
					this.adopted.delete(opcodeOf);
					this.refreshPalette();
				};
			}
		});
		this.withdrawCompiledCalls = deps.compiler && offerCompiledCalls({
			runtime: this.runtime,
			parts: deps.compiler,
			opcodes: {
				callWithInputs: this.inProject(CALL_WITH_INPUTS_OPCODE),
				returnValue: this.inProject(`${extensionConfig.id}_returnValue`),
				argumentPath: this.inProject(`${extensionConfig.id}_functionArgument`),
				argumentNamed: this.inProject(NAMED_ARGUMENT_OPCODE),
				functionReference: this.inProject(FUNCTION_REFERENCE_OPCODE),
				anonymousFunction: this.inProject(ANONYMOUS_FUNCTION_OPCODE),
				each
			},
			commands,
			moreMenus,
			functionMenu: {
				opcode: this.inProject(`${extensionConfig.id}_menu_functionValues`),
				field: "functionValues"
			},
			resolve: (name, caller) => this.functions.resolve(name, caller),
			error: this.error,
			control: {
				opcodes: {
					breakLoop: this.inProject(`${extensionConfig.id}_breakLoop`),
					continueLoop: this.inProject(`${extensionConfig.id}_continueLoop`),
					tryCatch: this.inProject(`${extensionConfig.id}_tryCatch`),
					caughtError: this.inProject(`${extensionConfig.id}_caughtError`)
				},
				itemLoops: () => this.itemOpcodes("forEachItem"),
				endItemLoops: (thread, states) => this.endItemLoops(thread, states),
				...this.compiledTry()
			},
			passOn: (thread, error) => {
				if (!thread) return false;
				if (isTrying(thread)) throw error;
				return this.passOn(thread, error);
			}
		});
		this.upgradeHats();
		this.runtime.on("PROJECT_LOADED", this.upgradeHats);
		this.runtime.on("PROJECT_CHANGED", this.upgradeHats);
		this.runtime.on("PROJECT_LOADED", this.schedulePaletteRefresh);
		this.runtime.on("PROJECT_CHANGED", this.schedulePaletteRefresh);
		this.showWarnings();
		this.extendEditor();
	}
	dispose() {
		this.disposed = true;
		this.stopCatching();
		this.withdrawCallBlocks();
		this.withdrawDefinitionBlocks();
		this.withdrawFunctionValues();
		this.withdrawSchemas();
		this.withdrawFunctionCalls();
		this.withdrawClosures();
		this.withdrawBlockNotes();
		this.withdrawCompiledCalls?.();
		this.withdrawItemBlocks();
		this.runtime.off?.("PROJECT_LOADED", this.upgradeHats);
		this.runtime.off?.("PROJECT_CHANGED", this.upgradeHats);
		this.runtime.off?.("PROJECT_LOADED", this.schedulePaletteRefresh);
		this.runtime.off?.("PROJECT_CHANGED", this.schedulePaletteRefresh);
		if (this.paletteTimer !== null) clearTimeout(this.paletteTimer);
		if (this.followTimer !== null) clearTimeout(this.followTimer);
		this.givenVm?.off?.("targetsUpdate", this.settleNow);
		this.runtime.off?.("PROJECT_LOADED", this.refreshWarnings);
		this.runtime.off?.("PROJECT_CHANGED", this.refreshWarnings);
		this.givenVm?.off?.("workspaceUpdate", this.refreshWarnings);
		this.givenVm?.off?.("workspaceUpdate", this.settleFunctions);
		this.runtime.off?.("PROJECT_CHANGED", this.settleFunctions);
		this.warnings?.dispose();
		this.functionEditor?.dispose();
		this.inputEditors?.dispose();
		this.functions.release();
	}
	getInfo() {
		this.followLanguage();
		this.refreshWarnings();
		const shapes = this.callShapes();
		const editedArguments = this.editedArguments();
		this.paletteShapes = this.paletteKey(shapes, editedArguments);
		return {
			id: extensionConfig.id,
			name: this.scratch.translate(block_definitions_default.extensionName),
			docsURI: extensionConfig.docsURI,
			blockIconURI: extensionConfig.blockIconURI,
			blocks: this.paletteBlocks(shapes, editedArguments),
			menus: Object.fromEntries(Object.entries(menuDefinitions).map(([id, menu]) => [id, {
				acceptReporters: menu.acceptReporters,
				items: typeof menu.items === "string" ? menu.items : menu.items.map((item) => typeof item === "string" ? item : {
					text: this.menuText(item.text),
					value: item.value
				})
			}]))
		};
	}
	/** Sections with headings. A block left out is declared hidden: the VM learns the blocks of saved projects from here. */
	paletteBlocks(shapes, editedArguments) {
		const { LABEL, BUTTON } = this.scratch.BlockType;
		const japanese = isJapanese(this.scratch);
		const made = (opcode) => {
			const block = blockDefinitions.find((one) => one.opcode === opcode);
			if (INTERPRETED_OPCODES.has(opcode)) return this.withoutCompiler(this.toScratchBlock(block));
			if (!block.dynamic) return [this.toScratchBlock(block)];
			return block === callBlockDefinition || block === startBlockDefinition ? this.toCallBlocks(block, shapes) : this.toDefinitionBlocks(block, editedArguments);
		};
		const heading = (text, textJa) => LABEL ? [{
			blockType: LABEL,
			text: japanese ? textJa : this.scratch.translate(text)
		}] : ["---"];
		const sections = [...PALETTE];
		if (this.adopted.size === 0) sections.push({
			label: "Arrays",
			labelJa: "配列",
			opcodes: ITEM_BLOCKS,
			more: true
		});
		const shown = sections.filter(({ more }) => !more || this.showsMore || !BUTTON);
		const used = new Set(shown.flatMap(({ opcodes }) => opcodes));
		const button = BUTTON ? [{
			blockType: BUTTON,
			func: "toggleMoreBlocks",
			text: this.showsMore ? japanese ? "詳しいブロックを隠す" : "Hide more blocks" : japanese ? "詳しいブロックを表示" : "Show more blocks"
		}] : [];
		const list = (more) => shown.filter((section) => Boolean(section.more) === more).flatMap(({ label: text, labelJa, opcodes }) => [...heading(text, labelJa), ...opcodes.flatMap(made)]);
		return [
			...list(false),
			...button,
			...list(true),
			...blockDefinitions.filter(({ opcode }) => !used.has(opcode)).flatMap(({ opcode }) => made(opcode)).filter((block) => "opcode" in block).map((block) => ({
				...block,
				hideFromPalette: true
			}))
		];
	}
	defineFunction(args, util) {
		return this.functions.matchHat(this.scratch.Cast.toString(args.NAME), util?.thread);
	}
	/** The hat that shows its arguments. What it defines is in its mutation; see `definition-block.ts`. */
	defineFunctionWithArguments(args, util) {
		const name = readRunningDefinition(args, util);
		return name !== null && this.functions.matchHat(name, util?.thread);
	}
	/** One argument by its exact name. Empty outside a running function, such as in a hat that is being tried. */
	namedArgument(args, util) {
		const name = readArgumentName(args, util);
		let values;
		try {
			values = this.functions.argumentsFor(util?.thread);
		} catch {
			return "";
		}
		const has = (holder) => name !== null && typeof holder === "object" && holder !== null && Object.hasOwn(holder, name);
		const holder = [values, this.functions.capturedFor(util?.thread)?.args].find(has);
		return holder ? toScratchValue(holder[name]) : "";
	}
	/**
	* A `define schema` stack is a declaration, not a script: the hat never activates, and the blocks
	* under it do nothing if a user clicks the stack.
	*/
	defineSchema() {
		return false;
	}
	schemaProperty() {}
	schemaPropertySchema() {}
	schemaPropertyArraySchema() {}
	schemaPropertyFunction() {}
	schemaConstraint() {}
	schemaAllowedValues() {}
	schemaAdditionalProperties() {}
	schemaJson(args) {
		return this.guard("", () => this.withSchemas((resolve) => JSON.stringify(resolve(this.scratch.Cast.toString(args.NAME), "schema name"))));
	}
	/** Reads the `define schema` stacks of the project as they are now. */
	withSchemas(read) {
		const scan = this.functions.schemas();
		try {
			return read((reference, label) => resolveSchemaReference(scan.schemas, reference, label));
		} catch (error) {
			if (scan.errors.length === 0) throw error;
			throw new Error(`${messageOf(error)} (invalid schema definitions: ${scan.errors.join("; ")})`);
		}
	}
	isSchemaDefined(args) {
		try {
			resolveSchemaReference(this.functions.schemas().schemas, this.scratch.Cast.toString(args.NAME), "schema name");
			return true;
		} catch {
			return false;
		}
	}
	functionArgument(args, util) {
		return this.guard("", () => toScratchValue(readVisibleArgument(this.functions.argumentsFor(util?.thread), this.functions.capturedFor(util?.thread), this.scratch.Cast.toString(args.PATH))));
	}
	functionArgumentsJson(_args, util) {
		return this.guard("", () => JSON.stringify(this.functions.argumentsFor(util?.thread) ?? null));
	}
	returnValue(args, util) {
		this.guard(void 0, () => {
			this.functions.returnFrom(util?.thread, parseJsonOrText(this.scratch.Cast.toString(args.VALUE)));
			util?.stopThisScript?.();
		});
	}
	breakLoop(_args, util) {
		this.leaveLoop("break", util);
	}
	continueLoop(_args, util) {
		this.leaveLoop("continue", util);
	}
	leaveLoop(how, util) {
		this.guard(void 0, () => {
			const thread = util?.thread;
			const left = leaveLoop(thread, how, this.itemOpcodes("forEachItem"));
			if (thread && left) this.endItemLoops(thread, [left]);
		});
	}
	/** These blocks do not run again to do this themselves. */
	endItemLoops(thread, states) {
		const outermost = states.find((state) => ITEM_LOOP in state)?.[ITEM_LOOP];
		const running = this.itemLoops.get(thread);
		if (outermost && running) running.length = outermost.depth;
	}
	tryCatch(_args, util) {
		if (util.stackFrame) util.startBranch?.(enterTry(util.stackFrame), false);
	}
	/** What the code of a compiled `try` calls. */
	compiledTry() {
		return {
			enter: (thread) => ({
				thread,
				outer: enterCompiledTry(thread),
				itemLoops: this.itemLoops.get(thread)?.length ?? 0
			}),
			leave: (entered) => {
				const { thread, outer } = entered;
				leaveCompiledTry(thread, outer);
			},
			caught: (entered, error) => {
				const { thread, itemLoops } = entered;
				if (error === 1) throw error;
				const running = this.itemLoops.get(thread);
				if (running) running.length = Math.min(running.length, itemLoops);
				this.error.last = "";
				return { error };
			},
			partOf: (caught, part) => this.guard("", () => toScratchValue(readPart(caught.error, part)))
		};
	}
	throwError(args, util) {
		const thread = util?.thread;
		const error = new ThrownError(parseJsonOrText(this.scratch.Cast.toString(args.VALUE)));
		if (!thread) return;
		if (thread.isCompiled && isTrying(thread)) throw error;
		const at = findTry(thread);
		if (at >= 0) this.catchAt(thread, at, error);
		else if (!this.passOn(thread, error) && !this.functions.failFrom(thread, error)) this.error.last = error.message;
	}
	caughtError(args, util) {
		return this.guard("", () => toScratchValue(caughtPart(util?.thread, this.scratch.Cast.toString(args.PART))));
	}
	catchAt(thread, at, error) {
		this.endItemLoops(thread, catchError(thread, at, error));
		this.error.last = "";
	}
	/** Whether this script, or one that waits for it, is in a `try`. */
	isCaught(thread) {
		for (let one = thread; one; one = this.functions.callerOf(one)) if (isTrying(one)) return true;
		return false;
	}
	/** When a script that waits for this one has a `try`, ends this one with the error. */
	passOn(thread, error) {
		const next = this.functions.callerOf(thread);
		if (!next) return false;
		if (this.passedOn.get(error) !== thread && !this.isCaught(next)) return false;
		this.passedOn.set(error, next);
		return this.functions.failFrom(thread, error);
	}
	/**
	* What a block reports whose call failed. A script without a `try` around the block goes on with empty text.
	* `waited` tells that the script waits for the block already.
	*/
	failed(thread, reason, waited) {
		const error = reason instanceof Error ? reason : new Error(String(reason));
		if (thread && !thread.isKilled) {
			if (thread.isCompiled && isTrying(thread)) {
				if (!waited) throw error;
				if (thread.status === PROMISE_WAIT) {
					resumeWithError(thread, error);
					thread.status = RUNNING;
				}
				return never();
			}
			if (findTry(thread) >= 0) {
				const goOn = () => {
					const at = findTry(thread);
					if (thread.isKilled || thread.status !== PROMISE_WAIT || at < 0) return;
					this.catchAt(thread, at, error);
					if (!waited) this.functions.wake(thread);
					thread.status = RUNNING;
				};
				if (waited) goOn();
				else queueMicrotask(goOn);
				return never();
			}
			if (this.passOn(thread, error)) return waited ? never() : "";
		}
		if (!thread?.isKilled) this.error.last = messageOf(error);
		return "";
	}
	/**
	* Returns the result itself when the call settled while it was made (TurboWarp Plus VM), so the
	* calling script continues in the same step. Otherwise returns a promise and the script waits.
	*/
	callFunction(args, util) {
		return this.callByName(args.NAME, args.ARGS, util);
	}
	callFunctionFromMenu(args, util) {
		return this.callByName(args.FUNCTION, args.ARGS, util);
	}
	/** One block per function, with an input for each argument. See `call-inputs.ts`. */
	callFunctionWithInputs(args, util) {
		return this.settleCall(util, () => this.functions.callNow(...this.callWithInputs(args, util)));
	}
	/** As `startFunction`, with an input for each argument. */
	startFunctionWithInputs(args, util) {
		return this.guard("", () => JSON.stringify(this.functions.start(...this.callWithInputs(args, util))));
	}
	callWithInputs(args, util) {
		const shape = readCallShape(args, util);
		if (!shape) throw new Error("This call block does not say which function it calls.");
		return [
			functionKey(shape),
			collectArguments(shape, args, this.scratch.Cast, (name) => this.functions.reference(name, util?.thread?.target)),
			util?.thread ? { caller: util.thread } : {}
		];
	}
	/** Applies a function to every item of an array. See `array-functions.ts`. */
	mapList(args, util) {
		return this.applyFunction("map", args, util);
	}
	filterList(args, util) {
		return this.applyFunction("filter", args, util);
	}
	reduceList(args, util) {
		return this.applyFunction("reduce", args, util);
	}
	/** Runs the blocks inside it once for each item. The VM runs this again after them, with the same stack frame. */
	forEachItem(args, util) {
		const { stackFrame, thread } = util;
		if (!stackFrame || !thread) return;
		let loop = stackFrame[ITEM_LOOP];
		let running = this.itemLoops.get(thread);
		if (loop) loop.index += 1;
		else {
			const items = this.fromList(args, [], (list) => list);
			if (!running) this.itemLoops.set(thread, running = []);
			loop = {
				items,
				index: 0,
				depth: running.length
			};
			stackFrame[ITEM_LOOP] = loop;
		}
		if (!running) return;
		running.length = loop.depth;
		if (loop.index < loop.items.length) {
			running.push(loop);
			util.startBranch?.(1, true);
		} else delete stackFrame[ITEM_LOOP];
	}
	currentItem(_args, util) {
		return toScratchValue(this.itemAround(util?.thread)?.[0]);
	}
	currentItemNumber(_args, util) {
		return this.itemAround(util?.thread)?.[1] ?? "";
	}
	/** The item of the innermost loop of the script, or the one its function captured, and its number. */
	itemAround(thread) {
		const loop = thread && this.itemLoops.get(thread)?.at(-1);
		return loop ? [loop.items[loop.index], loop.index] : this.functions.capturedFor(thread)?.item;
	}
	arrayWithFunction(args, util) {
		return this.applyFunction(this.scratch.Cast.toString(args.METHOD), args, util);
	}
	arrayTest(args, util) {
		const result = this.applyFunction(this.scratch.Cast.toString(args.METHOD), args, util);
		return result instanceof Promise ? result.then((value) => value === true) : result === true;
	}
	arrayReduce(args, util) {
		return this.applyFunction(this.scratch.Cast.toString(args.METHOD), args, util);
	}
	arrayForEach(args, util) {
		const result = this.applyFunction("forEach", args, util);
		if (result instanceof Promise) return result.then(() => void 0);
	}
	arrayPlain(args) {
		return this.fromList(args, "", (items, text) => toScratchValue(plainMethod(items, text("METHOD"))));
	}
	arrayWithValue(args) {
		return this.fromList(args, "", (items, text) => toScratchValue(valueMethod(items, text("METHOD"), text("VALUE"))));
	}
	arrayIncludes(args) {
		return this.fromList(args, false, (items, text) => includes(items, text("VALUE")));
	}
	arraySlice(args) {
		return this.fromList(args, "", (items, text) => JSON.stringify(slice(items, text("START"), text("END"))));
	}
	arraySplice(args) {
		return this.fromList(args, "", (items, text) => JSON.stringify(toSpliced(items, text("START"), text("COUNT"), text("ITEMS"))));
	}
	arrayReplace(args) {
		return this.fromList(args, "", (items, text) => JSON.stringify(withItem(items, text("INDEX"), text("VALUE"))));
	}
	arraySearchFrom(args) {
		return this.fromList(args, "", (items, text) => searchFrom(items, text("METHOD"), text("VALUE"), text("START")));
	}
	arrayFill(args) {
		return this.fromList(args, "", (items, text) => JSON.stringify(fill(items, text("VALUE"), text("START"), text("END"))));
	}
	arrayCopyWithin(args) {
		return this.fromList(args, "", (items, text) => JSON.stringify(copyWithin(items, text("TARGET"), text("START"), text("END"))));
	}
	arrayFromValue(args) {
		return this.guard("", () => JSON.stringify(arrayFrom(this.scratch.Cast.toString(args.VALUE))));
	}
	arrayIsArray(args) {
		return isArray(this.scratch.Cast.toString(args.VALUE));
	}
	shallowEquals(args) {
		return shallowEqual(this.scratch.Cast.toString(args.A), this.scratch.Cast.toString(args.B));
	}
	deepEquals(args) {
		return deepEqual(this.scratch.Cast.toString(args.A), this.scratch.Cast.toString(args.B));
	}
	/** Compares with a function. Reports false, and the reason in `last function error`, when it fails. */
	equalsWithFunction(args, util) {
		const result = this.withFunction(args, util, (shared) => compareWith({
			...shared,
			left: readItem(this.scratch.Cast.toString(args.A)),
			right: readItem(this.scratch.Cast.toString(args.B))
		}));
		return result instanceof Promise ? result.then((value) => value === true) : result === true;
	}
	/** A Scratch list as a JSON array, which the blocks here take. */
	listAsArray(args, util) {
		return this.guard("", () => {
			const name = this.scratch.Cast.toString(args.NAME);
			const list = (util?.thread?.target)?.lookupVariableByNameAndType?.(name, "list");
			if (!list || !Array.isArray(list.value)) throw new Error(`There is no list called ${JSON.stringify(name)}.`);
			return JSON.stringify(list.value.map((item) => readItem(this.scratch.Cast.toString(item))));
		});
	}
	/** The lists a script of the edited sprite can use. */
	listMenu(targetId) {
		const target = (targetId ? this.runtime.getTargetById?.(targetId) : void 0) ?? this.runtime.getEditingTarget?.();
		const names = /* @__PURE__ */ new Set();
		for (const owner of [target, this.runtime.targets.find(({ isStage }) => isStage)]) for (const { type, name } of Object.values(owner?.variables ?? {})) if (type === "list") names.add(name);
		if (names.size === 0) return [{
			text: this.menuText("(no lists)"),
			value: ""
		}];
		return [...names].sort((left, right) => left.localeCompare(right)).map((name) => ({
			text: name,
			value: name
		}));
	}
	/** A function as a value: JSON text that a variable can hold and every block here can call. */
	functionReference(args, util) {
		return this.guard("", () => JSON.stringify(this.functions.reference(this.scratch.Cast.toString(args.FUNCTION), util?.thread?.target)));
	}
	/** The function whose script is inside this block, as a value. The script does not run here. */
	anonymousFunction(args, util) {
		return this.guard("", () => {
			const target = util?.thread?.target;
			const block = runningAnonymousBlock(args, util, this.inProject(ANONYMOUS_FUNCTION_OPCODE));
			if (!target || !block) throw new Error("Drag the anonymous function out of the palette to use it.");
			const { thread } = util;
			const around = {
				args: this.argumentsAround(thread),
				captured: this.functions.capturedFor(thread),
				item: this.itemAround(thread),
				awaited: this.awaited.around(thread)
			};
			const own = capture(freeReads(block, target.blocks._blocks, this.closureOpcodes()), around);
			const scope = captureScopes(this.runtime, block.id, thread);
			const captured = scope ? {
				...own,
				scope
			} : own;
			return JSON.stringify(this.functions.anonymousReference(block.id, target, captured));
		});
	}
	/** Undefined for a script that is not a function. */
	argumentsAround(thread) {
		try {
			return this.functions.argumentsFor(thread);
		} catch {
			return;
		}
	}
	closureOpcodes() {
		const own = (name) => this.inProject(`${extensionConfig.id}_${name}`);
		return {
			anonymousFunction: this.inProject(ANONYMOUS_FUNCTION_OPCODE),
			argumentPath: own("functionArgument"),
			argumentNamed: this.inProject(NAMED_ARGUMENT_OPCODE),
			forEachItem: this.itemOpcodes("forEachItem"),
			currentItem: /* @__PURE__ */ new Set([...this.itemOpcodes("currentItem"), ...this.itemOpcodes("currentItemNumber")]),
			awaitBranches: this.inProject(AWAIT_BRANCHES_OPCODE),
			awaited: /* @__PURE__ */ new Set([own("awaitedResult"), own("awaitedError")])
		};
	}
	/** Lists the functions the edited sprite can call, for `call [FUNCTION] with [ARGS]`. */
	functionMenu(targetId) {
		const target = targetId ? this.runtime.getTargetById?.(targetId) : void 0;
		let items = [];
		try {
			items = this.functions.visible(target).map((definition) => {
				const value = functionKey(definition);
				return {
					text: functionLabel(this.editorHost, value, target),
					value
				};
			});
		} catch {}
		const listed = new Set(items.map(({ value }) => value));
		for (const { opcode, field } of this.editorHost.menus) for (const block of Object.values(target?.blocks._blocks ?? {})) {
			const value = block.opcode === opcode ? String(block.fields?.[field]?.value ?? "") : "";
			if (!readFunctionKey(value) || listed.has(value)) continue;
			listed.add(value);
			items.push({
				text: functionLabel(this.editorHost, value, target),
				value
			});
		}
		return items.length > 0 ? items : [{
			text: this.menuText("(no functions)"),
			value: ""
		}];
	}
	startFunction(args, util) {
		return this.guard("", () => {
			const ref = this.functions.start(this.scratch.Cast.toString(args.NAME), parseArguments(this.scratch.Cast.toString(args.ARGS)), util?.thread ? { caller: util.thread } : {});
			return JSON.stringify(ref);
		});
	}
	async awaitResult(args, util) {
		const thread = util?.thread;
		try {
			const result = await this.functions.await(parseJsonOrText(this.scratch.Cast.toString(args.PROMISE)));
			this.error.last = "";
			return toScratchValue(result);
		} catch (error) {
			return this.failed(thread, error, true);
		}
	}
	/** Waits for a call, then runs the first script in the block, or the second when it failed. See `await-branches.ts`. */
	awaitBranches(args, util) {
		const { thread } = util;
		const blockId = thread?.peekStack?.();
		if (!thread || !blockId) return void 0;
		const text = this.scratch.Cast.toString(args.PROMISE);
		const unstarted = text.trim() === "" ? this.error.last : "";
		const settle = (awaited) => {
			this.awaited.keep(thread, blockId, awaited);
			const failed = "error" in awaited;
			if (!thread.isKilled) this.error.last = failed ? awaited.error : "";
			return failed ? 2 : 1;
		};
		return waitForBranch(util, (unstarted ? Promise.reject(new Error(unstarted)) : this.functions.await(parseJsonOrText(text))).then((value) => settle({ value }), (error) => settle({ error: messageOf(error) })));
	}
	awaitedResult(_args, util) {
		const awaited = this.awaitedAround(util?.thread);
		return awaited && "value" in awaited ? toScratchValue(awaited.value) : "";
	}
	awaitedError(_args, util) {
		const awaited = this.awaitedAround(util?.thread);
		return awaited && "error" in awaited ? awaited.error : "";
	}
	awaitedAround(thread) {
		return this.awaited.around(thread) ?? this.functions.capturedFor(thread)?.awaited;
	}
	async awaitAll(args, util) {
		const thread = util?.thread;
		try {
			const results = await this.functions.awaitAll(parseJsonOrText(this.scratch.Cast.toString(args.PROMISES)));
			this.error.last = "";
			return JSON.stringify(results);
		} catch (error) {
			return this.failed(thread, error, true);
		}
	}
	isSettled(args) {
		return this.functions.isSettled(parseJsonOrText(this.scratch.Cast.toString(args.PROMISE)));
	}
	isDefined(args, util) {
		return this.functions.isDefined(this.scratch.Cast.toString(args.NAME), util?.thread?.target);
	}
	lastError() {
		return this.error.last;
	}
	offerCalls() {
		const opcodes = {
			path: this.inProject(`${extensionConfig.id}_functionArgument`),
			named: this.inProject(NAMED_ARGUMENT_OPCODE)
		};
		const targetOf = (id) => this.runtime.getTargetById?.(id);
		return offerFunctionCalls(this.runtime, {
			returnOpcode: this.inProject(`${extensionConfig.id}_returnValue`),
			argumentName: (block, blocks) => readArgumentBlock(block, blocks, opcodes),
			resolve: (callee, targetId) => {
				const target = targetOf(targetId);
				const definition = target && this.functions.resolve(callee, target)?.definition;
				if (!definition?.target.id) return void 0;
				const { name, blockId, parameters, returns } = definition;
				return {
					name,
					blockId,
					targetId: definition.target.id,
					parameters,
					...returns ? { returns } : {}
				};
			},
			callResult: (callee, args, targetId, options = {}) => {
				const target = targetOf(targetId);
				if (!target && !options.signal?.aborted) return resultOf(() => Promise.reject(new CallFailure("NO_TARGET", "The sprite that asked for this call is gone.")));
				return resultOf(() => this.functions.call(callee, args, {
					...options,
					...target ? { target } : {}
				}));
			},
			adopt: (promise) => this.functions.adopt(promise)
		});
	}
	makeFunction() {
		this.functionEditor?.make();
	}
	/** In an editor, makes functions in a dialog, and lets the blocks choose and follow them. */
	extendEditor() {
		const { gui, vm } = this.scratch;
		gui?.getBlockly?.().then((blockly) => {
			if (this.disposed || typeof document === "undefined") return;
			this.functionEditor = installFunctionEditor(blockly, this.editorHost, document);
			this.runtime.on("PROJECT_CHANGED", this.settleFunctions);
			vm?.on?.("workspaceUpdate", this.settleFunctions);
			vm?.on?.("targetsUpdate", this.settleNow);
		}).catch((error) => console.error(error));
	}
	/** In an editor, marks the blocks that ask an anonymous function for what it cannot do. */
	showWarnings() {
		const { gui, vm } = this.scratch;
		this.givenVm = vm;
		gui?.getBlockly?.().then((blockly) => {
			if (this.disposed) return;
			this.warnings = showBlockWarnings(blockly, () => this.warningTexts());
			this.runtime.on("PROJECT_LOADED", this.refreshWarnings);
			this.runtime.on("PROJECT_CHANGED", this.refreshWarnings);
			vm?.on?.("workspaceUpdate", this.refreshWarnings);
		}).catch(() => void 0);
	}
	/** By the block, for the sprite that is edited. */
	warningTexts() {
		const target = this.runtime.getEditingTarget?.();
		if (!target) return /* @__PURE__ */ new Map();
		const japanese = isJapanese(this.scratch);
		return new Map(this.issuesOf(target).map((issue) => [issue.blockId, closureIssueText(issue, japanese)]));
	}
	issuesOf(target) {
		const named = new Map(this.functions.scan().functions.filter((definition) => sameSprite(definition.target, target)).map(({ blockId, parameters }) => [blockId, Object.keys(parameters.properties ?? {})]));
		return closureIssues(target.blocks._blocks, this.inProject(ANONYMOUS_FUNCTION_OPCODE), ({ id }) => named.get(id) ?? []);
	}
	/** The editor reads the blocks again when its language changes, which is when the forms have to follow. */
	followLanguage() {
		if (this.disposed || isJapanese(this.scratch) === this.formsInJapanese) return;
		this.formsInJapanese = isJapanese(this.scratch);
		this.inputEditors?.refresh();
	}
	registerInputEditors() {
		return registerBlockEditors(this.scratch, this.runtime, {
			fixedInputs: () => createFixedInputEditorDefinitions((where, name, scope) => {
				const target = this.runtime.getTargetById?.(where.targetId);
				return target !== void 0 && hasNameConflict(this.runtime.targets, FUNCTION_HAT_OPCODES.map(this.inProject), {
					target,
					blockId: where.blockId,
					name,
					scope
				});
			}, {
				list: () => schemaNames(this.functions.schemas().schemas),
				resolve: (reference, label) => resolveSchemaReference(this.functions.schemas().schemas, reference, label)
			}, (values) => this.definitionBlock(values), isJapanese(this.scratch), this.inProject, this.argumentRenames, ({ targetId, blockId }) => readDefinitionValues(this.runtime.getTargetById?.(targetId)?.blocks._blocks[blockId]?.mutation)?.id !== void 0),
			schemaBundles: () => jsonInputEditorDefinitions((targetId) => this.functions.visible(this.runtime.getTargetById?.(targetId)))
		});
	}
	callByName(nameArg, argsArg, util) {
		return this.settleCall(util, () => this.functions.callNow(this.scratch.Cast.toString(nameArg), parseArguments(this.scratch.Cast.toString(argsArg)), util?.thread ? { caller: util.thread } : {}));
	}
	applyFunction(operation, args, util) {
		return this.withFunction(args, util, (shared) => applyToList({
			...shared,
			operation,
			list: this.scratch.Cast.toString(args.LIST),
			previousError: this.error.last,
			...(operation === "reduce" || operation === "reduceRight") && "INITIAL" in args ? { initial: parseJsonOrText(this.scratch.Cast.toString(args.INITIAL)) } : {}
		}));
	}
	itemOpcodes(name) {
		return /* @__PURE__ */ new Set([this.inProject(`${extensionConfig.id}_${name}`), ...[...this.adopted].map((opcodeOf) => opcodeOf(name))]);
	}
	refreshPalette() {
		this.runtime.extensionManager?.refreshBlocks?.(extensionConfig.id)?.catch(() => void 0);
	}
	/** The button under the blocks. */
	toggleMoreBlocks() {
		this.showsMore = !this.showsMore;
		this.refreshPalette();
	}
	/** Runs a block that calls the function in its input FUNCTION once or more. */
	withFunction(args, util, start) {
		return this.settleCall(util, () => {
			const text = this.scratch.Cast.toString(args.FUNCTION).trim();
			const name = readFunctionRef(text) ?? text;
			const caller = util?.thread;
			const options = caller ? { caller } : {};
			const definition = this.functions.resolve(name, caller?.target)?.definition;
			if (!definition) return this.functions.callNow(name, {}, options);
			return start({
				definition,
				call: (callArguments) => this.functions.callNow(name, callArguments, options),
				nextFrame: () => this.nextFrame(),
				...caller ? { isCallerRunning: () => this.runtime.threads.includes(caller) } : {}
			});
		});
	}
	nextFrame() {
		return new Promise((resolve) => {
			const done = () => {
				this.runtime.off?.("AFTER_EXECUTE", done);
				resolve();
			};
			this.runtime.on("AFTER_EXECUTE", done);
		});
	}
	fromList(args, fallback, read) {
		const text = (name) => this.scratch.Cast.toString(args[name] ?? "");
		return this.guard(fallback, () => read(parseList(text("LIST"), this.error.last), text));
	}
	settleCall(util, call) {
		const thread = util?.thread;
		const succeed = (result) => {
			this.error.last = "";
			return toScratchValue(result);
		};
		try {
			const outcome = call();
			if (outcome.state === "fulfilled") return succeed(outcome.value);
			if (outcome.state === "rejected") return this.failed(thread, outcome.error, false);
			return outcome.promise.then(succeed, (error) => this.failed(thread, error, true));
		} catch (error) {
			return this.failed(thread, error, false);
		}
	}
	guard(fallback, action) {
		try {
			const result = action();
			this.error.last = "";
			return result;
		} catch (error) {
			this.error.last = messageOf(error);
			return fallback;
		}
	}
	/** The functions a sprite, by default the edited one, can call through a block with one input per argument. */
	callShapes(target = this.runtime.getEditingTarget?.() ?? void 0) {
		try {
			return this.functions.visible(target).flatMap((definition) => callShapeOf(definition) ?? []);
		} catch {
			return [];
		}
	}
	/**
	* The VM and the editor learn an opcode from the palette, so a hidden block always declares it.
	* Without that, a project whose functions are not callable from the edited sprite could not run.
	*/
	toCallBlocks(block, shapes) {
		return [{
			...this.toCallBlock(block, {
				name: "",
				parameters: []
			}),
			hideFromPalette: true
		}, ...shapes.map((shape) => this.toCallBlock(block, shape))];
	}
	/** The definition of a block with one input per argument, by its opcode in the project. */
	withInputs(opcode) {
		return opcode === this.inProject(START_WITH_INPUTS_OPCODE) ? startBlockDefinition : callBlockDefinition;
	}
	/** What such a block says before and after the name of its function. */
	callWords(block) {
		const starts = block === startBlockDefinition;
		return isJapanese(this.scratch) ? ["関数", starts ? "を開始する" : "を呼び出す"] : [this.scratch.translate(starts ? "start" : "call"), ""];
	}
	toCallBlock(block, shape) {
		return {
			opcode: block.opcode,
			blockType: this.scratch.BlockType[block.blockType],
			isDynamic: true,
			disableMonitor: true,
			text: callBlockText(shape, ...this.callWords(block)),
			arguments: Object.fromEntries(shape.parameters.map(({ input, type }) => [input, type === "boolean" ? { type: this.scratch.ArgumentType.BOOLEAN } : type === "string" || type === "function" ? {
				type: this.scratch.ArgumentType.STRING,
				defaultValue: ""
			} : {
				type: this.scratch.ArgumentType.NUMBER,
				defaultValue: 0
			}])),
			namedFunction: shape
		};
	}
	/** The hat for these values, with its argument blocks. A schema that cannot be read shows no arguments. */
	definitionBlock(values) {
		let parameters = [];
		try {
			parameters = definitionArguments(parseSchema(values.schema, "args schema", true, { resolveSchema: (reference, label) => resolveSchemaReference(this.functions.schemas().schemas, reference, label) }));
		} catch {}
		const japanese = isJapanese(this.scratch);
		return {
			info: {
				opcode: "defineFunctionWithArguments",
				blockType: this.scratch.BlockType.HAT,
				isDynamic: true,
				isEdgeActivated: false,
				text: `[ICON] ${japanese ? definitionBlockText(values.name, parameters, "関数", "を定義する") : definitionBlockText(values.name, parameters, this.scratch.translate("define"))}`,
				arguments: {
					ICON: {
						type: this.scratch.ArgumentType.IMAGE,
						dataURI: extensionConfig.blockIconURI
					},
					...Object.fromEntries(parameters.map(({ input, boolean }) => [input, { type: boolean ? this.scratch.ArgumentType.BOOLEAN : this.scratch.ArgumentType.STRING }]))
				},
				namedDefinition: values
			},
			arguments: parameters.map(({ input, name, boolean }) => ({
				input,
				name,
				info: this.argumentInfo({
					name,
					boolean
				})
			}))
		};
	}
	/** The `mutation.blockInfo` of an argument block: the same in a hat, in the palette, and in a script. */
	argumentInfo({ name, boolean }) {
		return {
			opcode: "namedArgument",
			blockType: boolean ? this.scratch.BlockType.BOOLEAN : this.scratch.BlockType.REPORTER,
			isDynamic: true,
			disableMonitor: true,
			text: label(name),
			arguments: {},
			argumentName: name
		};
	}
	/** The arguments of the functions the edited sprite defines, each name and shape once: only its scripts can use them. */
	editedArguments() {
		const target = this.runtime.getEditingTarget?.() ?? void 0;
		if (!target) return [];
		try {
			const shown = /* @__PURE__ */ new Map();
			for (const definition of this.functions.visible(target)) {
				if (!sameSprite(definition.target, target)) continue;
				for (const { name, boolean } of definitionArguments(definition.parameters)) if (name.trim() !== "") shown.set(JSON.stringify([name, boolean]), {
					name,
					boolean
				});
			}
			const blocks = target.blocks._blocks;
			const opcode = this.inProject(ANONYMOUS_FUNCTION_OPCODE);
			for (const block of Object.values(blocks)) {
				if (block.opcode !== opcode) continue;
				for (const name of parametersOf(block, blocks)) shown.set(JSON.stringify([name, false]), {
					name,
					boolean: false
				});
			}
			return [...shown.values()];
		} catch {
			return [];
		}
	}
	paletteKey(calls = this.callShapes(), named = this.editedArguments()) {
		return JSON.stringify([calls, named]);
	}
	/**
	* Both opcodes are declared hidden, for the VM. The palette has one hat, with its argument blocks in it,
	* and one argument block for each argument of the edited sprite's functions.
	*/
	toDefinitionBlocks(block, editedArguments) {
		const { info, arguments: parameters } = this.definitionBlock(NEW_DEFINITION);
		if (block.opcode === "namedArgument") return [{
			...parameters[0].info,
			hideFromPalette: true
		}, ...editedArguments.map((argument) => this.argumentInfo(argument))];
		const { BUTTON } = this.scratch.BlockType;
		if (BUTTON) return [{
			...info,
			hideFromPalette: true
		}, {
			blockType: BUTTON,
			text: functionTexts(isJapanese(this.scratch)).make,
			func: "makeFunction"
		}];
		return [{
			...info,
			hideFromPalette: true
		}, {
			blockType: this.scratch.BlockType.XML,
			xml: definitionBlockXml({
				type: DEFINE_WITH_ARGUMENTS_OPCODE,
				info
			}, parameters.map((parameter) => ({
				input: parameter.input,
				type: NAMED_ARGUMENT_OPCODE,
				info: parameter.info
			})))
		}];
	}
	toScratchBlock(block) {
		const scratchBlock = {
			opcode: block.opcode,
			blockType: this.scratch.BlockType[block.blockType],
			text: (isJapanese(this.scratch) ? japaneseLabels[block.opcode] : void 0) ?? this.scratch.translate(block.text),
			arguments: Object.fromEntries(Object.entries(block.arguments).map(([name, argument]) => [name, {
				type: this.scratch.ArgumentType[argument.type],
				...argument.defaultValue === void 0 ? {} : { defaultValue: argument.defaultValue },
				...argument.menu ? { menu: argument.menu } : {}
			}]))
		};
		if (block.blockType === "HAT") scratchBlock.isEdgeActivated = false;
		if (block.blockType === "CONDITIONAL") scratchBlock.text = String(scratchBlock.text).split("\n");
		if (block.disableMonitor) scratchBlock.disableMonitor = true;
		if (block.branchCount !== void 0) scratchBlock.branchCount = block.branchCount;
		if (block.shape === "square") scratchBlock.blockShape = SQUARE_BLOCK_SHAPE;
		return scratchBlock;
	}
	/**
	* Where the VM offers its compiler (TurboWarp Plus), `compiled-control.ts` compiles these blocks. Elsewhere the loops of
	* a compiled script are loops in JavaScript, which a block cannot leave. That compiler looks a block up by its opcode,
	* takes the first it finds, and leaves a script to the interpreter when a value block stands among its commands. The
	* editor takes the last, which is the real one.
	*/
	withoutCompiler(block) {
		return [{
			opcode: block.opcode,
			arguments: {},
			text: block.opcode,
			blockType: this.scratch.BlockType.REPORTER,
			hideFromPalette: true,
			disableMonitor: true
		}, block];
	}
	menuText(text) {
		return (isJapanese(this.scratch) ? japaneseMenuTexts[text] : void 0) ?? this.scratch.translate(text);
	}
};
/** `Name`, or `Name@version` for every version of a name defined more than once. */
function schemaNames(schemas) {
	const counts = /* @__PURE__ */ new Map();
	for (const schema of schemas) counts.set(schema.name, (counts.get(schema.name) ?? 0) + 1);
	const names = schemas.map((schema) => counts.get(schema.name) > 1 ? `${schema.name}@${schema.version}` : schema.name);
	return [...new Set(names)].sort();
}
/** ARGS text: empty means `{}`; otherwise it must be JSON. */
function parseArguments(text) {
	if (text.trim().length === 0) return {};
	try {
		return JSON.parse(text);
	} catch {
		throw new Error("ARGS must be JSON text, for example {\"a\":1}.");
	}
}
function messageOf(error) {
	return error instanceof Error ? error.message : String(error);
}
moduleMetadata(extensionConfig);
/** The caller supplies the member host and owns registration and lifetime. */
function createExtension(scratch) {
	const runtime = scratch.vm?.runtime;
	if (!runtime) throw new Error(`${extensionConfig.name} requires access to the TurboWarp VM runtime.`);
	const compileFunctions = !new URLSearchParams(globalThis.location?.search ?? "").has("named_functions_nocompile");
	const compiler = compileFunctions ? scratch.vm?.getHostParts?.().compiler : void 0;
	return new NamedFunctionsExtension({
		runtime,
		compileFunctions,
		scratch,
		...compiler ? { compiler } : {}
	});
}
//#endregion
//#region src/index.ts
requireUnsandboxed(Scratch, extensionConfig);
Scratch.extensions.register(createExtension(Scratch));
//#endregion

})(Scratch);
