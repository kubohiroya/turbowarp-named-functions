//#region src/function-id.ts
var KEY = /^([0-9a-f]{32}):(.*)$/su;
var isFunctionId = (value) => typeof value === "string" && /^[0-9a-f]{32}$/u.test(value);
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
	const rule = asRecord$2(schema);
	if (!rule) throw new Error(`${path} must be a JSON Schema object`);
	assertSchemaNode(rule, path);
	return validateValue(value, rule, path);
}
/** Reject malformed schemas before a function definition or call can use them. */
function validateSchemaDefinition(schema, label = "schema") {
	const rule = asRecord$2(schema);
	if (!rule) throw new Error(`${label} must be a JSON object`);
	assertSchemaNode(rule, label);
}
function validateValue(value, rule, path) {
	const errors = [];
	if (rule.type !== void 0) {
		const types = Array.isArray(rule.type) ? rule.type : [rule.type];
		if (!types.some((type) => matchesType(value, type))) return [`${path} must be ${types.join(" or ")}`];
	}
	if (Array.isArray(rule.enum) && !rule.enum.some((candidate) => deepEqual(candidate, value))) errors.push(`${path} must be one of ${rule.enum.map((item) => JSON.stringify(item)).join(", ")}`);
	if ("const" in rule && !deepEqual(rule.const, value)) errors.push(`${path} must be ${JSON.stringify(rule.const)}`);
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
	const object = asRecord$2(value);
	if (object) {
		const properties = asRecord$2(rule.properties) ?? {};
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
		const properties = asRecord$2(rule.properties);
		if (!properties) throw new Error(`${path}.properties must be an object`);
		for (const [name, child] of Object.entries(properties)) {
			const childRule = asRecord$2(child);
			if (!childRule) throw new Error(`${path}.properties.${name} must be a JSON Schema object`);
			assertSchemaNode(childRule, `${path}.properties.${name}`);
		}
	}
	if (rule.required !== void 0 && (!Array.isArray(rule.required) || rule.required.some((name) => typeof name !== "string"))) throw new Error(`${path}.required must be an array of strings`);
	if (rule.additionalProperties !== void 0 && typeof rule.additionalProperties !== "boolean") throw new Error(`${path}.additionalProperties must be a boolean`);
	if (rule.items !== void 0) {
		const items = asRecord$2(rule.items);
		if (!items) throw new Error(`${path}.items must be a JSON Schema object`);
		assertSchemaNode(items, `${path}.items`);
	}
	const functionType = rule[FUNCTION_TYPE_KEYWORD];
	if (functionType !== void 0) {
		const label = `${path}.${FUNCTION_TYPE_KEYWORD}`;
		const signature = asRecord$2(functionType);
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
		case "object": return asRecord$2(value) !== null;
		case "array": return Array.isArray(value);
		case "string": return typeof value === "string";
		case "number": return typeof value === "number" && Number.isFinite(value);
		case "integer": return typeof value === "number" && Number.isInteger(value);
		case "boolean": return typeof value === "boolean";
		case "null": return value === null;
		default: return false;
	}
}
function deepEqual(left, right) {
	return JSON.stringify(left) === JSON.stringify(right);
}
function asRecord$2(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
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
		const issue = signatureIssue(signatureOf(definition), expected);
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
function signatureOf({ parameters, returns, anonymous }) {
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
//#endregion
//#region src/definition-block.ts
/** The definition values in a block's mutation, or null when it has none, such as a `define function` hat. */
function readDefinitionValues(mutation) {
	const saved = asRecord(asRecord(asRecord(mutation)?.blockInfo)?.namedDefinition);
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
function asRecord(value) {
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
var PREFIX = "#";
/** Stands in messages where another function has its name. */
var SHOWN_NAME = "anonymous function";
var anonymousFunctionId = (name) => name.startsWith(PREFIX) ? name.slice(1) : null;
/** What `$function` holds in the value of the function with this id. */
var anonymousReferenceName = (id) => PREFIX + id;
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
/** How deep a chain of schema references may nest before it is reported as too deep. */
var MAX_SCHEMA_REFERENCE_DEPTH = 16;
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
				errors.push(`${where}: ${messageOf$1(error)}`);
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
		errors.push(`${draft.targetName} (block ${draft.blockId}): ${messageOf$1(error)}`);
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
function messageOf$1(error) {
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
//#region src/call-result.ts
/** What a call rejects with. */
var CallFailure = class extends Error {
	constructor(code, message, options) {
		super(message, options);
		this.code = code;
		this.name = "CallFailure";
	}
};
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
//#endregion
//#region src/function-dispatcher.ts
/**
* With this many calls on the JavaScript stack, one more starts in the next frame instead of inside the
* calling block. The stack must not overflow: a compiled script can swallow the error and go on with a
* wrong value.
*/
var MAX_SYNC_DEPTH = 128;
/** `Thread.STATUS_RUNNING` of the VM. */
var RUNNING = 0;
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
		if (waitingCaller.status === RUNNING) return;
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
			for (let i = 0; i < MICROTASKS_TO_WAKE && thread.status !== RUNNING; i++) await Promise.resolve();
			const invocation = this.byThread.get(thread);
			if (!invocation || thread.status !== RUNNING || !this.runtime.threads.includes(thread) || this.runtime.blockExecutionObserver?.paused || this.now() - start >= 20) continue;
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
			if (owner && !(targets ??= new Set(this.runtime.targets)).has(owner)) this.interrupt(invocation);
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
			return rejected(messageOf(error), "NOT_FOUND");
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
		return (await Promise.allSettled(refs.map((ref) => this.await(ref)))).map((result) => result.status === "fulfilled" ? result.value : { $error: messageOf(result.reason) });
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
function messageOf(error) {
	return error instanceof Error ? error.message : String(error);
}
//#endregion
export { CallFailure, FUNCTION_NAME_PATTERN, MAX_SCHEMA_REFERENCE_DEPTH, MAX_SYNC_DEPTH, SCHEMA_NAME_PATTERN, SCHEMA_VERSION_PATTERN, createNamedFunctions, parseJsonOrText, parseSchemaReference, readArgumentPath, readFunctionRef, resolveFunction, resolveSchemaReference, sameSprite, scanFunctionDefinitions, scanSchemaDefinitions, toFunctionRef, toFunctionTools, toScratchValue, upgradeLegacyRunModes, upgradeLegacyScopes, validateAgainstSchema, validateSchemaDefinition, visibleFunctions };
