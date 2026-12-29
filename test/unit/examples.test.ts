import { describe, expect, it } from 'vitest';

// @ts-expect-error plain JavaScript, without types
import { listExampleImages, readExamples } from '../../scripts/build-skill.mjs';

/** Rules of the n8n template library: https://docs.n8n.io/contribute/create-templates */
interface WorkflowNode {
	name: string;
	type: string;
	position: [number, number];
	parameters: { content?: string; color?: number; width?: number; height?: number };
}

interface Workflow {
	name: string;
	nodes: WorkflowNode[];
	pinData: object;
}

const examples: Record<string, Workflow> = readExamples();
const WHITE = 7;
const RED = 3;

const isNote = ({ type }: WorkflowNode) => type === 'n8n-nodes-base.stickyNote';
/** Words that a person reads: the address of a link does not count. */
const words = (text = '') =>
	text
		.replace(/\]\([^)]*\)/g, ']')
		.split(/\s+/)
		.filter(Boolean).length;

function covers(note: WorkflowNode, { position: [x, y] }: WorkflowNode) {
	const [left, top] = note.position;
	const { width = 0, height = 0 } = note.parameters;
	return x >= left && x + 96 <= left + width && y >= top && y + 96 <= top + height;
}

describe.each(Object.entries(examples))('example %s', (file, workflow) => {
	const notes = workflow.nodes.filter(isNote);
	const nodes = workflow.nodes.filter((node) => !isNote(node));
	const overviews = notes.filter(({ parameters }) => parameters.color === undefined);
	const sections = notes.filter(({ parameters }) => parameters.color === WHITE);
	const warnings = notes.filter(({ parameters }) => parameters.color === RED);

	it('has one overview note with the required headings and size', () => {
		expect(overviews).toHaveLength(1);
		const text = overviews[0].parameters.content ?? '';
		expect(text).toMatch(/^### How it works\n/);
		expect(text).toContain('\n### Setup\n');
		expect(words(text)).toBeGreaterThanOrEqual(100);
		expect(words(text)).toBeLessThanOrEqual(300);
	});

	it('says what the community node needs and links to an image that exists', () => {
		const text = overviews[0].parameters.content ?? '';
		expect(text).toContain('n8n Cloud');
		expect(text).toContain('self-hosted');
		expect(text).toMatch(/n8n-nodes-nfe.*version \d+\.\d+\.\d+/);
		expect(text).toContain('community-nodes/installation');
		const image = `${file.replace(/\.json$/, '')}.png`;
		expect(text).toContain(`/examples/images/${image})`);
		expect(listExampleImages()).toContain(image);
	});

	it('puts every node in a section note with less than 50 words', () => {
		for (const node of nodes) {
			expect(
				sections.some((note) => covers(note, node)),
				node.name,
			).toBe(true);
		}
		for (const note of [...sections, ...warnings]) {
			expect(words(note.parameters.content), note.name).toBeLessThan(50);
		}
		for (const note of warnings) {
			expect(
				nodes.filter((node) => covers(note, node)),
				note.name,
			).toHaveLength(1);
		}
	});

	it('has unique names, a Settings node and no pinned data', () => {
		const names = workflow.nodes.map(({ name }) => name);
		expect(new Set(names).size).toBe(names.length);
		expect(names).toContain('Settings');
		expect(workflow.pinData).toEqual({});
	});

	it('has only placeholders and example addresses', () => {
		const text = JSON.stringify(workflow);
		for (const [address] of text.matchAll(/[\w.+-]+@[\w-]+\.[a-z][\w.]+/g)) {
			expect(address).toMatch(/@example\.com$/);
		}
		expect(text).not.toMatch(/"credentials":\{"\w+":\{"id"/);
		expect(text).toContain('your-nfe-company-id');
	});
});
