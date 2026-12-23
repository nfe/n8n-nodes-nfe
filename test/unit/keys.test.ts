import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { NfeApi } from '../../credentials/NfeApi.credentials';
import { getCompanies } from '../../nodes/Nfe/methods/listSearch';
import { Nfe } from '../../nodes/Nfe/Nfe.node';
import { buildApiError } from '../../nodes/Nfe/transport/errors';
import { COMPANY_ID, KEY_PROBLEMS } from '../fixtures/api';
import { executeContext, FakeApi, loadOptionsContext, TEST_NODE } from '../helpers/context';

const COMPANIES = 'https://api.nfse.io/v2/companies';

describe('credential test', () => {
	const credential = new NfeApi();

	it('lists one company and gives a message to each refusal', () => {
		expect(credential.test.request).toEqual({
			baseURL: 'https://api.nfse.io',
			url: '/v2/companies',
			qs: { limit: 1 },
		});
		const rules = (credential.test.rules ?? []) as Array<{
			properties: { value: number; message: string };
		}>;
		const message = (status: number) =>
			rules.find((r) => r.properties.value === status)?.properties.message;
		expect(message(401)).toContain('did not accept the API Key');
		expect(message(403)).toContain('taxpayer:read');
		expect(message(403)).toContain('By ID');
		expect(message(404)).toContain('brg_');
		expect(message(404)).toContain('Assinaturas específicas');
	});
});

describe('key sent to each service', () => {
	const sent = async (url: string, credentials: { apiKey: string; dataApiKey: string }) =>
		(await new NfeApi().authenticate(credentials, { url })).headers?.Authorization;

	it('removes spaces and line breaks around a pasted key', async () => {
		const pasted = { apiKey: ' brs_main\n', dataApiKey: ' ' };
		expect(await sent(COMPANIES, pasted)).toBe('brs_main');
		expect(await sent('https://legalentity.api.nfe.io/v2/legalentities', pasted)).toBe('brs_main');
	});
});

describe('v2 key failures in the node', () => {
	const failure = (statusCode: number, body: unknown, override = {}) =>
		buildApiError(TEST_NODE, { statusCode, body, headers: {} }, `${COMPANIES}`, 0, override);

	it('explains a missing company read permission and points to By ID', () => {
		const error = failure(403, KEY_PROBLEMS.noCompanyRead);
		expect(error.message).toContain('cannot read the companies');
		expect(error.message).toContain('Consultar emitente');
		expect(error.description).toContain('By ID');
		expect(error.description).toContain('create a new');
		expect(error.description).toContain('cannot be changed');
	});

	it('names another missing permission without inventing a label', () => {
		const error = failure(403, KEY_PROBLEMS.noWebhookRead);
		expect(error.message).toBe('This API key does not have the permission webhook:read');
		expect(error.description).toContain('Create a new key');
	});

	it('says a key for all subscriptions is not supported, even on a call with its own 404 text', () => {
		const scope = failure(403, KEY_PROBLEMS.outOfScope);
		expect(scope.message).toBe('This API key covers more than one subscription');
		expect(scope.description).toContain('brs_');
		const hidden = failure(404, KEY_PROBLEMS.subscriptionUnresolved, {
			message: 'The company was not found in this NFE.io account',
		});
		expect(hidden.message).toBe('This API key covers more than one subscription');
	});

	it('keeps the old texts for plain 403 and 404', () => {
		expect(failure(403, '').message).toBe('This API key has no access to the requested resource');
		expect(failure(404, KEY_PROBLEMS.otherForbidden).message).toBe(
			'The requested resource was not found',
		);
		expect(failure(404, '', { message: 'custom' }).message).toBe('custom');
	});

	it('fails the Company resource with the permission message', async () => {
		const api = new FakeApi().on('GET', COMPANIES, {
			statusCode: 403,
			body: KEY_PROBLEMS.noCompanyRead,
		});
		const context = executeContext({
			params: { resource: 'company', operation: 'getAll', returnAll: true, output: 'simplified' },
			api,
		});
		await expect(new Nfe().execute.call(context)).rejects.toMatchObject({
			message: expect.stringContaining('Consultar emitente'),
		});
		expect(api.calls).toHaveLength(1);
	});

	it('Company get by ID reports the missing permission, not "company not found"', async () => {
		const api = new FakeApi().on('GET', `${COMPANIES}/${COMPANY_ID}`, {
			statusCode: 403,
			body: KEY_PROBLEMS.noCompanyRead,
		});
		const context = executeContext({
			params: { resource: 'company', operation: 'get', companyId: COMPANY_ID },
			api,
		});
		await expect(new Nfe().execute.call(context)).rejects.toThrow('cannot read the companies');
	});
});

