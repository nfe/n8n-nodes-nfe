#!/usr/bin/env node
// Checks the NFE.io nodes of an n8n workflow JSON. No network, no dependencies.
//
//   node check-workflow.mjs workflow.json [more.json ...]
//
// ERROR: the node will not run, or a value will be silently ignored.
// WARN:  it runs, but can issue twice, hide a refused invoice or cost money. Read each one.
// Exits with 1 when there is an error.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultSchema = () =>
	JSON.parse(fs.readFileSync(path.join(here, 'node-schema.json'), 'utf8'));

const isExpression = (value) => typeof value === 'string' && value.startsWith('=');
const isEmpty = (value) =>
	value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/** Node types people (and models) guess for this package. Other vendors have their own names. */
const NFE_TYPE =
	/^(?:n8n-nodes-nfe|n8n-nodes-nfeio|n8n-nodes-base|@nfe[\w-]*\/[\w-]+|CUSTOM)\.nfe\w*$/i;

/** True when the expression changes on every run, so the same sale would get a new External ID. */
function isUnstable(expression) {
	if (
		/\$execution\b|\$itemIndex|\$runIndex|Math\.random|uuid|Date\.now|new Date\(\s*\)/i.test(
			expression,
		)
	) {
		return true;
	}
	if (!/\$now\b/.test(expression)) return false;
	// A date such as {{ $now.format('yyyy-MM') }} is fine for a monthly bill. A time is not.
	const formats = [...expression.matchAll(/\.(?:format|toFormat)\(\s*['"]([^'"]*)['"]/g)];
	if (formats.length === 0) return !/toISODate\(/.test(expression);
	return formats.some(([, format]) => /[HhmsSxX]/.test(format));
}

function checkFields(fields, values, at, report, allowed = []) {
	for (const [name, value] of Object.entries(values ?? {})) {
		if (allowed.includes(name)) continue;
		const field = fields[name];
		if (!field) {
			const parent = Object.entries(fields).find(([, candidate]) => candidate.fields?.[name]);
			const hint = parent ? ` It belongs inside "${parent[0]}".` : '';
			report('ERROR', `${at}"${name}" is not a parameter here, so n8n ignores it.${hint}`);
			continue;
		}
		if (field.type === 'collection' && value && typeof value === 'object') {
			checkFields(field.fields, value, `${at}${name}: `, report);
		} else if (field.options && !isExpression(value) && !field.options.includes(value)) {
			report(
				'ERROR',
				`${at}"${name}" cannot be "${value}". Use one of: ${field.options.join(', ')}.`,
			);
		}
	}
}

function isShown(field, params, fields) {
	return Object.entries(field.showWhen ?? {}).every(([name, accepted]) =>
		accepted.includes(params[name] ?? fields[name]?.default),
	);
}

function checkCompany(value, required, report) {
	if (value === undefined && !required) return;
	if (required && isEmpty(value)) {
		report('ERROR', '"companyId" is required.');
	} else if (typeof value !== 'object' || value.__rl !== true) {
		report(
			'WARN',
			'"companyId" is a plain value. n8n saves it as {"__rl": true, "mode": "id", "value": "<company ID>"}.',
		);
	} else if (!['id', 'list'].includes(value.mode)) {
		report('ERROR', '"companyId.mode" must be "id" or "list".');
	} else if (required && isEmpty(value.value)) {
		report('ERROR', '"companyId.value" is empty.');
	}
}

function checkIssue(node, params, report) {
	const externalId = params.additionalFields?.externalId;
	if (isEmpty(externalId)) {
		report(
			'WARN',
			'Issue has no "additionalFields.externalId": running the same sale again issues a second invoice. Use the ID of the sale in the source system.',
		);
	} else if (isExpression(externalId) && isUnstable(externalId)) {
		report(
			'WARN',
			'"externalId" changes on every run, so it does not prevent a duplicate invoice. Build it only from data of the sale.',
		);
	} else if (!isExpression(externalId)) {
		report(
			'WARN',
			'"externalId" is a fixed text: every item after the first returns that invoice.',
		);
	}
	const rate = params.issTaxes?.issRate;
	if (typeof rate === 'number' && rate >= 1) {
		report('WARN', '"issRate" is a fraction: 2% is 0.02.');
	}
	const reform = params.taxReform ?? {};
	if (Object.keys(reform).length > 0 && !(reform.operationIndicator && reform.classCode)) {
		report('ERROR', '"taxReform" needs both "operationIndicator" and "classCode".');
	}
	if (params.waitForAuthorization === false && node.isTool !== true) {
		report(
			'WARN',
			'"waitForAuthorization" is false: the output is not authorized yet and a refusal does not fail this node. Follow the result with the NFE.io Trigger.',
		);
	}
}

function checkAction(node, schema, report) {
	const { action } = schema;
	const params = node.parameters ?? {};
	const resourceName = params.resource ?? action.defaultResource;
	const resource = action.resources[resourceName];
	if (!resource) {
		report('ERROR', `resource "${resourceName}" does not exist.`);
		return;
	}
	const operationName = params.operation ?? resource.defaultOperation;
	const operation = resource.operations[operationName];
	if (!operation) {
		report(
			'ERROR',
			`operation "${operationName}" does not exist in ${resourceName}. Use one of: ${Object.keys(resource.operations).join(', ')}.`,
		);
		return;
	}
	const { fields } = operation;
	checkFields(fields, params, '', report, [
		'resource',
		'operation',
		...(node.isTool ? action.toolFields : []),
	]);
	for (const [name, field] of Object.entries(fields)) {
		if (name === 'companyId') checkCompany(params.companyId, true, report);
		else if (
			field.required &&
			isShown(field, params, fields) &&
			isEmpty(params[name] ?? field.default)
		) {
			report('ERROR', `"${name}" is required.`);
		}
	}
	if (resourceName === 'serviceInvoice' && operationName === 'issue') {
		checkIssue(node, params, report);
	}
	if (resourceName === 'lookup' && operationName !== 'getCityCode') {
		if (node.retryOnFail)
			report('WARN', 'Billable lookup with Retry On Fail: each try can be charged.');
	}
	if (node.onError === 'continueErrorOutput') {
		report(
			'WARN',
			'The error output needs n8n-nodes-nfe 0.3.1 or later. In older versions failed items leave through the success output. When you do not know the version, use "onError": "continueRegularOutput" and test "flowStatus" in the next node.',
		);
	}
}

function checkTrigger(node, schema, report) {
	const { trigger } = schema;
	const params = node.parameters ?? {};
	checkFields(trigger.fields, params, '', report);
	checkCompany(params.companyId, false, report);
	const { events } = params;
	if (isExpression(events)) return;
	if (!Array.isArray(events) || events.length === 0) {
		report('ERROR', '"events" must be an array with at least one event ID.');
		return;
	}
	for (const event of events) {
		if (event === trigger.allEvents || trigger.events.includes(event)) continue;
		if (trigger.discardedEvents.includes(event)) {
			report(
				'ERROR',
				`NFE.io drops the event "${event}". Use "${event}_successfully" and "${event}_failed".`,
			);
		} else {
			report('WARN', `event "${event}" is not in the known list. Check references/parameters.md.`);
		}
	}
	if (isEmpty(params.companyId?.value)) {
		report('WARN', 'No company filter: the workflow starts for every company of the account.');
	}
}

function targetsOf(workflow, name, type) {
	return (workflow.connections?.[name]?.[type] ?? [])
		.flat()
		.filter(Boolean)
		.map((target) => workflow.nodes.find((node) => node.name === target.node))
		.filter(Boolean);
}

/** Values that the model of an AI Agent must not choose. */
const FISCAL_FIELDS = [
	'companyId',
	'cityServiceCode',
	'issTaxes',
	'federalWithholdings',
	'taxReform',
];

function checkToolUse(workflow, node, schema, report) {
	const { type: actionType, toolType } = schema.action;
	if (node.type === actionType && targetsOf(workflow, node.name, 'ai_tool').length > 0) {
		report(
			'ERROR',
			`A tool of an AI Agent needs the type ${toolType}. With ${actionType} the agent stops with "Node does not have a \`supplyData\` method defined".`,
		);
	}
	if (node.type === toolType && targetsOf(workflow, node.name, 'main').length > 0) {
		report('ERROR', `Outside an AI Agent use the type ${actionType}.`);
	}
	for (const next of targetsOf(workflow, node.name, 'ai_tool')) {
		if (/\{\{\s*\$tool\.parameters\s*\}\}/.test(next.parameters?.message ?? '')) {
			report(
				'ERROR',
				`"${next.name}" shows "[object Object]" to the person who approves. Write each value, for example {{ $tool.parameters.amount }}.`,
			);
		}
	}
	for (const name of FISCAL_FIELDS) {
		if (JSON.stringify(node.parameters?.[name] ?? '').includes('$fromAI')) {
			report('WARN', `The model chooses "${name}". Write the value in the tool instead.`);
		}
	}
}

function checkFlow(workflow, node, schema, report) {
	const { resource = schema.action.defaultResource, operation = 'issue' } = node.parameters ?? {};
	if (resource !== 'serviceInvoice') return;
	if (node.type === schema.action.type && operation === 'issue') {
		for (const next of targetsOf(workflow, node.name, 'main')) {
			if (
				next.type === schema.action.type &&
				/^(download|sendEmail)/.test(next.parameters?.operation ?? '')
			) {
				report(
					'WARN',
					`"${next.name}" runs right after the issue. Put an If on {{ $json.flowStatus }} equal to "Issued" between them: a timeout returns the invoice without authorization.`,
				);
			}
		}
	}
	if (['issue', 'cancel'].includes(operation)) {
		for (const next of targetsOf(workflow, node.name, 'ai_tool')) {
			if (/\.agent$/.test(next.type)) {
				report(
					'WARN',
					`The agent "${next.name}" can ${operation} invoices without a person. Put a human review node between the tool and the agent.`,
				);
			}
		}
	}
}

/** Returns `[{ level, node, message }]` for one workflow object. */
export function checkWorkflow(workflow, schema = defaultSchema()) {
	const findings = [];
	const nodes = Array.isArray(workflow?.nodes) ? workflow.nodes : [];
	const { action, trigger, credential } = schema;
	if (/\bbr[sg]_[A-Za-z0-9]{8,}/.test(JSON.stringify(workflow))) {
		findings.push({
			level: 'ERROR',
			node: '(workflow)',
			message:
				'There is an NFE.io API key in the JSON. Remove it: keys live only in the n8n credential.',
		});
	}
	let count = 0;
	for (const node of nodes) {
		const type = String(node.type ?? '');
		if (!NFE_TYPE.test(type)) continue;
		count++;
		const report = (level, message) => findings.push({ level, node: node.name, message });
		const isTrigger = type === trigger.type;
		const isTool = type === action.toolType;
		if (!isTrigger && !isTool && type !== action.type) {
			if (type.startsWith('CUSTOM.')) {
				report(
					'WARN',
					`type "${type}" only exists where the package is mounted for development. Installed from npm it is ${action.type}.`,
				);
				continue;
			}
			report(
				'ERROR',
				`type "${type}" does not exist. Use ${action.type}, ${action.toolType} (AI Agent tool) or ${trigger.type}.`,
			);
			continue;
		}
		const version = isTrigger ? trigger.typeVersion : action.typeVersion;
		if (node.typeVersion !== version) {
			report('ERROR', `typeVersion must be ${version}, not ${node.typeVersion}.`);
		}
		if (!node.credentials?.[credential]) {
			report('WARN', `No "${credential}" credential: select it in n8n before running.`);
		}
		if (isTrigger) checkTrigger(node, schema, report);
		else checkAction({ ...node, isTool }, schema, report);
		checkToolUse(workflow, node, schema, report);
		checkFlow(workflow, node, schema, report);
	}
	if (count === 0) {
		findings.push({ level: 'WARN', node: '(workflow)', message: 'No NFE.io node found.' });
	}
	return findings;
}

function main(files) {
	if (files.length === 0) {
		console.log('Usage: node check-workflow.mjs workflow.json [more.json ...]');
		return 2;
	}
	let errors = 0;
	for (const file of files) {
		const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
		for (const workflow of Array.isArray(parsed) ? parsed : [parsed]) {
			const findings = checkWorkflow(workflow);
			errors += findings.filter(({ level }) => level === 'ERROR').length;
			console.log(`${file}: ${findings.length === 0 ? 'OK' : `${findings.length} finding(s)`}`);
			for (const { level, node, message } of findings)
				console.log(`  ${level} [${node}] ${message}`);
		}
	}
	return errors > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
	process.exitCode = main(process.argv.slice(2));
}
