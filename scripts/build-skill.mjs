#!/usr/bin/env node
// Generates the parts of the agent skill (skills/nfeio-n8n) that must match the code:
//   scripts/node-schema.json   resources, operations, fields and events, read from the built nodes
//   references/parameters.md   the same data as a reference page
//   assets/*.json              copies of examples/*.json (an installed skill has no examples/ folder)
//
//   npm run build && npm run skill:build
//
// test/unit/skill.test.ts fails when these files are out of date.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SKILL_NAME = 'nfeio-n8n';
const SKILL_DIR = path.join(root, 'skills', SKILL_NAME);
const EXAMPLES_DIR = path.join(root, 'examples');

/** Fields that n8n adds to the tool version of a node. */
const TOOL_FIELDS = ['descriptionType', 'toolDescription'];

/** Text without HTML tags: after splitting on < and >, the odd parts are the tags. */
const plain = (text) =>
	String(text ?? '')
		.split(/[<>]/)
		.filter((_part, index) => index % 2 === 0)
		.join('')
		.replace(/\s+/g, ' ')
		.trim();

function describeField(property) {
	const field = { label: property.displayName, type: property.type };
	if (property.required) field.required = true;
	if (property.default !== undefined) field.default = property.default;
	if (property.description) field.description = plain(property.description);
	if (property.placeholder && property.type !== 'collection') {
		field.example = property.placeholder.replace(/^e\.g\. /, '');
	}
	if (property.type === 'collection') {
		field.fields = Object.fromEntries(
			property.options.map((option) => [option.name, describeField(option)]),
		);
	} else if (property.type === 'options') {
		field.options = property.options.map((option) => option.value);
	}
	const { resource, operation, ...conditions } = property.displayOptions?.show ?? {};
	if (Object.keys(conditions).length > 0) field.showWhen = conditions;
	return field;
}

function fieldsOf(properties, accept) {
	return Object.fromEntries(
		properties
			.filter((property) => property.type !== 'notice' && accept(property))
			.map((property) => [property.name, describeField(property)]),
	);
}

/** Machine-readable description of both nodes, in the shape the skill files use. */
export function buildSchema(action, trigger, events) {
	const resources = {};
	for (const operations of action.properties.filter(({ name }) => name === 'operation')) {
		const [resource] = operations.displayOptions.show.resource;
		resources[resource] = {
			defaultOperation: operations.default,
			operations: Object.fromEntries(
				operations.options.map((option) => [
					option.value,
					{
						label: option.name,
						description: plain(option.description),
						fields: fieldsOf(action.properties, ({ name, displayOptions }) => {
							const show = displayOptions?.show;
							return (
								name !== 'operation' &&
								Boolean(show?.resource?.includes(resource)) &&
								(!show.operation || show.operation.includes(option.value))
							);
						}),
					},
				]),
			),
		};
	}
	const resource = action.properties.find(({ name }) => name === 'resource');
	return {
		generatedBy: 'npm run skill:build',
		credential: action.credentials[0].name,
		action: {
			type: `n8n-nodes-nfe.${action.name}`,
			toolType: `n8n-nodes-nfe.${action.name}Tool`,
			typeVersion: action.version,
			toolFields: TOOL_FIELDS,
			defaultResource: resource.default,
			resources,
		},
		trigger: {
			type: `n8n-nodes-nfe.${trigger.name}`,
			typeVersion: trigger.version,
			fields: fieldsOf(trigger.properties, () => true),
			allEvents: events.all,
			events: events.ids,
			discardedEvents: events.discarded,
		},
	};
}

const cell = (text) => String(text).replace(/[\\|]/g, '\\$&');
const code = (value) => `\`${value}\``;

function typeOf(field) {
	if (field.type === 'resourceLocator') return 'company locator';
	if (field.type === 'multiOptions') return 'array of strings';
	if (field.type === 'json') return 'JSON object';
	return field.type;
}

function notesOf(field) {
	const notes = [];
	if (field.description) notes.push(field.description.replace(/([^.])$/, '$1.'));
	if (field.options) notes.push(`Values: ${field.options.map(code).join(', ')}.`);
	if (field.example) notes.push(`Example: ${code(field.example)}.`);
	for (const [name, values] of Object.entries(field.showWhen ?? {})) {
		notes.push(`Only when ${code(name)} is ${values.map((value) => code(value)).join(' or ')}.`);
	}
	const { default: value } = field;
	if (value !== '' && value !== undefined && typeof value !== 'object') {
		notes.push(`Default: ${code(value)}.`);
	}
	return notes.join(' ');
}

function table(fields) {
	return [
		'| Name | Label in n8n | Type | Required | Notes |',
		'|---|---|---|---|---|',
		...Object.entries(fields).map(
			([name, field]) =>
				`| ${code(name)} | ${cell(field.label)} | ${typeOf(field)} | ${field.required ? 'yes' : ''} | ${cell(notesOf(field))} |`,
		),
	];
}