describe('company list without taxpayer:read', () => {
	it('tells the user to use the By ID mode', async () => {
		const api = new FakeApi().on('GET', COMPANIES, {
			statusCode: 403,
			body: KEY_PROBLEMS.noCompanyRead,
		});
		const error = await getCompanies.call(loadOptionsContext(api)).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(NodeOperationError);
		expect((error as Error).message).toContain('By ID');
		expect((error as Error).message).toContain('Consultar emitente');
	});

	it('keeps the API error for any other failure', async () => {
		for (const [statusCode, body] of [
			[401, ''],
			[403, KEY_PROBLEMS.otherForbidden],
			[404, KEY_PROBLEMS.subscriptionUnresolved],
		] as const) {
			const api = new FakeApi().on('GET', COMPANIES, { statusCode, body });
			const error = await getCompanies.call(loadOptionsContext(api)).catch((e: unknown) => e);
			expect(error).toBeInstanceOf(NodeApiError);
		}
	});
});

describe('lookups with a v2 key', () => {
	const CNPJ_URL = 'https://legalentity.api.nfe.io/v3/legalentities/basicInfo/12ABC34501DE35';
	const params = { resource: 'lookup', operation: 'getCompanyByCnpj', cnpj: '12ABC34501DE35' };
	const run = async (credentials: Record<string, unknown>, api: FakeApi) =>
		await new Nfe().execute.call(executeContext({ params, api, credentials }));

	it('uses the API Key when the Data API Key is empty and the key is a brs_ key', async () => {
		for (const dataApiKey of [undefined, '', '  ']) {
			const api = new FakeApi().on('GET', CNPJ_URL, { body: { legalEntity: {} } });
			await run({ apiKey: 'brs_key', dataApiKey }, api);
			expect(api.calls).toHaveLength(1);
			expect(api.calls[0].credential).toBe('nfeApi');
		}
	});

	it('keeps the Data API Key of a v1 account untouched', async () => {
		const api = new FakeApi().on('GET', CNPJ_URL, { body: { legalEntity: {} } });
		await run({ apiKey: 'v1-main', dataApiKey: 'v1-data' }, api);
		expect(api.calls).toHaveLength(1);
		await run({ apiKey: 'brs_key', dataApiKey: 'v1-data' }, api);
		expect(api.calls).toHaveLength(2);
	});

	it('stops a v1 key with no Data API Key before any request, with a message for v2', async () => {
		const api = new FakeApi();
		await expect(run({ apiKey: 'v1-main', dataApiKey: '' }, api)).rejects.toMatchObject({
			message: 'The Data API Key is missing in the credential',
			description: expect.stringContaining('v2 API Key (prefix brs_)'),
		});
		expect(api.calls).toHaveLength(0);
	});

	it('stops a brg_ key before any request and says it is not supported', async () => {
		const api = new FakeApi();
		await expect(run({ apiKey: 'brg_key', dataApiKey: '' }, api)).rejects.toMatchObject({
			description: expect.stringContaining('prefix brg_'),
		});
		expect(api.calls).toHaveLength(0);
	});

	it('names the lookup permissions when NFE.io refuses a v2 key', () => {
		const error = buildApiError(
			TEST_NODE,
			{ statusCode: 403, body: '', headers: {} },
			'https://address.api.nfe.io/v2/addresses/80010000',
		);
		expect(error.description).toContain('Consulta de CEP');
	});
});
