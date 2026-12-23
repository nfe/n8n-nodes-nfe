import type {
	ICredentialDataDecryptedObject,
	ICredentialTestRequest,
	ICredentialType,
	IHttpRequestOptions,
	INodeProperties,
} from 'n8n-workflow';

/** NFE.io services that only accept the Data API Key (CNPJ and postal code lookups). */
const DATA_API_HOSTS = ['legalentity.api.nfe.io', 'address.api.nfe.io'];

function requestHost(requestOptions: IHttpRequestOptions): string {
	try {
		return new URL(requestOptions.url, requestOptions.baseURL).hostname.toLowerCase();
	} catch {
		return '';
	}
}

export class NfeApi implements ICredentialType {
	name = 'nfeApi';

	displayName = 'NFE.io API';

	icon = { light: 'file:nfe.svg', dark: 'file:nfe.svg' } as const;

	documentationUrl = 'https://github.com/nfe/n8n-nodes-nfe?tab=readme-ov-file#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'API key created in app.nfe.io, with "Assinaturas específicas" and one subscription (prefix brs_). Give it the permissions of the operations you use: service invoices (NFS-e emitida), webhooks for the trigger and "Consultar emitente" for the company list. A key of the legacy v1 account (the "Nota Fiscal" key of the Chaves de acesso tab) also works. Keys for all subscriptions (prefix brg_) do not work with this node.',
		},
		{
			displayName: 'Data API Key',
			name: 'dataApiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			description:
				'Only for the legacy v1 account: the "Dados" key used by the CNPJ, state registration and postal code lookups. Leave it empty with a v2 key: the API Key is used, and it needs the permissions "Consulta de CNPJ" and "Consulta de CEP".',
		},
	];

	async authenticate(
		credentials: ICredentialDataDecryptedObject,
		requestOptions: IHttpRequestOptions,
	): Promise<IHttpRequestOptions> {
		const useDataKey = DATA_API_HOSTS.includes(requestHost(requestOptions));
		// The Data API Key is only needed with a v1 account. When it is empty, the API Key
		// is sent instead: a v2 key can carry the lookup permissions.
		const dataKey = typeof credentials.dataApiKey === 'string' ? credentials.dataApiKey.trim() : '';
		const key = useDataKey && dataKey !== '' ? dataKey : credentials.apiKey;
		return {
			...requestOptions,
			headers: {
				...requestOptions.headers,
				Authorization: typeof key === 'string' ? key : '',
			},
		};
	}

	// A declarative test fails on every status outside 2xx, so a valid v2 key without the permission
	// to read companies (403) cannot pass it. The rules give each refusal a message that says
	// what to do. The credential can be saved anyway, and everything but the company list works.
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.nfse.io',
			url: '/v2/companies',
			qs: { limit: 1 },
		},
		rules: [
			{
				type: 'responseCode',
				properties: {
					value: 401,
					message:
						'NFE.io did not accept the API Key. Check that it is complete and was not deleted.',
				},
			},
			{
				type: 'responseCode',
				properties: {
					value: 403,
					message:
						'The key was refused for listing companies. If it is a valid v2 key, it lacks the permission "Consultar emitente" (taxpayer:read): the company list will not load, but invoices and the trigger work. Save the credential and choose the company with the By ID mode, or create a new key with that permission. A key for all subscriptions (prefix brg_) does not work with this node.',
				},
			},
			{
				type: 'responseCode',
				properties: {
					value: 404,
					message:
						'This key covers more than one subscription (prefix brg_) and does not work with this node. Create a key with "Assinaturas específicas" and one subscription only (prefix brs_).',
				},
			},
		],
	};
}
