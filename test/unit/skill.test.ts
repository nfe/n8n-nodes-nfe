import { describe, expect, it } from 'vitest';

import { Nfe } from '../../nodes/Nfe/Nfe.node';
import {
	ALL_EVENTS,
	DISCARDED_EVENT_IDS,
	FALLBACK_EVENT_TYPES,
} from '../../nodes/NfeTrigger/events';
import { NfeTrigger } from '../../nodes/NfeTrigger/NfeTrigger.node';
import {
	brokenLinks,
	buildSchema,
	listAssets,
	readSkillFile,
	SKILL_NAME,
	skillFiles,
	// @ts-expect-error plain JavaScript, without types
} from '../../scripts/build-skill.mjs';
// @ts-expect-error plain JavaScript, without types
import { checkWorkflow } from '../../skills/nfeio-n8n/scripts/check-workflow.mjs';

interface Finding {
	level: 'ERROR' | 'WARN';
	node: string;
	message: string;
}

const schema = buildSchema(new Nfe().description, new NfeTrigger().description, {
	all: ALL_EVENTS,
	ids: FALLBACK_EVENT_TYPES.map(({ id }) => id),
	discarded: DISCARDED_EVENT_IDS,
});
const files: Record<string, string> = skillFiles(schema);
const read = (file: string): string => readSkillFile(file);
const check = (workflow: unknown): Finding[] => checkWorkflow(workflow, schema);

const companyId = { __rl: true, mode: 'id', value: 'company-1' };
const credentials = { nfeApi: { name: 'NFE.io account' } };

function issueNode(parameters: object = {}, extra: object = {}) {
	return {
		name: 'Issue',
		type: 'n8n-nodes-nfe.nfe',
		typeVersion: 2,
		credentials,
		parameters: {
			resource: 'serviceInvoice',
			operation: 'issue',
			companyId,
			cityServiceCode: '10677',
			description: 'Consulting',
			servicesAmount: 10,
			additionalFields: { externalId: "={{ 'order-' + $json.id }}" },
			...parameters,
		},
		...extra,
	};
}

const messages = (node: object, connections: object = {}, others: object[] = []) =>
	check({ nodes: [node, ...others], connections }).map(
		({ level, message }) => `${level} ${message}`,
	);

describe('agent skill: generated files', () => {
	it.each(Object.keys(files))('%s is up to date (npm run build && npm run skill:build)', (file) => {
		expect(read(file)).toBe(files[file]);
	});

	it('has no asset without an example', () => {
		expect(listAssets()).toEqual(
			Object.keys(files)
				.filter((file) => file.startsWith('assets/'))
				.sort(),
		);
	});
});

describe('agent skill: written pages', () => {
	const pages = ['SKILL.md', 'references/recipes.md', 'references/setup-and-errors.md'];

	it('has a name equal to the folder and a description within the limit of agents', () => {
		const [, name, description] = /^---\nname: (.+)\ndescription: "(.+)"\n---\n/.exec(
			read('SKILL.md'),
		) as RegExpExecArray;
		expect(name).toBe(SKILL_NAME);
		expect(description.length).toBeLessThanOrEqual(1024);
	});

	it.each(pages)('%s links only to files that exist', (page) => {
		expect(brokenLinks(page)).toEqual([]);
		for (const [, asset] of read(page).matchAll(/`([\w-]+\.json)`/g)) {
			expect(files, asset).toHaveProperty([`assets/${asset}`]);
		}
	});

	it('shows only node snippets that pass the checker', () => {
		const snippets = pages
			.flatMap((page) => [...read(page).matchAll(/```json\n([\s\S]*?)```/g)])
			.map(([, text]) => text)
			.filter((text) => text.includes('"parameters"'))
			.map((text) => JSON.parse(text));
		expect(snippets.length).toBeGreaterThan(0);
		for (const snippet of snippets) {
			expect(check({ nodes: [{ name: 'Snippet', credentials, ...snippet }] })).toEqual([]);
		}
	});

	it('mentions only events that the trigger knows', () => {
		const known = [...schema.trigger.events, ...schema.trigger.discardedEvents];
		const text = pages.map(read).join('\n');
		for (const [event] of text.matchAll(/\bservice_invoice\.\w+/g)) expect(known).toContain(event);
	});
});