/** Page for people and agents, from the schema only. */
export function renderParameters(schema) {
	const { action, trigger } = schema;
	const lines = [
		'<!-- Generated by `npm run skill:build` from the node code. Do not edit by hand. -->',
		'',
		'# Parameters of the NFE.io nodes',
		'',
		'Names to use in the `parameters` object of the workflow JSON. A name that is not listed here is ignored by n8n without an error, so the value never reaches NFE.io.',
		'',
		'## Contents',
		'',
	];
	const body = [];
	const heading = (level, text) => {
		body.push(`${'#'.repeat(level)} ${text}`, '');
		if (level === 2)
			lines.push(
				`- [${text}](#${text
					.toLowerCase()
					.replace(/[^\w\- ]/g, '')
					.replace(/ /g, '-')})`,
			);
	};
	for (const [resource, { operations }] of Object.entries(action.resources)) {
		heading(2, `Resource ${resource}`);
		for (const [operation, details] of Object.entries(operations)) {
			heading(3, `${resource} ${operation}`);
			body.push(
				`**${details.label}**${details.description ? `: ${details.description}` : ''}`,
				'',
				...table(details.fields),
				'',
			);
			for (const [name, field] of Object.entries(details.fields)) {
				if (!field.fields) continue;
				body.push(`Keys inside ${code(name)} (all optional):`, '', ...table(field.fields), '');
			}
		}
	}
	heading(2, 'Trigger fields');
	body.push(...table(trigger.fields), '');
	heading(2, 'Trigger events');
	body.push(
		`${code(trigger.allEvents)} receives every event. NFE.io drops ${trigger.discardedEvents.map(code).join(' and ')} without a warning when the webhook is created: use the specific events.`,
		'',
		...trigger.events.map((id) => `- ${code(id)}`),
	);
	return `${[...lines, '', ...body].join('\n').trimEnd()}\n`;
}

/** Example workflows by file name. */
export function readExamples() {
	return Object.fromEntries(
		fs
			.readdirSync(EXAMPLES_DIR)
			.filter((name) => name.endsWith('.json'))
			.map((name) => [name, JSON.parse(fs.readFileSync(path.join(EXAMPLES_DIR, name), 'utf8'))]),
	);
}

export function listExampleImages() {
	return fs.readdirSync(path.join(EXAMPLES_DIR, 'images'));
}

/** Every generated file: path inside the skill folder and content. */
export function skillFiles(schema) {
	const files = {
		'scripts/node-schema.json': `${JSON.stringify(schema, null, '\t')}\n`,
		'references/parameters.md': renderParameters(schema),
	};
	for (const name of fs.readdirSync(EXAMPLES_DIR).filter((file) => file.endsWith('.json'))) {
		files[`assets/${name}`] = fs.readFileSync(path.join(EXAMPLES_DIR, name), 'utf8');
	}
	return files;
}

/** Reads a file of the committed skill. */
export function readSkillFile(file) {
	return fs.readFileSync(path.join(SKILL_DIR, file), 'utf8');
}

/** Assets committed in the skill, as paths inside it. */
export function listAssets() {
	return fs
		.readdirSync(path.join(SKILL_DIR, 'assets'))
		.map((name) => `assets/${name}`)
		.sort();
}

/** Relative links of a page that point to a missing file. */
export function brokenLinks(page) {
	return [...readSkillFile(page).matchAll(/\]\((?!https?:|#)([^)#]+)/g)]
		.map(([, target]) => target)
		.filter((target) => !fs.existsSync(path.join(SKILL_DIR, path.dirname(page), target)));
}

function main() {
	const require = createRequire(import.meta.url);
	const load = (file) => require(path.join(root, 'dist', 'nodes', file));
	const { Nfe } = load('Nfe/Nfe.node.js');
	const { NfeTrigger } = load('NfeTrigger/NfeTrigger.node.js');
	const { ALL_EVENTS, DISCARDED_EVENT_IDS, FALLBACK_EVENT_TYPES } = load('NfeTrigger/events.js');
	const schema = buildSchema(new Nfe().description, new NfeTrigger().description, {
		all: ALL_EVENTS,
		ids: FALLBACK_EVENT_TYPES.map(({ id }) => id),
		discarded: DISCARDED_EVENT_IDS,
	});
	const files = skillFiles(schema);
	const assets = path.join(SKILL_DIR, 'assets');
	fs.rmSync(assets, { recursive: true, force: true });
	for (const [file, content] of Object.entries(files)) {
		const target = path.join(SKILL_DIR, file);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, content);
		console.log(`Wrote ${path.relative(root, target)}`);
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
