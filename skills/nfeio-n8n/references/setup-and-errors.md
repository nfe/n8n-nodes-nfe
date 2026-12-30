# Setup and errors

## Contents

- [Install the package](#install-the-package)
- [Create the credential](#create-the-credential)
- [Permissions of the key](#permissions-of-the-key)
- [Errors](#errors)
- [Workflows from version 0.1](#workflows-from-version-01)

## Install the package

The package is a community node verified by n8n. The owner or an admin of the n8n instance installs it:

- **n8n Cloud or self-hosted:** in a workflow, open the nodes panel (**+**), search for `NFE.io` and select it under **More from the community**, then **Install**.
- **Self-hosted only, from npm:** **Settings > Community Nodes > Install**, package name `n8n-nodes-nfe`. The instance must accept unverified packages (`N8N_UNVERIFIED_PACKAGES_ENABLED=true`, the default up to n8n 2.50).

If the imported workflow shows an unknown node, the package is not installed.

## Create the credential

The user creates a credential of type **NFE.io API** in n8n and pastes the key there. Do not ask for the key.

| Field | Value |
|---|---|
| **API Key** | Key created in [app.nfe.io](https://app.nfe.io), with **Assinaturas específicas** and one subscription. It starts with `brs_` |
| **Data API Key** | Empty with a `brs_` key. Only accounts with the old v1 keys fill it, with the "Dados" key, for the billed lookups |

A key that starts with `brg_` (all subscriptions) does not work with these nodes.

How to create the key: <https://nfe.io/docs/documentacao/nossa-plataforma/chaves-de-api/criar-chave-de-api/>

## Permissions of the key

The names are the ones on the key screen. The permissions of an existing key cannot be changed: adding one means creating a new key. List all the permissions the workflow needs at once.

| The workflow uses | Permissions |
|---|---|
| `get`, `getAll`, `getByExternalId`, downloads | NFS-e emitida: **Consultar** |
| `issue`, `sendEmail` | NFS-e emitida: **Emitir** and **Consultar** |
| `cancel` | NFS-e emitida: **Cancelar** and **Consultar** |
| Resource `company`, or the company list | Emitentes: **Consultar emitente** |
| NFE.io Trigger | Webhooks: **Consultar** and **Gerenciar** |
| Billed lookups | **Consulta de CNPJ** and **Consulta de CEP** |

## Errors

| Message | Cause and fix |
|---|---|
| Credential test in red, mentions "Consultar emitente" | The key is valid, without that permission. Save it anyway and use the company in the `id` mode |
| This API key covers more than one subscription | It is a `brg_` key. Create a `brs_` key |
| This API key does not have the permission ... | Create a new key with that permission |
| NFE.io did not accept the API key | Incomplete or deleted key |
| The city did not authorize the invoice | The reason is in the description. Fix the data and issue with a **new** External ID |
| The issuance outcome is unknown | NFE.io did not confirm. Look for the External ID with `getByExternalId` before trying again |
| An invoice with this External ID already exists | The ID was used, and the invoice could not be read. Check the company |
| The borrower Federal Tax Number is not valid | The CPF or CNPJ has wrong check digits. Nothing was sent |
| The Operation Indicator must have exactly 6 digits | `taxReform` is incomplete. Fill both codes or remove the group |
| The PDF is not available yet | The invoice is not authorized, or the PDF is still being created. Check `flowStatus` |
| The Data API Key is missing in the credential | A v1 account without the "Dados" key. No lookup was made |
| The NFE.io rate limit was reached | The invoice was not issued. Send it again later with the same External ID |
| This node was created with version 0.1 | See the next section |

Errors include a **Request ID**. The user sends it to NFE.io support. Service status: <https://status.nfe.io/>

## Workflows from version 0.1

Nodes with `typeVersion: 1` do not run in version 0.2 or later. The parameters have other names, so changing the number is not enough: build the node again with [parameters.md](parameters.md). The credential `nfeApi` stays the same.