describe('agent skill: check-workflow', () => {
	it.each(Object.keys(files).filter((file) => file.startsWith('assets/')))(
		'finds no error in %s',
		(file) => {
			const findings = check(JSON.parse(files[file]));
			expect(findings.filter(({ level }) => level === 'ERROR')).toEqual([]);
		},
	);

	it('accepts a correct issue node', () => {
		expect(messages(issueNode())).toEqual([]);
	});

	it('reports a parameter in the wrong place and says where it goes', () => {
		const [message] = messages(issueNode({ externalId: 'order-1' }));
		expect(message).toContain('ERROR "externalId" is not a parameter here');
		expect(message).toContain('inside "additionalFields"');
	});

	it.each([
		['n8n-nodes-base.nfe', 'does not exist'],
		['@nfe/n8n-nodes-nfe.nfe', 'does not exist'],
		['CUSTOM.nfe', 'mounted for development'],
	])('reports the type %s', (type, expected) => {
		expect(messages(issueNode({}, { type }))[0]).toContain(expected);
	});

	it('ignores nodes of other packages', () => {
		expect(messages({ name: 'Other', type: 'n8n-nodes-other.otherNfe' })).toEqual([
			'WARN No NFE.io node found.',
		]);
	});

	it.each([
		['version', issueNode({}, { typeVersion: 1 }), 'ERROR typeVersion must be 2'],
		['operation', issueNode({ operation: 'create' }), 'ERROR operation "create" does not exist'],
		['option', issueNode({ output: 'full' }), 'ERROR "output" cannot be "full"'],
		['required field', issueNode({ cityServiceCode: '' }), 'ERROR "cityServiceCode" is required'],
		['empty company', issueNode({ companyId: undefined }), 'ERROR "companyId" is required'],
		['plain company', issueNode({ companyId: 'company-1' }), 'WARN "companyId" is a plain value'],
		[
			'tax reform',
			issueNode({ taxReform: { classCode: '000001' } }),
			'ERROR "taxReform" needs both',
		],
		['rate', issueNode({ issTaxes: { issRate: 2 } }), 'WARN "issRate" is a fraction'],
		['no External ID', issueNode({ additionalFields: {} }), 'WARN Issue has no'],
		['no wait', issueNode({ waitForAuthorization: false }), 'WARN "waitForAuthorization" is false'],
		[
			'error output',
			issueNode({}, { onError: 'continueErrorOutput' }),
			'WARN The error output needs',
		],
		['credential', issueNode({}, { credentials: undefined }), 'WARN No "nfeApi" credential'],
		['key', issueNode({ description: 'brs_abcdefgh1234' }), 'ERROR There is an NFE.io API key'],
	])('reports: %s', (_name, node, expected) => {
		expect(messages(node).some((message) => message.startsWith(expected))).toBe(true);
	});

	it.each([
		"={{ 'n8n-' + $execution.id }}",
		'={{ $now.toMillis() }}',
		"={{ $json.id + $now.format('yyyy-MM-dd HH:mm') }}",
		'={{ $json.id }}-{{ $itemIndex }}',
		'={{ crypto.randomUUID() }}',
	])('warns about an External ID that changes on every run: %s', (externalId) => {
		const [message] = messages(issueNode({ additionalFields: { externalId } }));
		expect(message).toContain('changes on every run');
	});

	it.each(["={{ $json.contract + '-' + $now.format('yyyy-MM') }}", '=order-{{ $json.id }}'])(
		'accepts a stable External ID: %s',
		(externalId) => {
			expect(messages(issueNode({ additionalFields: { externalId } }))).toEqual([]);
		},
	);

	it('warns when a download follows the issue without a check', () => {
		const download = {
			name: 'PDF',
			type: 'n8n-nodes-nfe.nfe',
			typeVersion: 2,
			credentials,
			parameters: {
				resource: 'serviceInvoice',
				operation: 'downloadPdf',
				companyId,
				invoiceId: '={{ $json.id }}',
			},
		};
		const connections = { Issue: { main: [[{ node: 'PDF', type: 'main', index: 0 }]] } };
		expect(messages(issueNode(), connections, [download])[0]).toContain('right after the issue');
	});

	it('warns when an agent can issue without a person', () => {
		const tool = issueNode({}, { type: 'n8n-nodes-nfe.nfeTool' });
		const agent = { name: 'Agent', type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 3.1 };
		const connections = { Issue: { ai_tool: [[{ node: 'Agent', type: 'ai_tool', index: 0 }]] } };
		expect(messages(tool, connections, [agent])[0]).toContain('without a person');
	});

	it('requires the tool type when the node is a tool of an agent', () => {
		const agent = { name: 'Agent', type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 3.1 };
		const connections = { Issue: { ai_tool: [[{ node: 'Agent', type: 'ai_tool', index: 0 }]] } };
		const found = messages(issueNode(), connections, [agent]);
		expect(found[0]).toContain('ERROR A tool of an AI Agent needs the type n8n-nodes-nfe.nfeTool');
		expect(found[1]).toContain('without a person');
		const main = { Issue: { main: [[{ node: 'Agent', type: 'main', index: 0 }]] } };
		expect(messages(issueNode({}, { type: 'n8n-nodes-nfe.nfeTool' }), main, [agent])[0]).toContain(
			'Outside an AI Agent',
		);
	});

	it('reports an approval message that hides the values', () => {
		const review = (message: string) => ({
			name: 'Review',
			type: '@n8n/n8n-nodes-langchain.chatHitlTool',
			typeVersion: 1.3,
			parameters: { message },
		});
		const tool = issueNode({}, { type: 'n8n-nodes-nfe.nfeTool' });
		const connections = { Issue: { ai_tool: [[{ node: 'Review', type: 'ai_tool', index: 0 }]] } };
		expect(messages(tool, connections, [review('=Issue? {{ $tool.parameters }}')])[0]).toContain(
			'[object Object]',
		);
		expect(
			messages(tool, connections, [review('=Issue R$ {{ $tool.parameters.amount }}?')]),
		).toEqual([]);
	});

	it('warns when the model chooses a fiscal value', () => {
		const tool = issueNode(
			{ cityServiceCode: "={{ $fromAI('code', 'Service code', 'string') }}" },
			{ type: 'n8n-nodes-nfe.nfeTool' },
		);
		expect(messages(tool)).toEqual([
			'WARN The model chooses "cityServiceCode". Write the value in the tool instead.',
		]);
	});

	it('checks the events and the company of the trigger', () => {
		const trigger = (events: unknown, company: unknown = companyId) => ({
			name: 'Trigger',
			type: 'n8n-nodes-nfe.nfeTrigger',
			typeVersion: 1,
			credentials,
			parameters: { events, companyId: company },
		});
		expect(messages(trigger(['service_invoice.issued_failed']))).toEqual([]);
		expect(messages(trigger(['*'], { __rl: true, mode: 'list', value: '' }))[0]).toContain(
			'No company filter',
		);
		expect(messages(trigger(['service_invoice.issued']))[0]).toContain('ERROR NFE.io drops');
		expect(messages(trigger(['service_invoice.paid']))[0]).toContain('not in the known list');
		expect(messages(trigger([]))[0]).toContain('at least one event');
	});
});
